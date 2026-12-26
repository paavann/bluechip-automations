import { LINKEDIN_URLS } from '@bluechip-automations/shared';
import { getRuntimeState, getSettings, updateRuntimeState } from '../../shared/storage.js';
import { sleep } from '../../shared/timing.js';
import type {
  ExtensionMessage,
  FollowupDispatchSummary,
  ProposalBatchSummary
} from '../../shared/types.js';
import {
  acknowledgeFollowup,
  fetchPendingFollowups,
  fetchProposalState,
  fetchSenderName
} from './backend.service.js';
import {
  closeTabSafely,
  navigateTabToUrl,
  openServiceMarketplaceTab,
  pauseForAuthWall,
  sendMessageToTabWithInjectFallback
} from './tab.service.js';

export type ProposalTrigger = 'alarm' | 'manual';

const PROPOSAL_FAILED_RETRY_MINUTES = 15;
const PROPOSAL_SKIPPED_RETRY_MINUTES = 30;

export async function runStep7Proposals(
  trigger: ProposalTrigger
): Promise<ProposalBatchSummary | null> {
  const [settings, state] = await Promise.all([getSettings(), getRuntimeState()]);
  if (trigger !== 'manual' && (!settings.enabled || !settings.autoSubmitProposals)) {
    return null;
  }
  if (state.pausedReason) return null;

  const proposalState = await fetchProposalState(settings.serverUrl);
  if (!proposalState) {
    if (trigger === 'manual') {
      await updateRuntimeState((curr) => ({
        ...curr,
        lastResult: 'Backend offline — cannot check proposal quota'
      }));
    }
    return null;
  }

  if (
    state.proposalsSubmittedToday !== proposalState.submittedTodayCount ||
    state.proposalsTotalCount !== proposalState.totalSubmittedCount ||
    state.proposalDailyLimit !== proposalState.config.dailyLimit ||
    state.proposalDryRun !== proposalState.config.dryRun
  ) {
    await updateRuntimeState((curr) => ({
      ...curr,
      proposalsSubmittedToday: proposalState.submittedTodayCount,
      proposalsTotalCount: proposalState.totalSubmittedCount,
      proposalDailyLimit: proposalState.config.dailyLimit,
      proposalDryRun: proposalState.config.dryRun
    }));
  }

  if (trigger === 'alarm' && !isCooldownElapsed(state.lastProposalScanAt, proposalState.config.checkIntervalMinutes)) {
    return null;
  }

  if (proposalState.remainingTodayCount <= 0) {
    await updateRuntimeState((curr) => ({
      ...curr,
      lastProposalScanAt: new Date().toISOString(),
      ...(trigger === 'manual'
        ? {
            lastResult: `Daily proposal limit reached (${proposalState.submittedTodayCount}/${proposalState.config.dailyLimit})`
          }
        : {})
    }));
    return {
      attemptedCards: 0,
      submittedCount: 0,
      dryRunCount: 0,
      skippedCount: 0,
      failedCount: 0
    };
  }

  const opened = await openServiceMarketplaceTab();
  if (!opened?.tab.id) {
    if (trigger === 'manual') {
      await updateRuntimeState((curr) => ({
        ...curr,
        lastResult: 'Service Marketplace tab not ready yet'
      }));
    }
    return null;
  }

  try {
    const runTarget = Math.max(0, Math.min(proposalState.config.batchMax, proposalState.remainingTodayCount));
    const cumulative: ProposalBatchSummary = {
      attemptedCards: 0,
      submittedCount: 0,
      dryRunCount: 0,
      skippedCount: 0,
      failedCount: 0,
      lastError: null
    };

    let activeState = proposalState;
    let rounds = 0;
    const maxRounds = Math.max(1, runTarget);

    while (rounds < maxRounds && cumulative.submittedCount + cumulative.dryRunCount < runTarget) {
      rounds++;
      const remainingBudget = Math.min(
        activeState.remainingTodayCount,
        runTarget - (cumulative.submittedCount + cumulative.dryRunCount)
      );
      if (remainingBudget <= 0) break;

      const message: ExtensionMessage = {
        type: 'RUN_PROPOSAL_BATCH',
        processedCardIds: activeState.processedCardIds,
        remainingTodayCount: remainingBudget,
        config: activeState.config
      };

      const roundSummary = await sendMessageToTabWithInjectFallback<ProposalBatchSummary>(
        opened.tab.id,
        message
      );

      if (roundSummary?.pausedReason) {
        await pauseForAuthWall(roundSummary.pausedReason);
        return roundSummary;
      }

      if (!roundSummary || roundSummary.busy) {
        if (rounds === 1) {
          if (trigger === 'manual') {
            await updateRuntimeState((curr) => ({
              ...curr,
              lastResult: roundSummary?.busy
                ? 'Proposal runner is busy'
                : 'Service Marketplace tab not ready yet'
            }));
          }
          return roundSummary;
        }
        break;
      }

      cumulative.attemptedCards += roundSummary.attemptedCards;
      cumulative.submittedCount += roundSummary.submittedCount;
      cumulative.dryRunCount += roundSummary.dryRunCount;
      cumulative.skippedCount += roundSummary.skippedCount;
      cumulative.failedCount += roundSummary.failedCount;
      if (roundSummary.lastError) {
        cumulative.lastError = roundSummary.lastError;
      }

      const doneSoFar = cumulative.submittedCount + cumulative.dryRunCount;
      if (!roundSummary.redirectedAfterSubmit || doneSoFar >= runTarget) {
        break;
      }

      const refreshedState = await fetchProposalState(settings.serverUrl);
      if (!refreshedState || refreshedState.remainingTodayCount <= 0) {
        break;
      }
      activeState = refreshedState;

      const returnedTab = await navigateTabToUrl(
        opened.tab.id,
        LINKEDIN_URLS.SERVICE_MARKETPLACE_REQUESTS
      );
      if (!returnedTab?.id) break;
      await sleep(1000);
    }

    const updatedState = await fetchProposalState(settings.serverUrl);
    const nextProposalScanAt = computeNextProposalScanAt(
      cumulative,
      proposalState.config.checkIntervalMinutes
    );

    await updateRuntimeState((curr) => ({
      ...curr,
      ...(nextProposalScanAt ? { lastProposalScanAt: nextProposalScanAt } : {}),
      lastScanAt: new Date().toISOString(),
      proposalsSubmittedToday: updatedState?.submittedTodayCount ?? curr.proposalsSubmittedToday,
      proposalsTotalCount: updatedState?.totalSubmittedCount ?? curr.proposalsTotalCount,
      proposalDailyLimit: updatedState?.config.dailyLimit ?? curr.proposalDailyLimit,
      proposalDryRun: updatedState?.config.dryRun ?? curr.proposalDryRun,
      lastResult: formatProposalResult(cumulative, proposalState.config.dryRun)
    }));

    return cumulative;
  } finally {
    if (opened.createdByExtension) {
      await closeTabSafely(opened.tab.id);
    }
  }
}

export function computeNextProposalScanAt(
  summary: ProposalBatchSummary,
  checkIntervalMinutes: number,
  nowMs = Date.now()
): string | null {
  if (summary.busy) return null;

  const hasSubmissions = summary.submittedCount > 0 || summary.dryRunCount > 0;
  if (!hasSubmissions && summary.failedCount > 0) {
    const retryDelay = Math.min(checkIntervalMinutes, PROPOSAL_FAILED_RETRY_MINUTES);
    return new Date(nowMs - (checkIntervalMinutes - retryDelay) * 60_000).toISOString();
  }

  if (!hasSubmissions && summary.skippedCount > 0) {
    const retryDelay = Math.min(checkIntervalMinutes, PROPOSAL_SKIPPED_RETRY_MINUTES);
    return new Date(nowMs - (checkIntervalMinutes - retryDelay) * 60_000).toISOString();
  }

  return new Date(nowMs).toISOString();
}

export function isCooldownElapsed(lastScanIso: string | null, intervalMinutes: number): boolean {
  if (!lastScanIso) return true;
  const parsed = Date.parse(lastScanIso);
  if (Number.isNaN(parsed)) return true;
  return Date.now() - parsed >= intervalMinutes * 60_000;
}

function formatProposalResult(summary: ProposalBatchSummary | null, dryRun: boolean): string {
  if (!summary) return 'Service Marketplace tab not ready yet';
  if (dryRun) {
    return `Dry-run checked ${summary.attemptedCards} card(s) • ${summary.dryRunCount} modal(s) filled`;
  }
  const parts: string[] = [];
  if (summary.submittedCount > 0) {
    parts.push(`Sent ${summary.submittedCount} proposal(s)`);
  } else {
    parts.push(`Checked ${summary.attemptedCards} request(s)`);
  }
  if (summary.failedCount > 0) {
    parts.push(`${summary.failedCount} failed (${summary.lastError ?? 'see console'})`);
  }
  return parts.join(' • ');
}

export async function dispatchDueProposalFollowups(tabId: number): Promise<number> {
  const settings = await getSettings();
  if (!settings.autoFollowupProposals) return 0;

  const followups = await fetchPendingFollowups(settings.serverUrl);
  if (followups.length === 0) return 0;

  const senderName = await fetchSenderName(settings.serverUrl);

  const dispatchResult = await sendMessageToTabWithInjectFallback<FollowupDispatchSummary>(tabId, {
    type: 'SEND_PROPOSAL_FOLLOWUPS',
    followups,
    senderName
  } satisfies ExtensionMessage);

  if (!dispatchResult) return 0;

  if (dispatchResult.pausedReason) {
    await pauseForAuthWall(dispatchResult.pausedReason);
    return 0;
  }

  let sentCount = 0;
  for (const ack of dispatchResult.results) {
    await acknowledgeFollowup(settings.serverUrl, ack);
    if (ack.status === 'sent') sentCount++;
  }

  if (sentCount > 0) {
    await updateRuntimeState((curr) => ({
      ...curr,
      lastResult: `Sent ${sentCount} resume follow-up(s)`
    }));
  }

  return sentCount;
}
