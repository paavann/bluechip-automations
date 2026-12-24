import {
  API_ROUTES,
  PROPOSAL_DEFAULTS,
  type BackfillAckRequest,
  type BackfillDateRangeJob,
  type FollowupAckRequest,
  type HealthResponse,
  type LinkedInNotificationJob,
  type NotificationAckRequest,
  type PendingBackfillResponse,
  type PendingFollowupJob,
  type PendingFollowupsResponse,
  type PendingNotificationsResponse,
  type ProposalStateResponse,
  type ProposalSubmittedRequest,
  type ProposalSubmittedResponse,
  type ResumeProcessRequest,
  type ResumeProcessResponse,
  type ResumeStatsResponse
} from '@bluechip-automations/shared';
import {
  applyProcessedResumeCount,
  clearResumeCacheForReset,
  getLastReloadAttempt,
  getRuntimeState,
  getSettings,
  setCapturedDownload,
  setLastReloadAttempt,
  setPendingCapture,
  setScanLocked,
  updateRuntimeState
} from '../../shared/storage.js';
import { refreshBadge } from './tab.service.js';

const RELOAD_COOLDOWN_MS = 5 * 60_000;

export async function fetchBackendHealth(serverUrl: string): Promise<HealthResponse | null> {
  try {
    const res = await fetch(`${serverUrl}${API_ROUTES.HEALTH}`);
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as HealthResponse | null;
    return data?.status === 'OK' ? data : null;
  } catch {
    return null;
  }
}

export async function checkBackendHealth(serverUrl: string): Promise<boolean> {
  const health = await fetchBackendHealth(serverUrl);
  return Boolean(health);
}

export async function fetchResumeStats(serverUrl: string): Promise<ResumeStatsResponse | null> {
  try {
    const res = await fetch(`${serverUrl}${API_ROUTES.RESUMES_STATS}`);
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as ResumeStatsResponse | null;
    if (
      typeof data?.processedTodayCount !== 'number' ||
      typeof data?.totalProcessedCount !== 'number'
    ) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export async function reloadIfBackendUpdatedExtension(serverUrl: string): Promise<boolean> {
  const lifecycle = await syncBackendLifecycle(serverUrl);
  return lifecycle.reloaded;
}

/**
 * Checks backend health once per cycle to handle both extension auto-reloads and `pnpm reset:test` cache invalidation.
 */
export async function syncBackendLifecycle(
  serverUrl: string
): Promise<{ healthy: boolean; reloaded: boolean; resetApplied: boolean }> {
  const health = await fetchBackendHealth(serverUrl);
  if (!health) {
    return { healthy: false, reloaded: false, resetApplied: false };
  }

  let resetApplied = false;
  const serverResetAt = health.resumeResetAt ?? null;
  if (serverResetAt) {
    const state = await getRuntimeState();
    if (state.lastAppliedResumeResetAt !== serverResetAt) {
      await updateRuntimeState((curr) => clearResumeCacheForReset(curr, serverResetAt));
      await setPendingCapture(null);
      await setCapturedDownload(null);
      await refreshBadge();
      resetApplied = true;
    }
  }

  const serverVersion = health.extensionVersion;
  if (!serverVersion) {
    return { healthy: true, reloaded: false, resetApplied };
  }

  const localVersion = chrome.runtime.getManifest().version;
  if (serverVersion === localVersion) {
    return { healthy: true, reloaded: false, resetApplied };
  }

  const lastAttempt = await getLastReloadAttempt();
  if (
    lastAttempt &&
    lastAttempt.version === serverVersion &&
    Date.now() - lastAttempt.attemptedAt < RELOAD_COOLDOWN_MS
  ) {
    return { healthy: true, reloaded: false, resetApplied };
  }

  await setLastReloadAttempt({ version: serverVersion, attemptedAt: Date.now() });
  await setScanLocked(false);
  chrome.runtime.reload();
  return { healthy: true, reloaded: true, resetApplied };
}

export async function submitResumeToBackend(
  payload: ResumeProcessRequest
): Promise<ResumeProcessResponse> {
  const settings = await getSettings();
  const result = await postResume(payload, settings.serverUrl);

  if (result.reachable && result.response) {
    const { response } = result;
    if (
      response.success ||
      response.status === 'duplicate' ||
      response.status === 'unreadable'
    ) {
      const processedIncrement = response.status === 'processed' ? 1 : 0;
      await updateRuntimeState((state) => ({
        ...state,
        ...applyProcessedResumeCount(state, processedIncrement),
        processedKeys: Array.from(new Set([...state.processedKeys, payload.dedupKey])),
        lastResult: `${payload.candidateName}: ${response.status}`
      }));
    }
    await refreshBadge();
    return response;
  }

  // Backend offline: queue locally in chrome.storage.local for later retry.
  await updateRuntimeState((state) => {
    const alreadyQueued = state.pendingQueue.some((q) => q.dedupKey === payload.dedupKey);
    return {
      ...state,
      pendingQueue: alreadyQueued ? state.pendingQueue : [...state.pendingQueue, payload],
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

export async function flushPendingQueue(): Promise<{ sent: number; remaining: number }> {
  const [settings, initialState] = await Promise.all([getSettings(), getRuntimeState()]);
  if (initialState.pendingQueue.length === 0) {
    return { sent: 0, remaining: 0 };
  }

  const remaining: ResumeProcessRequest[] = [];
  const newlyProcessedKeys: string[] = [];
  let sent = 0;

  for (const item of initialState.pendingQueue) {
    const result = await postResume(item, settings.serverUrl);
    if (result.reachable && result.response?.success) {
      sent++;
      newlyProcessedKeys.push(item.dedupKey);
    } else {
      remaining.push(item);
    }
  }

  await updateRuntimeState((state) => ({
    ...state,
    ...applyProcessedResumeCount(state, sent),
    pendingQueue: remaining,
    processedKeys: Array.from(new Set([...state.processedKeys, ...newlyProcessedKeys])),
    lastResult: sent > 0 ? `Flushed ${sent} queued resume(s)` : state.lastResult
  }));

  await refreshBadge();
  return { sent, remaining: remaining.length };
}

export async function fetchPendingNotifications(
  serverUrl: string
): Promise<LinkedInNotificationJob[]> {
  try {
    const res = await fetch(`${serverUrl}${API_ROUTES.NOTIFICATIONS_PENDING}`);
    if (!res.ok) return [];
    const data = (await res.json().catch(() => null)) as PendingNotificationsResponse | null;
    return Array.isArray(data?.notifications) ? data.notifications : [];
  } catch {
    return [];
  }
}

export async function acknowledgeNotification(
  serverUrl: string,
  ack: NotificationAckRequest
): Promise<boolean> {
  try {
    const res = await fetch(`${serverUrl}${API_ROUTES.NOTIFICATIONS_ACK}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ack)
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchPendingBackfillJob(
  serverUrl: string
): Promise<BackfillDateRangeJob | null> {
  try {
    const res = await fetch(`${serverUrl}${API_ROUTES.DEV_BACKFILL_PENDING}`);
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as PendingBackfillResponse | null;
    return data?.job ?? null;
  } catch {
    return null;
  }
}

export async function acknowledgeBackfillJob(
  serverUrl: string,
  ack: BackfillAckRequest
): Promise<boolean> {
  try {
    const res = await fetch(`${serverUrl}${API_ROUTES.DEV_BACKFILL_ACK}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ack)
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchProposalState(serverUrl: string): Promise<ProposalStateResponse | null> {
  try {
    const res = await fetch(`${serverUrl}${API_ROUTES.PROPOSALS_STATE}`);
    if (!res.ok) return null;
    return (await res.json().catch(() => null)) as ProposalStateResponse | null;
  } catch {
    return null;
  }
}

export async function fetchSenderName(serverUrl: string): Promise<string> {
  const proposalState = await fetchProposalState(serverUrl);
  return proposalState?.config.senderName?.trim() || PROPOSAL_DEFAULTS.SENDER_NAME;
}

export async function recordSubmittedProposal(
  serverUrl: string,
  proposal: ProposalSubmittedRequest
): Promise<ProposalSubmittedResponse> {
  try {
    const res = await fetch(`${serverUrl}${API_ROUTES.PROPOSALS_SUBMITTED}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(proposal)
    });
    const data = (await res.json().catch(() => null)) as ProposalSubmittedResponse | null;
    if (!res.ok) {
      return {
        success: false,
        submittedTodayCount: data?.submittedTodayCount ?? 0,
        remainingTodayCount: data?.remainingTodayCount ?? 0,
        error: data?.error || `Server returned HTTP ${res.status}`
      };
    }
    return (
      data ?? {
        success: true,
        submittedTodayCount: 0,
        remainingTodayCount: 0
      }
    );
  } catch (err) {
    return {
      success: false,
      submittedTodayCount: 0,
      remainingTodayCount: 0,
      error: err instanceof Error ? err.message : 'Backend unreachable'
    };
  }
}

export async function fetchPendingFollowups(serverUrl: string): Promise<PendingFollowupJob[]> {
  try {
    const res = await fetch(`${serverUrl}${API_ROUTES.PROPOSALS_FOLLOWUPS_PENDING}`);
    if (!res.ok) return [];
    const data = (await res.json().catch(() => null)) as PendingFollowupsResponse | null;
    return Array.isArray(data?.followups) ? data.followups : [];
  } catch {
    return [];
  }
}

export async function acknowledgeFollowup(
  serverUrl: string,
  ack: FollowupAckRequest
): Promise<boolean> {
  try {
    const res = await fetch(`${serverUrl}${API_ROUTES.PROPOSALS_FOLLOWUPS_ACK}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ack)
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function postResume(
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
