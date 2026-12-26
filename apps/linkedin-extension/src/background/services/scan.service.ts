import type { BackfillDateRangeJob } from '@bluechip-automations/shared';
import {
  BACKFILL_LOCK_TTL_MS,
  LONG_TASK_LOCK_TTL_MS,
  getRuntimeState,
  getSettings,
  isScanLocked,
  setScanLocked,
  updateRuntimeState
} from '../../shared/storage.js';
import { randomDelayMs, sleep } from '../../shared/timing.js';
import type { ExtensionMessage, ProposalBatchSummary, ScanSummary } from '../../shared/types.js';
import {
  acknowledgeBackfillJob,
  fetchPendingBackfillJob,
  fetchPendingFollowups,
  fetchPendingNotifications,
  fetchSenderName,
  flushPendingQueue,
  reloadIfBackendUpdatedExtension
} from './backend.service.js';
import { dispatchPendingNotifications } from './notification.service.js';
import { dispatchDueProposalFollowups, runStep7Proposals } from './proposal.service.js';
import {
  ensureMessagingTabReady,
  pauseForAuthWall,
  refreshBadge,
  sendMessageToTabWithInjectFallback
} from './tab.service.js';

export type ScanTrigger = 'alarm' | 'manual' | 'activity';

const WORKER_KEEPALIVE_INTERVAL_MS = 20_000;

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

    const pendingBackfill = await fetchPendingBackfillJob(settings.serverUrl);
    if (pendingBackfill) {
      const backfillSummary = await executeBackfillJob(
        tab.id,
        settings.serverUrl,
        pendingBackfill
      );
      await dispatchPendingNotifications(tab.id);
      return backfillSummary;
    }

    const [latestState, senderName] = await Promise.all([
      getRuntimeState(),
      fetchSenderName(settings.serverUrl)
    ]);
    const message: ExtensionMessage = {
      type: 'SCAN_MESSAGES',
      unreadOnly: settings.unreadOnly,
      processedKeys: latestState.processedKeys,
      senderName
    };

    const summary = await withWorkerKeepaliveAndLock(LONG_TASK_LOCK_TTL_MS, () =>
      sendMessageToTabWithInjectFallback<ScanSummary>(tab.id!, message)
    );

    if (summary?.busy) {
      return summary;
    }

    if (summary?.pausedReason) {
      await pauseForAuthWall(summary.pausedReason);
      return summary;
    }

    const { notifiedCount, followupCount } = await withWorkerKeepaliveAndLock(
      LONG_TASK_LOCK_TTL_MS,
      async () => ({
        notifiedCount: await dispatchPendingNotifications(tab.id!),
        followupCount: await dispatchDueProposalFollowups(tab.id!)
      })
    );

    if (!summary) {
      await updateRuntimeState((curr) => ({
        ...curr,
        lastScanAt: new Date().toISOString(),
        lastResult:
          notifiedCount > 0 || followupCount > 0
            ? `Notified ${notifiedCount} • followed up ${followupCount}`
            : 'LinkedIn tab not ready yet'
      }));
      return null;
    }

    await updateRuntimeState((curr) => ({
      ...curr,
      lastScanAt: new Date().toISOString(),
      lastResult: formatScanResult(summary, notifiedCount, followupCount)
    }));

    if (trigger === 'alarm') {
      await runStep7Proposals('alarm');
    }

    return summary;
  } finally {
    await setScanLocked(false);
    await refreshBadge();
  }
}

export async function runProposalsManually(): Promise<ProposalBatchSummary | null> {
  const state = await getRuntimeState();
  if (state.pausedReason) return null;
  if (await isScanLocked()) return null;

  await setScanLocked(true);
  try {
    return await runStep7Proposals('manual');
  } finally {
    await setScanLocked(false);
    await refreshBadge();
  }
}

/**
 * Lightweight poll for local backend work (dev backfill jobs or sent-email LinkedIn notifications)
 * so queued tasks run promptly without touching LinkedIn when nothing is queued.
 */
export async function runQueuedBackendTasks(): Promise<void> {
  const [settings, state] = await Promise.all([getSettings(), getRuntimeState()]);
  if (!settings.enabled || state.pausedReason) return;
  if (await isScanLocked()) return;

  if (await reloadIfBackendUpdatedExtension(settings.serverUrl)) {
    return;
  }

  const [pendingBackfill, pendingNotifications, pendingFollowups] = await Promise.all([
    fetchPendingBackfillJob(settings.serverUrl),
    settings.autoNotifyOnEmailSent
      ? fetchPendingNotifications(settings.serverUrl)
      : Promise.resolve([]),
    settings.autoFollowupProposals
      ? fetchPendingFollowups(settings.serverUrl)
      : Promise.resolve([])
  ]);

  if (!pendingBackfill && pendingNotifications.length === 0 && pendingFollowups.length === 0) {
    return;
  }

  const lockTtlMs = pendingBackfill ? BACKFILL_LOCK_TTL_MS : LONG_TASK_LOCK_TTL_MS;
  await setScanLocked(true, lockTtlMs);
  try {
    const tab = await ensureMessagingTabReady(true);
    if (!tab?.id) return;

    if (pendingBackfill) {
      await executeBackfillJob(tab.id, settings.serverUrl, pendingBackfill);
    }

    await withWorkerKeepaliveAndLock(lockTtlMs, async () => {
      if (settings.autoNotifyOnEmailSent && (pendingNotifications.length > 0 || pendingBackfill)) {
        await dispatchPendingNotifications(tab.id!);
      }

      if (settings.autoFollowupProposals && pendingFollowups.length > 0) {
        await dispatchDueProposalFollowups(tab.id!);
      }
    });
  } finally {
    await setScanLocked(false);
    await refreshBadge();
  }
}

async function executeBackfillJob(
  tabId: number,
  serverUrl: string,
  job: BackfillDateRangeJob
): Promise<ScanSummary | null> {
  await setScanLocked(true, BACKFILL_LOCK_TTL_MS);
  await acknowledgeBackfillJob(serverUrl, { id: job.id, status: 'running' });

  const [latestState, senderName] = await Promise.all([
    getRuntimeState(),
    fetchSenderName(serverUrl)
  ]);
  const message: ExtensionMessage = {
    type: 'SCAN_MESSAGES',
    unreadOnly: job.unreadOnly,
    processedKeys: latestState.processedKeys,
    senderName,
    dateRange: {
      jobId: job.id,
      startDate: job.startDate,
      endDate: job.endDate,
      ...(job.skipNotify ? { skipNotify: true } : {})
    }
  };

  const summary = await withWorkerKeepaliveAndLock(BACKFILL_LOCK_TTL_MS, () =>
    sendMessageToTabWithInjectFallback<ScanSummary>(tabId, message)
  );

  if (summary?.pausedReason) {
    await acknowledgeBackfillJob(serverUrl, {
      id: job.id,
      status: 'failed',
      error: summary.pausedReason
    });
    await pauseForAuthWall(summary.pausedReason);
    return summary;
  }

  if (!summary) {
    await acknowledgeBackfillJob(serverUrl, {
      id: job.id,
      status: 'failed',
      error: 'LinkedIn tab not ready during backfill scan'
    });
    return null;
  }

  await acknowledgeBackfillJob(serverUrl, {
    id: job.id,
    status: 'completed',
    scannedThreads: summary.scannedThreads,
    capturedCount: summary.capturedCount,
    skippedCount: summary.skippedCount,
    failedCount: summary.failedCount ?? 0,
    ...(summary.lastError ? { error: summary.lastError } : {})
  });

  await updateRuntimeState((curr) => ({
    ...curr,
    lastScanAt: new Date().toISOString(),
    lastResult: formatScanResult(summary, 0)
  }));

  return summary;
}

/**
 * Keeps the MV3 service worker awake and continuously refreshes the active scan lock
 * while long-running inbox scans, notifications, backfills, or follow-ups execute.
 */
async function withWorkerKeepaliveAndLock<T>(
  lockTtlMs: number,
  task: () => Promise<T>
): Promise<T> {
  await setScanLocked(true, lockTtlMs);
  const keepaliveTimer = setInterval(() => {
    void chrome.runtime.getPlatformInfo().catch(() => undefined);
    void setScanLocked(true, lockTtlMs).catch(() => undefined);
  }, WORKER_KEEPALIVE_INTERVAL_MS);

  try {
    return await task();
  } finally {
    clearInterval(keepaliveTimer);
  }
}

function formatScanResult(
  summary: ScanSummary,
  notifiedCount: number,
  followupCount = 0
): string {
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
  if (followupCount > 0) {
    parts.push(`followed up ${followupCount}`);
  }
  return parts.join(' • ');
}
