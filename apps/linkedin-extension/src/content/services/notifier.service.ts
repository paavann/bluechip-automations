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
  MAX_NOTIFICATION_SCROLLS,
  findConversationThread,
  openConversationThread,
  searchConversationThreadByName,
  verifyActiveThreadForCandidate,
  waitForConversationListReady,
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

  const initialThreadCount = await waitForConversationListReady();
  console.info(
    `[ResumeWatcher] Dispatching ${jobs.length} notification(s); loaded inbox threads=${initialThreadCount}`
  );

  let unresolved = await runSidebarNotificationPass(
    jobs,
    senderName,
    results,
    directFallbackJobs,
    onJobResult
  );

  // Candidate backfill threads are typically already read. If LinkedIn's Unread filter pill
  // was active during Pass 1, clear it once and search deeper across the full inbox.
  if (unresolved.length > 0) {
    const restoreFilter = await temporarilyClearUnreadFilter();
    try {
      if (restoreFilter) {
        await waitForConversationListReady();
        unresolved = await runSidebarNotificationPass(
          unresolved,
          senderName,
          results,
          directFallbackJobs,
          onJobResult
        );
      }

      // Final deep lookup fallback via LinkedIn's "Search messages" box before giving up
      // (or deferring to canonical thread URLs when available).
      const stillUnresolved: LinkedInNotificationJob[] = [];
      for (const job of unresolved) {
        if (buildLinkedInThreadUrl(job.threadId)) {
          directFallbackJobs.push(job);
          continue;
        }
        const searchOutcome = await tryNotifyViaInboxSearch(job, senderName);
        if (searchOutcome === 'not_found') {
          stillUnresolved.push(job);
          continue;
        }
        results.push(searchOutcome);
        await onJobResult?.(searchOutcome);
      }

      for (const job of stillUnresolved) {
        const failedOutcome: NotificationAckRequest = {
          id: job.id,
          status: 'failed',
          error: 'Conversation not found in loaded LinkedIn inbox or message search'
        };
        results.push(failedOutcome);
        await onJobResult?.(failedOutcome);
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

async function runSidebarNotificationPass(
  jobs: LinkedInNotificationJob[],
  senderName: string,
  results: NotificationAckRequest[],
  directFallbackJobs: LinkedInNotificationJob[],
  onJobResult?: NotificationProgressCallback
): Promise<LinkedInNotificationJob[]> {
  const unresolved: LinkedInNotificationJob[] = [];
  let inboxExhausted = false;

  for (const job of jobs) {
    const attempt = await processSidebarNotificationJob(job, senderName, {
      maxScrolls: MAX_NOTIFICATION_SCROLLS,
      skipScroll: inboxExhausted,
      onReachedEnd: () => {
        inboxExhausted = true;
      }
    });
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

  return unresolved;
}

async function processSidebarNotificationJob(
  job: LinkedInNotificationJob,
  senderName: string,
  scrollOpts: { maxScrolls: number; skipScroll: boolean; onReachedEnd: () => void }
): Promise<NotificationJobAttempt> {
  const threadEl = await findConversationThread(job.candidateName, job.threadId, scrollOpts);
  if (!threadEl) {
    return { kind: 'not_found' };
  }

  return await notifyInMatchedThreadEl(job, threadEl, senderName);
}

async function tryNotifyViaInboxSearch(
  job: LinkedInNotificationJob,
  senderName: string
): Promise<NotificationAckRequest | 'not_found'> {
  const { threadEl, cleanup } = await searchConversationThreadByName(
    job.candidateName,
    job.threadId
  );

  try {
    if (!threadEl) return 'not_found';
    const attempt = await notifyInMatchedThreadEl(job, threadEl, senderName);
    if (attempt.kind === 'ack') return attempt.result;
    return 'not_found';
  } finally {
    await cleanup();
  }
}

async function notifyInMatchedThreadEl(
  job: LinkedInNotificationJob,
  threadEl: Element,
  senderName: string
): Promise<NotificationJobAttempt> {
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
