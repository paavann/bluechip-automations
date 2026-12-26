import type { ResumeProcessRequest } from '@bluechip-automations/shared';
import {
  BACKFILL_LOCK_TTL_MS,
  LONG_TASK_LOCK_TTL_MS,
  getRuntimeState,
  getSettings,
  setCapturedDownload,
  setPendingCapture,
  setScanLocked,
  updateRuntimeState,
  updateSettings
} from '../../shared/storage.js';
import type { ExtensionMessage, PopupStateResponse } from '../../shared/types.js';
import {
  ensurePollAlarmExists,
  scheduleDebouncedActivityAlarm,
  scheduleNextPollAlarm
} from '../services/alarm.service.js';
import {
  acknowledgeBackfillJob,
  acknowledgeNotification,
  fetchProposalState,
  fetchResumeStats,
  flushPendingQueue,
  recordSubmittedProposal,
  submitResumeToBackend,
  syncBackendLifecycle
} from '../services/backend.service.js';
import { waitForCapturedDownload } from '../services/download.service.js';
import { runProposalsManually, runScan } from '../services/scan.service.js';
import { keepTabAwake, pauseForAuthWall, refreshBadge } from '../services/tab.service.js';

export async function handleRuntimeMessage(
  message: ExtensionMessage,
  sender: chrome.runtime.MessageSender
): Promise<unknown> {
  switch (message.type) {
    case 'CONTENT_READY': {
      const settings = await getSettings();
      await ensurePollAlarmExists();
      if (sender.tab) {
        await keepTabAwake(sender.tab);
      }
      return { ok: true, enabled: settings.enabled };
    }

    case 'CONVERSATION_LIST_ACTIVITY': {
      const settings = await getSettings();
      if (!settings.enabled) {
        return { ok: true, scheduled: false };
      }
      await scheduleDebouncedActivityAlarm();
      return { ok: true, scheduled: true };
    }

    case 'CHECK_ALREADY_PROCESSED': {
      const state = await getRuntimeState();
      const existing = new Set([
        ...state.processedKeys,
        ...state.pendingQueue.map((q) => q.dedupKey)
      ]);
      return {
        processed: message.dedupKeys.filter((key) => existing.has(key))
      };
    }

    case 'ARM_DOWNLOAD_CAPTURE': {
      if (!sender.tab?.id) return { ok: false };
      await setCapturedDownload(null);
      await setPendingCapture({
        ...message.capture,
        tabId: sender.tab.id,
        armedAt: Date.now()
      });
      return { ok: true };
    }

    case 'CANCEL_DOWNLOAD_CAPTURE': {
      await setPendingCapture(null);
      await setCapturedDownload(null);
      return { ok: true };
    }

    case 'WAIT_CAPTURED_DOWNLOAD': {
      return await waitForCapturedDownload(message.timeoutMs);
    }

    case 'SUBMIT_RESUME': {
      const req: ResumeProcessRequest = {
        ...message.candidate,
        source: 'linkedin-extension',
        ...(message.skipNotify ? { skipNotify: true } : {}),
        ...(message.async ? { async: true } : {})
      };
      return await submitResumeToBackend(req);
    }

    case 'RECORD_SUBMITTED_PROPOSAL': {
      const settings = await getSettings();
      const result = await recordSubmittedProposal(settings.serverUrl, message.proposal);
      if (result.success) {
        await updateRuntimeState((curr) => ({
          ...curr,
          proposalsSubmittedToday: result.submittedTodayCount,
          proposalsTotalCount: result.totalSubmittedCount ?? curr.proposalsTotalCount
        }));
      }
      return result;
    }

    case 'REPORT_AUTH_WALL': {
      await pauseForAuthWall(message.reason);
      return { ok: true };
    }

    case 'BACKFILL_HEARTBEAT': {
      const settings = await getSettings();
      await setScanLocked(true, BACKFILL_LOCK_TTL_MS);
      const statusParts = [
        `Backfill ${message.scannedThreads} checked`,
        `${message.capturedCount} captured`,
        `${message.skippedCount} skipped`
      ];
      if (message.failedCount > 0) statusParts.push(`${message.failedCount} failed`);
      if (message.currentCandidate) statusParts.push(message.currentCandidate);

      await updateRuntimeState((curr) => ({
        ...curr,
        lastScanAt: new Date().toISOString(),
        lastResult: statusParts.join(' • ')
      }));

      void acknowledgeBackfillJob(settings.serverUrl, {
        id: message.jobId,
        status: 'running',
        scannedThreads: message.scannedThreads,
        capturedCount: message.capturedCount,
        skippedCount: message.skippedCount,
        failedCount: message.failedCount
      });
      return { ok: true };
    }

    case 'NOTIFICATION_JOB_PROGRESS': {
      const settings = await getSettings();
      await setScanLocked(true, LONG_TASK_LOCK_TTL_MS);
      const acked = await acknowledgeNotification(settings.serverUrl, message.result);
      return { ok: acked };
    }

    case 'SCAN_NOW': {
      const summary = await runScan('manual');
      return { ok: true, summary };
    }

    case 'RUN_PROPOSALS_NOW': {
      const summary = await runProposalsManually();
      return { ok: true, summary };
    }

    case 'RETRY_QUEUE': {
      const flushed = await flushPendingQueue();
      return { ok: true, ...flushed };
    }

    case 'RESUME_WATCHER': {
      await updateRuntimeState((state) => ({
        ...state,
        pausedReason: null,
        lastResult: 'Resumed'
      }));
      await refreshBadge();
      await scheduleNextPollAlarm();
      return { ok: true };
    }

    case 'UPDATE_SETTINGS': {
      const next = await updateSettings(message.settings);
      await scheduleNextPollAlarm(next);
      await refreshBadge();
      return { ok: true, settings: next };
    }

    case 'GET_POPUP_STATE': {
      await ensurePollAlarmExists();
      const settings = await getSettings();
      const lifecycle = await syncBackendLifecycle(settings.serverUrl);
      const [state, proposalState, resumeStats] = await Promise.all([
        getRuntimeState(),
        fetchProposalState(settings.serverUrl),
        fetchResumeStats(settings.serverUrl)
      ]);
      const syncedState = {
        ...state,
        ...(proposalState
          ? {
              proposalsSubmittedToday: proposalState.submittedTodayCount,
              proposalsTotalCount: proposalState.totalSubmittedCount,
              proposalDailyLimit: proposalState.config.dailyLimit,
              proposalDryRun: proposalState.config.dryRun
            }
          : {}),
        ...(resumeStats
          ? {
              resumesTodayCount: resumeStats.processedTodayCount,
              processedCount: resumeStats.totalProcessedCount
            }
          : {})
      };
      const response: PopupStateResponse = {
        settings,
        state: syncedState,
        backendHealthy: lifecycle.healthy
      };
      return response;
    }

    default:
      return { ok: false, error: 'Unsupported message type' };
  }
}
