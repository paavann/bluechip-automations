import {
  LINKEDIN_URLS,
  type FollowupAckRequest,
  type PendingFollowupJob
} from '@bluechip-automations/shared';
import { randomDelayMs, sleep } from '../../shared/timing.js';
import type { FollowupDispatchSummary } from '../../shared/types.js';
import {
  inspectActiveThreadForFollowup,
  temporarilyClearUnreadFilter
} from '../dom/followup.reader.js';
import { sendMessageInActiveThread } from '../dom/message.sender.js';
import {
  findConversationThread,
  getActiveThreadIdFromLocation,
  getThreadCandidateName,
  getThreadId,
  openConversationThread,
  verifyActiveThreadForCandidate
} from '../dom/thread.reader.js';

export async function dispatchProposalFollowups(
  jobs: PendingFollowupJob[],
  senderName: string
): Promise<FollowupDispatchSummary> {
  if (LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(window.location.href)) {
    return {
      results: [],
      pausedReason: 'LinkedIn requires login or security checkpoint verification.'
    };
  }

  const results: FollowupAckRequest[] = [];
  const unresolved: PendingFollowupJob[] = [];

  for (const job of jobs) {
    const outcome = await processSingleFollowupJob(job, senderName);
    if (outcome === 'not_found') {
      unresolved.push(job);
      continue;
    }
    results.push(outcome);
    await sleep(randomDelayMs(2500, 4500));
  }

  // Via Services Page proposal threads are usually already marked read, so if the inbox has
  // LinkedIn's Unread filter enabled, temporarily switch to all threads for remaining jobs.
  if (unresolved.length > 0) {
    const restoreFilter = await temporarilyClearUnreadFilter();
    try {
      for (const job of unresolved) {
        const outcome = await processSingleFollowupJob(job, senderName);
        if (outcome === 'not_found') {
          results.push({
            id: job.id,
            status: 'failed',
            error: 'Proposal conversation not found in LinkedIn Messaging'
          });
        } else {
          results.push(outcome);
        }
        await sleep(randomDelayMs(2500, 4500));
      }
    } finally {
      if (restoreFilter) await restoreFilter();
    }
  }

  return { results };
}

async function processSingleFollowupJob(
  job: PendingFollowupJob,
  senderName: string
): Promise<FollowupAckRequest | 'not_found'> {
  const threadEl = await findConversationThread(job.clientName, job.threadId ?? '', {
    allowInitialSurname: true
  });
  if (!threadEl) return 'not_found';

  const resolvedName = getThreadCandidateName(threadEl) ?? job.clientName;
  const fallbackThreadId = getThreadId(threadEl, resolvedName);
  const opened = await openConversationThread(threadEl, job.clientName, {
    matchOptions: { allowInitialSurname: true }
  });
  const verification = verifyActiveThreadForCandidate(job.clientName, job.threadId ?? undefined, {
    allowInitialSurname: true
  });
  const resolvedThreadId = verification.activeThreadId ?? getActiveThreadIdFromLocation() ?? fallbackThreadId;

  if (!opened || !verification.ok) {
    return {
      id: job.id,
      status: 'failed',
      threadId: resolvedThreadId,
      error: `Refused follow-up: ${verification.reason ?? 'Active LinkedIn thread mismatch'}`
    };
  }

  const inspection = inspectActiveThreadForFollowup(job.followupMessage, senderName);
  if (inspection.hasResume) {
    return {
      id: job.id,
      status: 'skipped_has_resume',
      threadId: resolvedThreadId
    };
  }

  if (inspection.followupAlreadySent) {
    return {
      id: job.id,
      status: 'sent',
      threadId: resolvedThreadId
    };
  }

  if (!inspection.hasProposal) {
    return {
      id: job.id,
      status: 'skipped_no_proposal',
      threadId: resolvedThreadId
    };
  }

  const sent = await sendMessageInActiveThread(job.followupMessage);
  return sent
    ? { id: job.id, status: 'sent', threadId: resolvedThreadId }
    : {
        id: job.id,
        status: 'failed',
        threadId: resolvedThreadId,
        error: 'Could not send resume follow-up message in composer'
      };
}
