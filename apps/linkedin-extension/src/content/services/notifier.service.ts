import {
  LINKEDIN_URLS,
  PROPOSAL_DEFAULTS,
  buildLinkedInFollowupMessage,
  buildLinkedInThreadUrl,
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
  verifyActiveThreadForCandidate,
  waitForDirectThreadReady
} from '../dom/thread.reader.js';

export type NotificationProgressCallback = (
  result: NotificationAckRequest
) => void | Promise<void>;

export interface NotificationDispatchOptions {
  directOnly?: boolean;
}

type NotificationJobAttempt =
  | { kind: 'ack'; result: NotificationAckRequest }
  | { kind: 'not_found' }
  | { kind: 'needs_direct_url' };

export async function dispatchLinkedInNotifications(
  jobs: LinkedInNotificationJob[],
  senderName: string = PROPOSAL_DEFAULTS.SENDER_NAME,
  onJobResult?: NotificationProgressCallback,
  options: NotificationDispatchOptions = {}
): Promise<NotificationDispatchSummary> {
  if (LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(window.location.href)) {
    return {
      results: [],
      pausedReason: 'LinkedIn requires login or security checkpoint verification.'
    };
  }

  const results: NotificationAckRequest[] = [];
  const directFallbackJobs: LinkedInNotificationJob[] = [];

  if (options.directOnly) {
    for (const job of jobs) {
      const result = await processDirectUrlNotificationJob(job, senderName);
      results.push(result);
      await onJobResult?.(result);
    }
    return { results };
  }

  const unresolved: LinkedInNotificationJob[] = [];

  for (const job of jobs) {
    const attempt = await processSidebarNotificationJob(job, senderName);
    if (attempt.kind === 'not_found') {
      unresolved.push(job);
      continue;
    }
    if (attempt.kind === 'needs_direct_url') {
      directFallbackJobs.push(job);
      continue;
    }
    results.push(attempt.result);
    await onJobResult?.(attempt.result);
  }

  // Candidate backfill threads are typically already read, so if LinkedIn's Unread filter
  // pill is currently active, temporarily clear it only for remaining unresolved jobs.
  if (unresolved.length > 0) {
    const restoreFilter = await temporarilyClearUnreadFilter();
    try {
      for (const job of unresolved) {
        const attempt = await processSidebarNotificationJob(job, senderName);
        if (attempt.kind === 'needs_direct_url') {
          directFallbackJobs.push(job);
          continue;
        }
        if (attempt.kind === 'not_found') {
          if (buildLinkedInThreadUrl(job.threadId)) {
            directFallbackJobs.push(job);
            continue;
          }
          const failedOutcome: NotificationAckRequest = {
            id: job.id,
            status: 'failed',
            error: 'Conversation not found in loaded LinkedIn inbox'
          };
          results.push(failedOutcome);
          await onJobResult?.(failedOutcome);
          continue;
        }
        results.push(attempt.result);
        await onJobResult?.(attempt.result);
      }
    } finally {
      if (restoreFilter) await restoreFilter();
    }
  }

  return {
    results,
    ...(directFallbackJobs.length > 0 ? { directFallbackJobs } : {})
  };
}

async function processSidebarNotificationJob(
  job: LinkedInNotificationJob,
  senderName: string
): Promise<NotificationJobAttempt> {
  const threadEl = await findConversationThread(job.candidateName, job.threadId);
  if (!threadEl) {
    return { kind: 'not_found' };
  }

  const opened = await openConversationThread(threadEl, job.candidateName);
  const verification = verifyActiveThreadForCandidate(job.candidateName, job.threadId);
  if (!opened || !verification.ok) {
    // If clicking a name match opened a different thread (e.g., two candidates with the same
    // name) and we have a canonical URL thread ID, defer to direct thread-URL navigation.
    if (buildLinkedInThreadUrl(job.threadId)) {
      console.info(
        `[ResumeWatcher] ${job.candidateName}: deferring to canonical thread URL ${job.threadId}`
      );
      return { kind: 'needs_direct_url' };
    }

    const reason =
      verification.reason ??
      `Could not verify active LinkedIn conversation for "${job.candidateName}"`;
    console.warn(`[ResumeWatcher] ${reason}; skipping DM`);
    return {
      kind: 'ack',
      result: {
        id: job.id,
        status: 'failed',
        error: `Refused to notify: ${reason}`
      }
    };
  }

  const result = await verifyAndSendNotificationInActivePane(job, senderName);
  return { kind: 'ack', result };
}

async function processDirectUrlNotificationJob(
  job: LinkedInNotificationJob,
  senderName: string
): Promise<NotificationAckRequest> {
  const verification = await waitForDirectThreadReady(job.candidateName, job.threadId);
  if (!verification.ok) {
    const reason =
      verification.reason ??
      `Direct thread navigation could not verify LinkedIn conversation for "${job.candidateName}"`;
    console.warn(`[ResumeWatcher] ${reason}; skipping DM`);
    return {
      id: job.id,
      status: 'failed',
      error: `Refused to notify: ${reason}`
    };
  }

  return await verifyAndSendNotificationInActivePane(job, senderName);
}

async function verifyAndSendNotificationInActivePane(
  job: LinkedInNotificationJob,
  senderName: string
): Promise<NotificationAckRequest> {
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
