import {
  LINKEDIN_URLS,
  buildLinkedInFollowupMessage,
  type LinkedInNotificationJob,
  type NotificationAckRequest
} from '@bluechip-automations/shared';
import { randomDelayMs, sleep } from '../../shared/timing.js';
import type { NotificationDispatchSummary } from '../../shared/types.js';
import { sendMessageInActiveThread } from '../dom/message.sender.js';
import { findConversationThread, openConversationThread } from '../dom/thread.reader.js';

export async function dispatchLinkedInNotifications(
  jobs: LinkedInNotificationJob[]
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
