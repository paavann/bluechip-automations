import { getRuntimeState, getSettings, updateRuntimeState } from '../../shared/storage.js';
import type { ExtensionMessage, ProposalBatchSummary } from '../../shared/types.js';
import { fetchProposalState } from './backend.service.js';
import {
  closeTabSafely,
  openServiceMarketplaceTab,
  pauseForAuthWall,
  sendMessageToTabWithInjectFallback
} from './tab.service.js';

export type ProposalTrigger = 'alarm' | 'manual';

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

  await updateRuntimeState((curr) => ({
    ...curr,
    proposalsSubmittedToday: proposalState.submittedTodayCount,
    proposalDailyLimit: proposalState.config.dailyLimit,
    proposalDryRun: proposalState.config.dryRun
  }));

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
  if (!opened?.tab.id) return null;

  try {
    const message: ExtensionMessage = {
      type: 'RUN_PROPOSAL_BATCH',
      processedCardIds: proposalState.processedCardIds,
      remainingTodayCount: proposalState.remainingTodayCount,
      config: proposalState.config
    };

    const summary = await sendMessageToTabWithInjectFallback<ProposalBatchSummary>(
      opened.tab.id,
      message
    );

    if (summary?.pausedReason) {
      await pauseForAuthWall(summary.pausedReason);
      return summary;
    }

    const updatedState = await fetchProposalState(settings.serverUrl);
    await updateRuntimeState((curr) => ({
      ...curr,
      lastProposalScanAt: new Date().toISOString(),
      lastScanAt: new Date().toISOString(),
      proposalsSubmittedToday: updatedState?.submittedTodayCount ?? curr.proposalsSubmittedToday,
      proposalDailyLimit: updatedState?.config.dailyLimit ?? curr.proposalDailyLimit,
      proposalDryRun: updatedState?.config.dryRun ?? curr.proposalDryRun,
      lastResult: formatProposalResult(summary, proposalState.config.dryRun)
    }));

    return summary;
  } finally {
    if (opened.createdByExtension) {
      await closeTabSafely(opened.tab.id);
    }
  }
}

function isCooldownElapsed(lastScanIso: string | null, intervalMinutes: number): boolean {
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
