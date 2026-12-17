import {
  API_ROUTES,
  LINKEDIN_URLS,
  type HealthResponse,
  type ResumeProcessRequest,
  type ResumeProcessResponse
} from '@bluechip-automations/shared';
import { arrayBufferToBase64 } from './encoding.js';
import {
  getCapturedDownload,
  getPendingCapture,
  getRuntimeState,
  getSettings,
  isScanLocked,
  setCapturedDownload,
  setPendingCapture,
  setScanLocked,
  updateRuntimeState,
  updateSettings
} from './storage.js';
import type {
  CapturedDownloadResult,
  ExtensionMessage,
  ExtensionSettings,
  ScanSummary
} from './types.js';

const POLL_ALARM_NAME = 'linkedin-resume-poll';
const DEBOUNCE_ALARM_NAME = 'linkedin-activity-debounce';
const CAPTURE_TTL_MS = 20_000;

async function scheduleNextPollAlarm(settings?: ExtensionSettings): Promise<void> {
  const activeSettings = settings ?? (await getSettings());
  await chrome.alarms.clear(POLL_ALARM_NAME);

  if (!activeSettings.enabled) return;

  // Add 0-90 seconds of random jitter so polling never fires at an exact robotic cadence.
  const jitterMinutes = Math.random() * 1.5;
  const delayInMinutes = activeSettings.pollIntervalMinutes + jitterMinutes;
  await chrome.alarms.create(POLL_ALARM_NAME, { delayInMinutes });
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function findLinkedInMessagingTab(): Promise<chrome.tabs.Tab | null> {
  const messagingTabs = await chrome.tabs.query({ url: LINKEDIN_URLS.MESSAGING_MATCH });
  const pinnedMessaging = messagingTabs.find((t) => t.pinned) ?? messagingTabs[0];
  if (pinnedMessaging) return pinnedMessaging;

  const anyLinkedInTabs = await chrome.tabs.query({ url: 'https://www.linkedin.com/*' });
  return anyLinkedInTabs.find((t) => t.pinned) ?? anyLinkedInTabs[0] ?? null;
}

async function waitForTabComplete(tabId: number, timeoutMs = 30_000): Promise<chrome.tabs.Tab | null> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return null;
    if (tab.status === 'complete') return tab;
    await sleep(500);
  }
  return await chrome.tabs.get(tabId).catch(() => null);
}

/**
 * Ensures the pinned LinkedIn Messaging tab is alive, loaded (even if Chrome lazily discarded it
 * on startup), and exempt from Memory Saver auto-discarding.
 */
async function ensureMessagingTabReady(createIfMissing: boolean): Promise<chrome.tabs.Tab | null> {
  let tab = await findLinkedInMessagingTab();

  if (!tab) {
    if (!createIfMissing) return null;
    tab = await chrome.tabs.create({
      url: LINKEDIN_URLS.MESSAGING,
      pinned: true,
      active: false
    });
    if (!tab.id) return null;
    tab = await waitForTabComplete(tab.id);
  }

  if (!tab?.id) return null;

  if (tab.url && LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(tab.url)) {
    await pauseForAuthWall('LinkedIn requires login or security checkpoint verification.');
    return null;
  }

  // Wake lazily-restored or discarded pinned tabs silently in the background.
  if (tab.discarded || tab.status === 'unloaded') {
    await chrome.tabs.reload(tab.id);
    tab = await waitForTabComplete(tab.id);
    if (!tab?.id) return null;
  }

  if (tab.url && !tab.url.startsWith(LINKEDIN_URLS.MESSAGING)) {
    await chrome.tabs.update(tab.id, { url: LINKEDIN_URLS.MESSAGING });
    tab = await waitForTabComplete(tab.id);
    if (!tab?.id) return null;
  }

  if (tab.url && LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(tab.url)) {
    await pauseForAuthWall('LinkedIn requires login or security checkpoint verification.');
    return null;
  }

  // Prevent Chrome Memory Saver from suspending the pinned LinkedIn tab later.
  if (tab.autoDiscardable !== false) {
    await chrome.tabs.update(tab.id, { autoDiscardable: false }).catch(() => undefined);
  }

  return tab;
}

async function pauseForAuthWall(reason: string): Promise<void> {
  await updateRuntimeState((state) => ({
    ...state,
    pausedReason: reason,
    lastResult: 'Paused (Auth required)'
  }));
  await chrome.action.setBadgeText({ text: '!' });
  await chrome.action.setBadgeBackgroundColor({ color: '#DC2626' });
}

async function refreshBadge(): Promise<void> {
  const [settings, state] = await Promise.all([getSettings(), getRuntimeState()]);

  if (state.pausedReason) {
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setBadgeBackgroundColor({ color: '#DC2626' });
    return;
  }

  if (!settings.enabled) {
    await chrome.action.setBadgeText({ text: 'OFF' });
    await chrome.action.setBadgeBackgroundColor({ color: '#6B7280' });
    return;
  }

  if (state.pendingQueue.length > 0) {
    await chrome.action.setBadgeText({ text: String(state.pendingQueue.length) });
    await chrome.action.setBadgeBackgroundColor({ color: '#D97706' });
    return;
  }

  await chrome.action.setBadgeText({ text: '' });
}

async function postResumeToServer(
  payload: ResumeProcessRequest,
  serverUrl: string
): Promise<{ reachable: boolean; response?: ResumeProcessResponse; error?: string }> {
  try {
    const res = await fetch(`${serverUrl}${API_ROUTES.PROCESS_RESUME}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = (await res.json().catch(() => null)) as ResumeProcessResponse | null;
    if (!res.ok) {
      return {
        reachable: true,
        error: data?.error || data?.message || `Server returned HTTP ${res.status}`
      };
    }

    return {
      reachable: true,
      response: data ?? {
        success: true,
        status: 'processed',
        message: 'Accepted by server'
      }
    };
  } catch (err) {
    return {
      reachable: false,
      error: err instanceof Error ? err.message : 'Backend unreachable'
    };
  }
}

async function checkBackendHealth(serverUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${serverUrl}${API_ROUTES.HEALTH}`);
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as HealthResponse | null;
    return data?.status === 'OK';
  } catch {
    return false;
  }
}

async function flushPendingQueue(): Promise<{ sent: number; remaining: number }> {
  const [settings, initialState] = await Promise.all([getSettings(), getRuntimeState()]);
  if (initialState.pendingQueue.length === 0) {
    return { sent: 0, remaining: 0 };
  }

  const remaining: ResumeProcessRequest[] = [];
  const newlyProcessedKeys: string[] = [];
  let sent = 0;

  for (const item of initialState.pendingQueue) {
    const result = await postResumeToServer(item, settings.serverUrl);
    if (result.reachable && result.response?.success) {
      sent++;
      newlyProcessedKeys.push(item.dedupKey);
    } else if (!result.reachable) {
      remaining.push(item);
    } else {
      // Server reached but rejected payload; keep item out of infinite retry or record error.
      remaining.push(item);
    }
  }

  await updateRuntimeState((state) => ({
    ...state,
    pendingQueue: remaining,
    processedKeys: Array.from(new Set([...state.processedKeys, ...newlyProcessedKeys])),
    processedCount: state.processedCount + sent,
    lastResult:
      sent > 0
        ? `Flushed ${sent} queued resume(s)`
        : state.lastResult
  }));

  await refreshBadge();
  return { sent, remaining: remaining.length };
}

async function runScan(trigger: 'alarm' | 'manual' | 'activity'): Promise<ScanSummary | null> {
  const settings = await getSettings();
  const state = await getRuntimeState();

  if (trigger !== 'manual' && !settings.enabled) return null;
  if (state.pausedReason) return null;

  if (await isScanLocked()) {
    return null;
  }

  await setScanLocked(true);
  try {
    // Always attempt to flush queued items first in case backend came back online.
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

async function handleSubmittedResume(payload: ResumeProcessRequest): Promise<ResumeProcessResponse> {
  const settings = await getSettings();
  const result = await postResumeToServer(payload, settings.serverUrl);

  if (result.reachable && result.response) {
    if (result.response.success || result.response.status === 'duplicate' || result.response.status === 'unreadable') {
      await updateRuntimeState((state) => ({
        ...state,
        processedKeys: Array.from(new Set([...state.processedKeys, payload.dedupKey])),
        processedCount:
          result.response?.status === 'processed'
            ? state.processedCount + 1
            : state.processedCount,
        lastResult: `${payload.candidateName}: ${result.response?.status}`
      }));
    }
    await refreshBadge();
    return result.response;
  }

  // Backend is offline — queue locally in chrome.storage.local so nothing is lost.
  await updateRuntimeState((state) => {
    const alreadyQueued = state.pendingQueue.some((q) => q.dedupKey === payload.dedupKey);
    const nextQueue = alreadyQueued ? state.pendingQueue : [...state.pendingQueue, payload];
    return {
      ...state,
      pendingQueue: nextQueue,
      lastResult: `Queued ${payload.candidateName} (backend offline)`
    };
  });

  await refreshBadge();
  return {
    success: false,
    status: 'error',
    message: 'Backend offline — queued for retry',
    error: result.error
  };
}

async function handleDownloadCreated(item: chrome.downloads.DownloadItem): Promise<void> {
  const pending = await getPendingCapture();
  if (!pending) return;

  if (Date.now() - pending.armedAt > CAPTURE_TTL_MS) {
    await setPendingCapture(null);
    return;
  }

  const downloadUrl = item.finalUrl || item.url;
  if (!downloadUrl) return;

  const isLinkedInDownload =
    downloadUrl.includes('linkedin.com') ||
    downloadUrl.includes('licdn.com') ||
    downloadUrl.startsWith('blob:https://www.linkedin.com');

  if (!isLinkedInDownload) return;

  // Cancel & erase Chrome's native download so ~/Downloads stays clean.
  await chrome.downloads.cancel(item.id).catch(() => undefined);
  await chrome.downloads.erase({ id: item.id }).catch(() => undefined);
  await setPendingCapture(null);

  try {
    if (downloadUrl.startsWith('blob:')) {
      const response = (await chrome.tabs
        .sendMessage(pending.tabId, {
          type: 'FETCH_BLOB_URL',
          url: downloadUrl
        } satisfies ExtensionMessage)
        .catch(() => null)) as CapturedDownloadResult | null;

      await setCapturedDownload(
        response ?? { success: false, error: 'Failed to read blob URL from tab' }
      );
      return;
    }

    const res = await fetch(downloadUrl, { credentials: 'include' });
    if (!res.ok) {
      await setCapturedDownload({
        success: false,
        error: `Download fetch failed with HTTP ${res.status}`
      });
      return;
    }

    const buffer = await res.arrayBuffer();
    const mimeType = res.headers.get('content-type') || 'application/octet-stream';
    await setCapturedDownload({
      success: true,
      fileBase64: arrayBufferToBase64(buffer),
      mimeType,
      sizeBytes: buffer.byteLength
    });
  } catch (err) {
    await setCapturedDownload({
      success: false,
      error: err instanceof Error ? err.message : 'Download capture failed'
    });
  }
}

async function waitForCapturedDownload(timeoutMs = 15_000): Promise<CapturedDownloadResult> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const result = await getCapturedDownload();
    if (result) {
      await setCapturedDownload(null);
      return result;
    }
    await sleep(250);
  }
  await setPendingCapture(null);
  return { success: false, error: 'Timed out waiting for LinkedIn attachment download' };
}

// ─── Top-level synchronous MV3 event listener registration ───────────────────

chrome.runtime.onInstalled.addListener(async () => {
  await getSettings();
  await getRuntimeState();
  await scheduleNextPollAlarm();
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
  if (alarm.name === POLL_ALARM_NAME) {
    await runScan('alarm');
  } else if (alarm.name === DEBOUNCE_ALARM_NAME) {
    await runScan('activity');
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url) return;
  if (!tab.url.startsWith('https://www.linkedin.com/')) return;

  const state = await getRuntimeState();
  if (state.pausedReason && tab.url.startsWith(LINKEDIN_URLS.MESSAGING)) {
    // User logged back in and returned to Messaging.
    await updateRuntimeState((curr) => ({
      ...curr,
      pausedReason: null,
      lastResult: 'Session restored'
    }));
    await refreshBadge();
  }

  if (tab.url.startsWith(LINKEDIN_URLS.MESSAGING) && tab.autoDiscardable !== false) {
    await chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => undefined);
  }
});

chrome.downloads.onCreated.addListener((item) => {
  void handleDownloadCreated(item);
});

chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
  (async () => {
    switch (message.type) {
      case 'CONTENT_READY': {
        const settings = await getSettings();
        if (sender.tab?.id && sender.tab.autoDiscardable !== false) {
          await chrome.tabs.update(sender.tab.id, { autoDiscardable: false }).catch(() => undefined);
        }
        sendResponse({ ok: true, enabled: settings.enabled });
        return;
      }

      case 'CONVERSATION_LIST_ACTIVITY': {
        const settings = await getSettings();
        if (!settings.enabled) {
          sendResponse({ ok: true, scheduled: false });
          return;
        }
        // Debounce rapid DOM mutations by ~12 seconds before inspecting unread threads.
        await chrome.alarms.create(DEBOUNCE_ALARM_NAME, { delayInMinutes: 0.2 });
        sendResponse({ ok: true, scheduled: true });
        return;
      }

      case 'CHECK_ALREADY_PROCESSED': {
        const state = await getRuntimeState();
        const existing = new Set([
          ...state.processedKeys,
          ...state.pendingQueue.map((q) => q.dedupKey)
        ]);
        sendResponse({
          processed: message.dedupKeys.filter((k) => existing.has(k))
        });
        return;
      }

      case 'ARM_DOWNLOAD_CAPTURE': {
        if (!sender.tab?.id) {
          sendResponse({ ok: false });
          return;
        }
        await setCapturedDownload(null);
        await setPendingCapture({
          ...message.capture,
          tabId: sender.tab.id,
          armedAt: Date.now()
        });
        sendResponse({ ok: true });
        return;
      }

      case 'CANCEL_DOWNLOAD_CAPTURE': {
        await setPendingCapture(null);
        await setCapturedDownload(null);
        sendResponse({ ok: true });
        return;
      }

      case 'WAIT_CAPTURED_DOWNLOAD': {
        const captureResult = await waitForCapturedDownload(message.timeoutMs);
        sendResponse(captureResult);
        return;
      }

      case 'SUBMIT_RESUME': {
        const req: ResumeProcessRequest = {
          ...message.candidate,
          source: 'linkedin-extension'
        };
        const response = await handleSubmittedResume(req);
        sendResponse(response);
        return;
      }

      case 'REPORT_AUTH_WALL': {
        await pauseForAuthWall(message.reason);
        sendResponse({ ok: true });
        return;
      }

      case 'SCAN_NOW': {
        const summary = await runScan('manual');
        sendResponse({ ok: true, summary });
        return;
      }

      case 'RETRY_QUEUE': {
        const flushed = await flushPendingQueue();
        sendResponse({ ok: true, ...flushed });
        return;
      }

      case 'RESUME_WATCHER': {
        await updateRuntimeState((state) => ({
          ...state,
          pausedReason: null,
          lastResult: 'Resumed'
        }));
        await refreshBadge();
        await scheduleNextPollAlarm();
        sendResponse({ ok: true });
        return;
      }

      case 'UPDATE_SETTINGS': {
        const next = await updateSettings(message.settings);
        await scheduleNextPollAlarm(next);
        await refreshBadge();
        sendResponse({ ok: true, settings: next });
        return;
      }

      case 'GET_POPUP_STATE': {
        const [settings, state] = await Promise.all([getSettings(), getRuntimeState()]);
        const backendHealthy = await checkBackendHealth(settings.serverUrl);
        sendResponse({ settings, state, backendHealthy });
        return;
      }

      default:
        sendResponse({ ok: false, error: 'Unsupported message type' });
    }
  })().catch((err) => {
    sendResponse({
      ok: false,
      error: err instanceof Error ? err.message : 'Service worker error'
    });
  });

  return true;
});
