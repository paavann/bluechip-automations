import {
  API_ROUTES,
  type HealthResponse,
  type LinkedInNotificationJob,
  type NotificationAckRequest,
  type PendingNotificationsResponse,
  type ResumeProcessRequest,
  type ResumeProcessResponse
} from '@bluechip-automations/shared';
import { getRuntimeState, getSettings, updateRuntimeState } from '../../shared/storage.js';
import { refreshBadge } from './tab.service.js';

export async function checkBackendHealth(serverUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${serverUrl}${API_ROUTES.HEALTH}`);
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as HealthResponse | null;
    return data?.status === 'OK';
  } catch {
    return false;
  }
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
      await updateRuntimeState((state) => ({
        ...state,
        processedKeys: Array.from(new Set([...state.processedKeys, payload.dedupKey])),
        processedCount:
          response.status === 'processed' ? state.processedCount + 1 : state.processedCount,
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
    pendingQueue: remaining,
    processedKeys: Array.from(new Set([...state.processedKeys, ...newlyProcessedKeys])),
    processedCount: state.processedCount + sent,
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
