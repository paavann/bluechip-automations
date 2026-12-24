import {
  LINKEDIN_URLS,
  PROPOSAL_DEFAULTS,
  buildLinkedInFollowupMessage,
  type LinkedInNotificationJob,
  type NotificationAckRequest
} from '@bluechip-automations/shared';
import { randomDelayMs, sleep } from '../../shared/timing.js';
import type { NotificationDispatchSummary } from '../../shared/types.js';
import { sendMessageInActiveThread } from '../dom/message.sender.js';
import { inspectActiveThreadMessages } from '../dom/thread-messages.reader.js';
import { findConversationThread, openConversationThread } from '../dom/thread.reader.js';

export async function dispatchLinkedInNotifications(
  jobs: LinkedInNotificationJob[],
  senderName: string = PROPOSAL_DEFAULTS.SENDER_NAME
): Promise<NotificationDispatchSummary> {
  if (LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(window.location.href)) {
    return {
      results: [],
      pausedReason: 'LinkedIn requires login or security checkpoint verification.'
    };
  }

  const results: NotificationAckRequest[] = [];

  for (const job of jobs) {
    const threadEl = await findConversationThread(job.candidateName, job.threadId);
    if (!threadEl) {
      results.push({
        id: job.id,
        status: 'failed',
        error: 'Conversation not found in loaded LinkedIn inbox'
      });
      continue;
    }

    await openConversationThread(threadEl);

    const inspection = inspectActiveThreadMessages(senderName);
    if (inspection.hasEmailNotificationAlreadySent) {
      console.info(
        `[ResumeWatcher] ${job.candidateName}: email notification already exists in LinkedIn thread; skipping duplicate DM`
      );
      results.push({ id: job.id, status: 'sent' });
      continue;
    }

    const message =
      job.personalizedMessage?.trim() ||
      buildLinkedInFollowupMessage(job.firstName, job.candidateName);
    const sent = await sendMessageInActiveThread(message);

    results.push(
      sent
        ? { id: job.id, status: 'sent' }
        : { id: job.id, status: 'failed', error: 'Could not send message in composer' }
    );

    await sleep(randomDelayMs(3000, 5000));
  }

  return { results };
}
