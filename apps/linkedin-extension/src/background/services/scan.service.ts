import {
  getRuntimeState,
  getSettings,
  isScanLocked,
  setScanLocked,
  updateRuntimeState
} from '../../shared/storage.js';
import type { ExtensionMessage, ScanSummary } from '../../shared/types.js';
import { scheduleNextPollAlarm } from './alarm.service.js';
import { flushPendingQueue } from './backend.service.js';
import { dispatchPendingNotifications } from './notification.service.js';
import {
  ensureMessagingTabReady,
  pauseForAuthWall,
  refreshBadge,
  sendMessageToTabWithInjectFallback
} from './tab.service.js';

export type ScanTrigger = 'alarm' | 'manual' | 'activity';

export async function runScan(trigger: ScanTrigger): Promise<ScanSummary | null> {
  const [settings, state] = await Promise.all([getSettings(), getRuntimeState()]);

  if (trigger !== 'manual' && !settings.enabled) return null;
  if (state.pausedReason) return null;
  if (await isScanLocked()) return null;

  await setScanLocked(true);
  try {
    await flushPendingQueue();

    const tab = await ensureMessagingTabReady(trigger !== 'activity');
    if (!tab?.id) return null;

    const latestState = await getRuntimeState();
    const message: ExtensionMessage = {
      type: 'SCAN_MESSAGES',
      unreadOnly: settings.unreadOnly,
      processedKeys: latestState.processedKeys
    };

    const summary = await sendMessageToTabWithInjectFallback<ScanSummary>(tab.id, message);

    if (!summary) {
      await updateRuntimeState((curr) => ({
        ...curr,
        lastScanAt: new Date().toISOString(),
        lastResult: 'LinkedIn tab not ready yet'
      }));
      return null;
    }

    if (summary.pausedReason) {
      await pauseForAuthWall(summary.pausedReason);
      return summary;
    }

    const notifiedCount = await dispatchPendingNotifications(tab.id);

    await updateRuntimeState((curr) => ({
      ...curr,
      lastScanAt: new Date().toISOString(),
      lastResult: formatScanResult(summary, notifiedCount)
    }));

    return summary;
  } finally {
    await setScanLocked(false);
    await refreshBadge();
    if (trigger === 'alarm') {
      await scheduleNextPollAlarm();
    }
  }
}

function formatScanResult(summary: ScanSummary, notifiedCount: number): string {
  const parts: string[] = [];
  if (summary.capturedCount > 0) {
    parts.push(`Captured ${summary.capturedCount} resume(s)`);
  } else {
    parts.push(`Checked ${summary.scannedThreads} thread(s)`);
  }
  if (notifiedCount > 0) {
    parts.push(`notified ${notifiedCount}`);
  }
  return parts.join(' • ');
}
