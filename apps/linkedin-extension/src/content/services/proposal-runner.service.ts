import {
  LINKEDIN_URLS,
  buildServiceProposalMessage,
  type ProposalRuntimeConfig,
  type ProposalSubmittedResponse
} from '@bluechip-automations/shared';
import { randomDelayMs, sleep } from '../../shared/timing.js';
import type { ExtensionMessage, ProposalBatchSummary } from '../../shared/types.js';
import { populateEditorElement, readEditorText } from '../dom/editor.helper.js';
import {
  findProposalCardEntries,
  loadMoreProposalCards,
  waitForProposalCardsReady,
  type ProposalCardEntry
} from '../dom/proposal.cards.js';
import {
  clickProposalSubmitButton,
  closeProposalDialog,
  isServiceMarketplaceRequestsUrl,
  waitForProposalDialog,
  waitForProposalDialogEditor,
  waitForRecipientName
} from '../dom/proposal.dialog.js';

const MAX_LOAD_ATTEMPTS = 8;
const MAX_CONSECUTIVE_FAILURES = 6;
const MIN_FILLED_LENGTH = 40;

export async function runProposalBatchOnPage(
  processedCardIds: string[],
  remainingTodayCount: number,
  config: ProposalRuntimeConfig
): Promise<ProposalBatchSummary> {
  if (LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(window.location.href)) {
    return {
      attemptedCards: 0,
      submittedCount: 0,
      dryRunCount: 0,
      skippedCount: 0,
      failedCount: 0,
      pausedReason: 'LinkedIn requires login or checkpoint verification.'
    };
  }

  await waitForProposalCardsReady();

  const processedSet = new Set(processedCardIds);
  const runTarget = Math.max(0, Math.min(config.batchMax, remainingTodayCount));
  let attemptedCards = 0;
  let submittedCount = 0;
  let dryRunCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let lastError: string | null = null;
  let consecutiveFailures = 0;
  let loadAttempts = 0;
  let redirectedAfterSubmit = false;

  while (submittedCount + dryRunCount < runTarget && consecutiveFailures < MAX_CONSECUTIVE_FAILURES) {
    if (LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(window.location.href)) {
      return {
        attemptedCards,
        submittedCount,
        dryRunCount,
        skippedCount,
        failedCount,
        lastError,
        pausedReason: 'LinkedIn requires login or checkpoint verification.'
      };
    }

    if (!isServiceMarketplaceRequestsUrl(window.location.href)) {
      redirectedAfterSubmit = submittedCount > 0;
      break;
    }

    const nextEntry = findNextUnprocessedCard(processedSet);
    if (!nextEntry) {
      if (loadAttempts >= MAX_LOAD_ATTEMPTS) break;
      loadAttempts++;
      const loaded = await loadMoreProposalCards();
      if (!loaded) break;
      continue;
    }

    attemptedCards++;
    processedSet.add(nextEntry.cardId);

    const outcome = await processSingleProposalCard(nextEntry, config);
    if (outcome.resolvedCardId) {
      processedSet.add(outcome.resolvedCardId);
    }
    if (outcome.status === 'submitted') {
      submittedCount++;
      consecutiveFailures = 0;
      if (!isServiceMarketplaceRequestsUrl(window.location.href)) {
        redirectedAfterSubmit = true;
        break;
      }
    } else if (outcome.status === 'dry_run') {
      dryRunCount++;
      consecutiveFailures = 0;
    } else if (outcome.status === 'skipped') {
      skippedCount++;
    } else {
      failedCount++;
      consecutiveFailures++;
      lastError = outcome.error ?? 'Proposal modal failed';
    }

    await sleep(randomDelayMs(config.actionDelayMinMs, config.actionDelayMaxMs));
  }

  return {
    attemptedCards,
    submittedCount,
    dryRunCount,
    skippedCount,
    failedCount,
    redirectedAfterSubmit,
    lastError
  };
}

function findNextUnprocessedCard(processedSet: Set<string>): ProposalCardEntry | null {
  const entries = findProposalCardEntries();
  return entries.find((entry) => !processedSet.has(entry.cardId)) ?? null;
}

async function processSingleProposalCard(
  entry: ProposalCardEntry,
  config: ProposalRuntimeConfig
): Promise<{
  status: 'submitted' | 'dry_run' | 'skipped' | 'failed';
  resolvedCardId?: string;
  error?: string;
}> {
  entry.ctaEl.scrollIntoView({ block: 'center' });
  await sleep(350);
  entry.ctaEl.click();

  const dialog = await waitForProposalDialog();
  if (!dialog) {
    return { status: 'failed', error: 'Proposal dialog did not open' };
  }

  try {
    const recipientName = await waitForRecipientName(dialog, entry.cardEl, config.senderName, 2500);
    if (!recipientName) {
      console.warn('[ProposalRunner] Invalid or missing recipient name, skipping card:', entry.cardId);
      return { status: 'skipped' };
    }

    const uniqueCardId = resolveUniqueCardId(entry.cardId, recipientName);
    const editor = await waitForProposalDialogEditor(dialog, 3000);
    if (!editor) {
      return { status: 'failed', error: `Modal editor not found for ${recipientName}` };
    }

    const message = buildServiceProposalMessage({
      recipientName,
      senderName: config.senderName,
      senderPhone: config.senderPhone,
      senderEmail: config.senderEmail
    });

    await populateEditorElement(editor, message);
    const currentText = readEditorText(editor).trim();
    if (currentText.length < MIN_FILLED_LENGTH) {
      return { status: 'failed', error: `Proposal editor read-back too short for ${recipientName}` };
    }

    if (config.dryRun) {
      console.info(
        `[ProposalRunner] DRY RUN filled modal for ${recipientName} (${uniqueCardId})`
      );
      return { status: 'dry_run', resolvedCardId: uniqueCardId };
    }

    const initialUrl = window.location.href;
    const submitted = await clickProposalSubmitButton(dialog, initialUrl);
    if (!submitted) {
      return { status: 'failed', error: `Submit button confirmation timed out for ${recipientName}` };
    }

    const recordResp = (await chrome.runtime.sendMessage({
      type: 'RECORD_SUBMITTED_PROPOSAL',
      proposal: {
        cardId: uniqueCardId,
        clientName: recipientName,
        submittedAt: new Date().toISOString()
      }
    } satisfies ExtensionMessage)) as ProposalSubmittedResponse;

    if (!recordResp?.success) {
      console.warn('[ProposalRunner] Submitted on LinkedIn but backend log returned error:', recordResp?.error);
    }

    return { status: 'submitted', resolvedCardId: uniqueCardId };
  } finally {
    await closeProposalDialog(dialog);
    await sleep(700);
  }
}

function resolveUniqueCardId(rawCardId: string, recipientName: string): string {
  if (!rawCardId.startsWith('fallback-') && rawCardId !== 'content-') {
    return rawCardId;
  }

  const nameSlug = recipientName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const suffix = rawCardId.replace(/^fallback-/, '').slice(0, 32);
  return `client-${nameSlug || 'lead'}${suffix ? `-${suffix}` : ''}`;
}
