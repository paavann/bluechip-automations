import type { PopupStateResponse } from '../shared/types.js';

export function getElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing popup element: #${id}`);
  return el as T;
}

export function renderPopup(data: PopupStateResponse): void {
  const { settings, state, backendHealthy } = data;

  const badge = getElement<HTMLSpanElement>('statusBadge');
  const alertBox = getElement<HTMLElement>('alertBox');
  const resumeBtn = getElement<HTMLButtonElement>('resumeBtn');
  const retryQueueBtn = getElement<HTMLButtonElement>('retryQueueBtn');

  if (state.pausedReason) {
    badge.textContent = 'Paused';
    badge.className = 'badge badge-err';
    alertBox.textContent = state.pausedReason;
    alertBox.classList.remove('hidden');
    resumeBtn.classList.remove('hidden');
  } else if (!settings.enabled) {
    badge.textContent = 'Disabled';
    badge.className = 'badge badge-muted';
    alertBox.classList.add('hidden');
    resumeBtn.classList.add('hidden');
  } else {
    badge.textContent = 'Watching';
    badge.className = 'badge badge-ok';
    alertBox.classList.add('hidden');
    resumeBtn.classList.add('hidden');
  }

  getElement<HTMLElement>('processedCount').textContent = String(state.processedCount);
  const dryTag = state.proposalDryRun ? ' (Dry)' : '';
  getElement<HTMLElement>('proposalsToday').textContent =
    `${state.proposalsSubmittedToday}/${state.proposalDailyLimit}${dryTag}`;
  getElement<HTMLElement>('queuedCount').textContent = String(state.pendingQueue.length);

  const backendEl = getElement<HTMLElement>('backendStatus');
  backendEl.textContent = backendHealthy ? 'Online' : 'Offline';
  backendEl.style.color = backendHealthy ? '#166534' : '#991b1b';

  getElement<HTMLElement>('lastScanAt').textContent = formatTimestamp(state.lastScanAt);
  getElement<HTMLElement>('lastResult').textContent = state.lastResult;

  getElement<HTMLInputElement>('enabledToggle').checked = settings.enabled;
  getElement<HTMLInputElement>('autoProposalsToggle').checked = settings.autoSubmitProposals;
  getElement<HTMLInputElement>('autoFollowupToggle').checked = settings.autoFollowupProposals;
  getElement<HTMLInputElement>('unreadOnlyToggle').checked = settings.unreadOnly;
  getElement<HTMLInputElement>('notifyToggle').checked = settings.autoNotifyOnEmailSent;
  getElement<HTMLInputElement>('pollIntervalInput').value = String(settings.pollIntervalMinutes);
  getElement<HTMLInputElement>('serverUrlInput').value = settings.serverUrl;

  getElement<HTMLButtonElement>('runProposalsBtn').disabled = !backendHealthy;
  retryQueueBtn.disabled = state.pendingQueue.length === 0;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Never' : d.toLocaleTimeString();
}
