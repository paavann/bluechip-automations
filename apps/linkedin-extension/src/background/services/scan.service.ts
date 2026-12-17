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
import { ensureMessagingTabReady, pauseForAuthWall, refreshBadge } from './tab.service.js';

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

    const summary = (await chrome.tabs
      .sendMessage(tab.id, message)
      .catch(() => null)) as ScanSummary | null;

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

    await updateRuntimeState((curr) => ({
      ...curr,
      lastScanAt: new Date().toISOString(),
      lastResult:
        summary.capturedCount > 0
          ? `Captured ${summary.capturedCount} resume(s)`
          : `Checked ${summary.scannedThreads} thread(s) — no new resumes`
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
