import {
  DEFAULT_POLL_INTERVAL_MINUTES,
  DEFAULT_SERVER_URL,
  MAX_POLL_INTERVAL_MINUTES,
  MIN_POLL_INTERVAL_MINUTES,
  PROPOSAL_DEFAULTS,
  formatIsoDateOnly
} from '@bluechip-automations/shared';
import type {
  CapturedDownloadResult,
  ExtensionRuntimeState,
  ExtensionSettings,
  PendingDownloadCapture
} from './types.js';

const MAX_STORED_DEDUP_KEYS = 500;
const MAX_PENDING_QUEUE_ITEMS = 25;
const SCAN_LOCK_TTL_MS = 5 * 60_000;
export const LONG_TASK_LOCK_TTL_MS = 20 * 60_000;
export const BACKFILL_LOCK_TTL_MS = LONG_TASK_LOCK_TTL_MS;

export const DEFAULT_SETTINGS: ExtensionSettings = {
  enabled: true,
  unreadOnly: true,
  autoNotifyOnEmailSent: true,
  autoSubmitProposals: true,
  autoFollowupProposals: true,
  pollIntervalMinutes: DEFAULT_POLL_INTERVAL_MINUTES,
  serverUrl: DEFAULT_SERVER_URL
};

export const DEFAULT_RUNTIME_STATE: ExtensionRuntimeState = {
  pausedReason: null,
  lastScanAt: null,
  lastProposalScanAt: null,
  lastResult: 'Idle',
  processedCount: 0,
  resumesTodayCount: 0,
  resumesTodayDate: null,
  proposalsSubmittedToday: 0,
  proposalsTotalCount: 0,
  proposalDailyLimit: PROPOSAL_DEFAULTS.DAILY_LIMIT,
  proposalDryRun: PROPOSAL_DEFAULTS.DRY_RUN,
  processedKeys: [],
  pendingQueue: [],
  lastAppliedResumeResetAt: null
};

export async function getSettings(): Promise<ExtensionSettings> {
  const stored = await chrome.storage.local.get({ settings: DEFAULT_SETTINGS });
  const raw = (stored.settings ?? {}) as Partial<ExtensionSettings>;

  return {
    enabled: raw.enabled ?? DEFAULT_SETTINGS.enabled,
    unreadOnly: raw.unreadOnly ?? DEFAULT_SETTINGS.unreadOnly,
    autoNotifyOnEmailSent:
      raw.autoNotifyOnEmailSent ?? DEFAULT_SETTINGS.autoNotifyOnEmailSent,
    autoSubmitProposals:
      raw.autoSubmitProposals ?? DEFAULT_SETTINGS.autoSubmitProposals,
    autoFollowupProposals:
      raw.autoFollowupProposals ?? DEFAULT_SETTINGS.autoFollowupProposals,
    pollIntervalMinutes: clampPollInterval(
      raw.pollIntervalMinutes ?? DEFAULT_SETTINGS.pollIntervalMinutes
    ),
    serverUrl: normalizeServerUrl(raw.serverUrl ?? DEFAULT_SETTINGS.serverUrl)
  };
}

export async function updateSettings(
  patch: Partial<ExtensionSettings>
): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next: ExtensionSettings = {
    enabled: patch.enabled ?? current.enabled,
    unreadOnly: patch.unreadOnly ?? current.unreadOnly,
    autoNotifyOnEmailSent:
      patch.autoNotifyOnEmailSent ?? current.autoNotifyOnEmailSent,
    autoSubmitProposals:
      patch.autoSubmitProposals ?? current.autoSubmitProposals,
    autoFollowupProposals:
      patch.autoFollowupProposals ?? current.autoFollowupProposals,
    pollIntervalMinutes: clampPollInterval(
      patch.pollIntervalMinutes ?? current.pollIntervalMinutes
    ),
    serverUrl: normalizeServerUrl(patch.serverUrl ?? current.serverUrl)
  };

  await chrome.storage.local.set({ settings: next });
  return next;
}

export async function getRuntimeState(): Promise<ExtensionRuntimeState> {
  const stored = await chrome.storage.local.get({ runtimeState: DEFAULT_RUNTIME_STATE });
  const raw = (stored.runtimeState ?? {}) as Partial<ExtensionRuntimeState>;
  const todayKey = formatIsoDateOnly(new Date());
  const isSameDay = raw.resumesTodayDate === todayKey;

  return {
    pausedReason: raw.pausedReason ?? null,
    lastScanAt: raw.lastScanAt ?? null,
    lastProposalScanAt: raw.lastProposalScanAt ?? null,
    lastResult: raw.lastResult ?? 'Idle',
    processedCount: raw.processedCount ?? 0,
    resumesTodayCount: isSameDay ? (raw.resumesTodayCount ?? 0) : 0,
    resumesTodayDate: todayKey,
    proposalsSubmittedToday: raw.proposalsSubmittedToday ?? 0,
    proposalsTotalCount: raw.proposalsTotalCount ?? 0,
    proposalDailyLimit: raw.proposalDailyLimit ?? PROPOSAL_DEFAULTS.DAILY_LIMIT,
    proposalDryRun: raw.proposalDryRun ?? PROPOSAL_DEFAULTS.DRY_RUN,
    processedKeys: Array.isArray(raw.processedKeys) ? raw.processedKeys : [],
    pendingQueue: Array.isArray(raw.pendingQueue) ? raw.pendingQueue : [],
    lastAppliedResumeResetAt:
      typeof raw.lastAppliedResumeResetAt === 'string' ? raw.lastAppliedResumeResetAt : null
  };
}

export function clearResumeCacheForReset(
  state: ExtensionRuntimeState,
  resetAt: string,
  now = new Date()
): ExtensionRuntimeState {
  return {
    ...state,
    pausedReason: null,
    lastScanAt: null,
    lastResult: 'Reset for clean test',
    processedCount: 0,
    resumesTodayCount: 0,
    resumesTodayDate: formatIsoDateOnly(now),
    processedKeys: [],
    pendingQueue: [],
    lastAppliedResumeResetAt: resetAt
  };
}

export function applyProcessedResumeCount(
  state: ExtensionRuntimeState,
  incrementBy: number,
  now = new Date()
): Pick<ExtensionRuntimeState, 'processedCount' | 'resumesTodayCount' | 'resumesTodayDate'> {
  const todayKey = formatIsoDateOnly(now);
  const currentToday = state.resumesTodayDate === todayKey ? state.resumesTodayCount : 0;
  return {
    processedCount: state.processedCount + incrementBy,
    resumesTodayCount: currentToday + incrementBy,
    resumesTodayDate: todayKey
  };
}

export async function updateRuntimeState(
  updater: (current: ExtensionRuntimeState) => ExtensionRuntimeState
): Promise<ExtensionRuntimeState> {
  const current = await getRuntimeState();
  const next = updater(current);
  next.processedKeys = next.processedKeys.slice(-MAX_STORED_DEDUP_KEYS);
  next.pendingQueue = next.pendingQueue.slice(-MAX_PENDING_QUEUE_ITEMS);
  await chrome.storage.local.set({ runtimeState: next });
  return next;
}

export async function getPendingCapture(): Promise<PendingDownloadCapture | null> {
  const stored = await chrome.storage.session.get({ pendingCapture: null });
  return (stored.pendingCapture as PendingDownloadCapture | null) ?? null;
}

export async function setPendingCapture(
  capture: PendingDownloadCapture | null
): Promise<void> {
  await chrome.storage.session.set({ pendingCapture: capture });
}

export async function getCapturedDownload(): Promise<CapturedDownloadResult | null> {
  const stored = await chrome.storage.session.get({ capturedDownload: null });
  return (stored.capturedDownload as CapturedDownloadResult | null) ?? null;
}

export async function setCapturedDownload(
  result: CapturedDownloadResult | null
): Promise<void> {
  await chrome.storage.session.set({ capturedDownload: result });
}

export async function isScanLocked(): Promise<boolean> {
  const stored = await chrome.storage.session.get({ scanLock: null });
  const lock = stored.scanLock as { lockedAt: number; ttlMs?: number } | null;
  if (!lock) return false;
  const ttlMs = typeof lock.ttlMs === 'number' && lock.ttlMs > 0 ? lock.ttlMs : SCAN_LOCK_TTL_MS;
  return Date.now() - lock.lockedAt < ttlMs;
}

export async function setScanLocked(locked: boolean, ttlMs = SCAN_LOCK_TTL_MS): Promise<void> {
  await chrome.storage.session.set({
    scanLock: locked ? { lockedAt: Date.now(), ttlMs } : null
  });
}

export interface ReloadAttemptRecord {
  version: string;
  attemptedAt: number;
}

export async function getLastReloadAttempt(): Promise<ReloadAttemptRecord | null> {
  const stored = await chrome.storage.local.get({ lastReloadAttempt: null });
  return (stored.lastReloadAttempt as ReloadAttemptRecord | null) ?? null;
}

export async function setLastReloadAttempt(
  record: ReloadAttemptRecord | null
): Promise<void> {
  await chrome.storage.local.set({ lastReloadAttempt: record });
}

function clampPollInterval(minutes: number): number {
  const numeric = Number(minutes);
  if (!Number.isFinite(numeric)) return DEFAULT_POLL_INTERVAL_MINUTES;
  return Math.min(
    MAX_POLL_INTERVAL_MINUTES,
    Math.max(MIN_POLL_INTERVAL_MINUTES, Math.round(numeric))
  );
}

function normalizeServerUrl(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, '');
  return trimmed || DEFAULT_SERVER_URL;
}
