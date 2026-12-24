import { getSettings, updateRuntimeState } from '../../shared/storage.js';
import type { ExtensionMessage, NotificationDispatchSummary } from '../../shared/types.js';
import {
  acknowledgeNotification,
  fetchPendingNotifications,
  fetchSenderName
} from './backend.service.js';
import { pauseForAuthWall, sendMessageToTabWithInjectFallback } from './tab.service.js';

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

  if (sentCount > 0) {
    await updateRuntimeState((curr) => ({
      ...curr,
      lastResult: `Notified ${sentCount} candidate(s) on LinkedIn`
    }));
  }

  return sentCount;
}
