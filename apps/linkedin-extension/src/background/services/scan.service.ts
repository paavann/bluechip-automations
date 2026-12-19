import {
  getRuntimeState,
  getSettings,
  isScanLocked,
  setScanLocked,
  updateRuntimeState
} from '../../shared/storage.js';
import { randomDelayMs, sleep } from '../../shared/timing.js';
import type { ExtensionMessage, ScanSummary } from '../../shared/types.js';
import {
  flushPendingQueue,
  reloadIfBackendUpdatedExtension
} from './backend.service.js';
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
    // Small randomized pre-scan jitter on background alarms so requests don't fire on an exact tick.
    if (trigger === 'alarm') {
      await sleep(randomDelayMs(1000, 12_000));
    }

    if (await reloadIfBackendUpdatedExtension(settings.serverUrl)) {
      return null;
    }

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

    if (summary?.pausedReason) {
      await pauseForAuthWall(summary.pausedReason);
      return summary;
    }

    const notifiedCount = await dispatchPendingNotifications(tab.id);

    if (!summary) {
      await updateRuntimeState((curr) => ({
        ...curr,
        lastScanAt: new Date().toISOString(),
        lastResult:
          notifiedCount > 0
            ? `Notified ${notifiedCount} • inbox tab still loading`
            : 'LinkedIn tab not ready yet'
      }));
      return null;
    }

    await updateRuntimeState((curr) => ({
      ...curr,
      lastScanAt: new Date().toISOString(),
      lastResult: formatScanResult(summary, notifiedCount)
    }));

    return summary;
  } finally {
    await setScanLocked(false);
    await refreshBadge();
  }
}

function formatScanResult(summary: ScanSummary, notifiedCount: number): string {
  const parts: string[] = [];
  if (summary.capturedCount > 0) {
    parts.push(`Captured ${summary.capturedCount} resume(s)`);
  } else {
    parts.push(`Checked ${summary.scannedThreads} thread(s)`);
  }
  if (summary.failedCount && summary.failedCount > 0) {
    parts.push(`${summary.failedCount} failed (${summary.lastError ?? 'see console'})`);
  }
  if (notifiedCount > 0) {
    parts.push(`notified ${notifiedCount}`);
  }
  return parts.join(' • ');
}
