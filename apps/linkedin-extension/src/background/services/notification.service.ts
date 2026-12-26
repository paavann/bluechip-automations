import {
  LINKEDIN_URLS,
  buildLinkedInThreadUrl,
  type LinkedInNotificationJob
} from '@bluechip-automations/shared';
import { getSettings, updateRuntimeState } from '../../shared/storage.js';
import { randomDelayMs, sleep } from '../../shared/timing.js';
import type { ExtensionMessage, NotificationDispatchSummary } from '../../shared/types.js';
import {
  acknowledgeNotification,
  fetchPendingNotifications,
  fetchSenderName
} from './backend.service.js';
import {
  navigateTabToUrl,
  pauseForAuthWall,
  sendMessageToTabWithInjectFallback
} from './tab.service.js';

export async function dispatchPendingNotifications(tabId: number): Promise<number> {
  const settings = await getSettings();
  if (!settings.autoNotifyOnEmailSent) return 0;

  const jobs = await fetchPendingNotifications(settings.serverUrl);
  if (jobs.length === 0) return 0;

  const senderName = await fetchSenderName(settings.serverUrl);
  const message: ExtensionMessage = {
    type: 'SEND_LINKEDIN_NOTIFICATIONS',
    jobs,
    senderName
  };

  const dispatchResult = await sendMessageToTabWithInjectFallback<NotificationDispatchSummary>(
    tabId,
    message
  );

  if (!dispatchResult) return 0;

  if (dispatchResult.pausedReason) {
    await pauseForAuthWall(dispatchResult.pausedReason);
    return 0;
  }

  let sentCount = 0;
  for (const ack of dispatchResult.results) {
    await acknowledgeNotification(settings.serverUrl, ack);
    if (ack.status === 'sent') sentCount++;
  }

  const fallbackJobs = dispatchResult.directFallbackJobs ?? [];
  if (fallbackJobs.length > 0) {
    sentCount += await dispatchDirectThreadFallbacks(
      tabId,
      fallbackJobs,
      senderName,
      settings.serverUrl
    );
  }

  if (sentCount > 0) {
    await updateRuntimeState((curr) => ({
      ...curr,
      lastResult: `Notified ${sentCount} candidate(s) on LinkedIn`
    }));
  }

  return sentCount;
}

async function dispatchDirectThreadFallbacks(
  tabId: number,
  jobs: LinkedInNotificationJob[],
  senderName: string,
  serverUrl: string
): Promise<number> {
  let sentCount = 0;
  let navigatedDirect = false;

  for (const job of jobs) {
    const threadUrl = buildLinkedInThreadUrl(job.threadId);
    if (!threadUrl) {
      await acknowledgeNotification(serverUrl, {
        id: job.id,
        status: 'failed',
        error: 'Conversation not found in loaded LinkedIn inbox'
      });
      continue;
    }

    const navTab = await navigateTabToUrl(tabId, threadUrl);
    navigatedDirect = true;
    if (!navTab) {
      break;
    }

    const directSummary = await sendMessageToTabWithInjectFallback<NotificationDispatchSummary>(
      tabId,
      {
        type: 'SEND_LINKEDIN_NOTIFICATIONS',
        jobs: [job],
        senderName,
        directOnly: true
      } satisfies ExtensionMessage
    );

    if (!directSummary) {
      await acknowledgeNotification(serverUrl, {
        id: job.id,
        status: 'failed',
        error: 'Direct LinkedIn thread tab did not respond'
      });
      continue;
    }

    if (directSummary.pausedReason) {
      await pauseForAuthWall(directSummary.pausedReason);
      break;
    }

    for (const ack of directSummary.results) {
      await acknowledgeNotification(serverUrl, ack);
      if (ack.status === 'sent') sentCount++;
    }

    await sleep(randomDelayMs(2000, 3500));
  }

  if (navigatedDirect) {
    await navigateTabToUrl(tabId, LINKEDIN_URLS.MESSAGING).catch(() => null);
  }

  return sentCount;
}
