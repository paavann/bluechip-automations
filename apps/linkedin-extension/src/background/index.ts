import { LINKEDIN_URLS } from '@bluechip-automations/shared';
import { getRuntimeState, getSettings, updateRuntimeState } from '../shared/storage.js';
import type { ExtensionMessage } from '../shared/types.js';
import { handleRuntimeMessage } from './controllers/message.controller.js';
import {
  BACKEND_TASK_ALARM_NAME,
  DEBOUNCE_ALARM_NAME,
  POLL_ALARM_NAME,
  PROPOSAL_ALARM_NAME,
  ensurePollAlarmExists,
  scheduleNextPollAlarm
} from './services/alarm.service.js';
import {
  handleDownloadChanged,
  handleDownloadCreated
} from './services/download.service.js';
import {
  runProposalsOnSchedule,
  runQueuedBackendTasks,
  runScan
} from './services/scan.service.js';
import {
  ensureMessagingTabReady,
  keepTabAwake,
  refreshBadge
} from './services/tab.service.js';

// Register all MV3 event listeners synchronously at the top level.

chrome.runtime.onInstalled.addListener(async () => {
  const settings = await getSettings();
  await getRuntimeState();
  await scheduleNextPollAlarm(settings);
  if (settings.enabled) {
    await ensureMessagingTabReady(true);
    await runScan('alarm');
  }
  await refreshBadge();
});

chrome.runtime.onStartup.addListener(async () => {
  const settings = await getSettings();
  await scheduleNextPollAlarm(settings);
  if (settings.enabled) {
    await ensureMessagingTabReady(true);
    await runScan('alarm');
  }
  await refreshBadge();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  await ensurePollAlarmExists();
  if (alarm.name === POLL_ALARM_NAME) {
    await runScan('alarm');
  } else if (alarm.name === DEBOUNCE_ALARM_NAME) {
    await runScan('activity');
  } else if (alarm.name === BACKEND_TASK_ALARM_NAME) {
    await runQueuedBackendTasks();
  } else if (alarm.name === PROPOSAL_ALARM_NAME) {
    await runProposalsOnSchedule();
  }
});

chrome.tabs.onUpdated.addListener(async (_tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url) return;
  if (!tab.url.startsWith('https://www.linkedin.com/')) return;

  const state = await getRuntimeState();
  if (state.pausedReason && tab.url.startsWith(LINKEDIN_URLS.MESSAGING)) {
    await updateRuntimeState((curr) => ({
      ...curr,
      pausedReason: null,
      lastResult: 'Session restored'
    }));
    await refreshBadge();
  }

  if (tab.url.startsWith(LINKEDIN_URLS.MESSAGING)) {
    await keepTabAwake(tab);
  }
});

chrome.downloads.onCreated.addListener((item) => {
  void handleDownloadCreated(item);
});

chrome.downloads.onChanged.addListener((delta) => {
  void handleDownloadChanged(delta);
});

chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
  (async () => {
    const result = await handleRuntimeMessage(message, sender);
    sendResponse(result);
  })().catch((err) => {
    sendResponse({
      ok: false,
      error: err instanceof Error ? err.message : 'Service worker error'
    });
  });

  return true;
});
