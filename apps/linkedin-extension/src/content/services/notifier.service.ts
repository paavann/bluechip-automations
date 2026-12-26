import {
  LINKEDIN_URLS,
  PROPOSAL_DEFAULTS,
  buildLinkedInFollowupMessage,
  type LinkedInNotificationJob,
  type NotificationAckRequest
} from '@bluechip-automations/shared';
import { randomDelayMs, sleep } from '../../shared/timing.js';
import type { NotificationDispatchSummary } from '../../shared/types.js';
import {
  temporarilyClearUnreadFilter,
  verifyActiveThreadHasResume
} from '../dom/followup.reader.js';
import { sendMessageInActiveThread } from '../dom/message.sender.js';
import { inspectActiveThreadMessages } from '../dom/thread-messages.reader.js';
import {
  findConversationThread,
  openConversationThread,
  verifyActiveThreadForCandidate
} from '../dom/thread.reader.js';

export type NotificationProgressCallback = (
  result: NotificationAckRequest
) => void | Promise<void>;

export async function dispatchLinkedInNotifications(
  jobs: LinkedInNotificationJob[],
  senderName: string = PROPOSAL_DEFAULTS.SENDER_NAME,
  onJobResult?: NotificationProgressCallback
): Promise<NotificationDispatchSummary> {
  if (LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(window.location.href)) {
    return {
      results: [],
      pausedReason: 'LinkedIn requires login or security checkpoint verification.'
    };
  }

  const results: NotificationAckRequest[] = [];
  const unresolved: LinkedInNotificationJob[] = [];

  for (const job of jobs) {
    const outcome = await processSingleNotificationJob(job, senderName);
    if (outcome === 'not_found') {
      unresolved.push(job);
      continue;
    }
    results.push(outcome);
    await onJobResult?.(outcome);
  }

  // Candidate backfill threads are typically already read, so if LinkedIn's Unread filter
  // pill is currently active, temporarily clear it only for remaining unresolved jobs.
  if (unresolved.length > 0) {
    const restoreFilter = await temporarilyClearUnreadFilter();
    try {
      for (const job of unresolved) {
        const outcome = await processSingleNotificationJob(job, senderName);
        const finalOutcome: NotificationAckRequest =
          outcome === 'not_found'
            ? {
                id: job.id,
                status: 'failed',
                error: 'Conversation not found in loaded LinkedIn inbox'
              }
            : outcome;
        results.push(finalOutcome);
        await onJobResult?.(finalOutcome);
      }
    } finally {
      if (restoreFilter) await restoreFilter();
    }
  }

  return { results };
}

async function processSingleNotificationJob(
  job: LinkedInNotificationJob,
  senderName: string
): Promise<NotificationAckRequest | 'not_found'> {
  const threadEl = await findConversationThread(job.candidateName, job.threadId);
  if (!threadEl) {
    return 'not_found';
  }

  const opened = await openConversationThread(threadEl, job.candidateName);
  const verification = verifyActiveThreadForCandidate(job.candidateName, job.threadId);
  if (!opened || !verification.ok) {
    const reason =
      verification.reason ??
      `Could not verify active LinkedIn conversation for "${job.candidateName}"`;
    console.warn(`[ResumeWatcher] ${reason}; skipping DM`);
    return {
      id: job.id,
      status: 'failed',
      error: `Refused to notify: ${reason}`
    };
  }

  const inspection = inspectActiveThreadMessages(senderName);
  if (inspection.hasEmailNotificationAlreadySent) {
    console.info(
      `[ResumeWatcher] ${job.candidateName}: email notification already exists in verified thread; skipping duplicate DM`
    );
    return { id: job.id, status: 'sent' };
  }

  const resumeCheck = await verifyActiveThreadHasResume(senderName);
  if (!resumeCheck.hasResume) {
    const reason = resumeCheck.hasProposal
      ? 'Refused to notify: thread only contains a service proposal with no resume attached'
      : 'Refused to notify: no resume attachment found in verified LinkedIn thread';
    console.warn(`[ResumeWatcher] ${job.candidateName}: ${reason}`);
    return {
      id: job.id,
      status: 'failed',
      error: reason
    };
  }

  const message =
    job.personalizedMessage?.trim() ||
    buildLinkedInFollowupMessage(job.firstName, job.candidateName);
  const sent = await sendMessageInActiveThread(message);

  await sleep(randomDelayMs(3000, 5000));
  return sent
    ? { id: job.id, status: 'sent' }
    : { id: job.id, status: 'failed', error: 'Could not send message in composer' };
}
