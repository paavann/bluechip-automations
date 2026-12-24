import type { PopupStateResponse } from '../shared/types.js';

export function getElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing popup element: #${id}`);
  return el as T;
}

export function renderPopup(data: PopupStateResponse): void {
  const { settings, state, backendHealthy } = data;

  const statusBadge = getElement<HTMLElement>('statusBadge');
  const statusText = getElement<HTMLElement>('statusText');
  const backendBadge = getElement<HTMLElement>('backendBadge');
  const backendStatus = getElement<HTMLElement>('backendStatus');
  const alertBox = getElement<HTMLElement>('alertBox');
  const alertMessage = getElement<HTMLElement>('alertMessage');
  const queueAlert = getElement<HTMLElement>('queueAlert');
  const queueMessage = getElement<HTMLElement>('queueMessage');
  const retryQueueBtn = getElement<HTMLButtonElement>('retryQueueBtn');

  if (state.pausedReason) {
    statusText.textContent = 'Paused';
    statusBadge.className = 'pill pill-err';
    alertMessage.textContent = state.pausedReason;
    alertBox.classList.remove('hidden');
  } else if (!settings.enabled) {
    statusText.textContent = 'Disabled';
    statusBadge.className = 'pill pill-muted';
    alertBox.classList.add('hidden');
  } else {
    statusText.textContent = 'Watching';
    statusBadge.className = 'pill pill-ok';
    alertBox.classList.add('hidden');
  }

  backendStatus.textContent = backendHealthy ? 'API Online' : 'API Offline';
  backendBadge.className = backendHealthy ? 'pill pill-ok' : 'pill pill-err';

  const queueCount = state.pendingQueue.length;
  if (queueCount > 0) {
    queueMessage.textContent = `${queueCount} resume(s) queued offline`;
    queueAlert.classList.remove('hidden');
    retryQueueBtn.disabled = !backendHealthy;
  } else {
    queueAlert.classList.add('hidden');
    retryQueueBtn.disabled = true;
  }

  getElement<HTMLElement>('resumesTodayCount').textContent = String(state.resumesTodayCount);
  getElement<HTMLElement>('processedCount').textContent = String(state.processedCount);
  getElement<HTMLElement>('proposalsToday').textContent = String(state.proposalsSubmittedToday);
  getElement<HTMLElement>('proposalsTotalCount').textContent = String(state.proposalsTotalCount);

  const proposalModeEl = getElement<HTMLElement>('proposalModeLabel');
  proposalModeEl.textContent = state.proposalDryRun ? 'Dry run active' : 'Sent today';
  proposalModeEl.classList.toggle('stat-sub-dry', state.proposalDryRun);

  getElement<HTMLElement>('lastScanAt').textContent = formatTimestamp(state.lastScanAt);
  renderActivity(state.lastResult);

  getElement<HTMLInputElement>('enabledToggle').checked = settings.enabled;
  getElement<HTMLInputElement>('autoProposalsToggle').checked = settings.autoSubmitProposals;
  getElement<HTMLInputElement>('autoFollowupToggle').checked = settings.autoFollowupProposals;
  getElement<HTMLInputElement>('unreadOnlyToggle').checked = settings.unreadOnly;
  getElement<HTMLInputElement>('notifyToggle').checked = settings.autoNotifyOnEmailSent;
  getElement<HTMLInputElement>('pollIntervalInput').value = String(settings.pollIntervalMinutes);
  getElement<HTMLInputElement>('serverUrlInput').value = settings.serverUrl;

  const activeToggles = [
    settings.enabled,
    settings.unreadOnly,
    settings.autoNotifyOnEmailSent,
    settings.autoSubmitProposals,
    settings.autoFollowupProposals
  ].filter(Boolean).length;
  getElement<HTMLElement>('automationSummary').textContent = `${activeToggles}/5 active`;

  getElement<HTMLElement>('connectionSummary').textContent =
    `${settings.pollIntervalMinutes}m • ${formatCompactHost(settings.serverUrl)}`;

  getElement<HTMLButtonElement>('runProposalsBtn').disabled = !backendHealthy;
}

function renderActivity(rawResult: string): void {
  const dot = getElement<HTMLElement>('lastResultDot');
  const primary = getElement<HTMLElement>('lastResultPrimary');
  const chipsContainer = getElement<HTMLElement>('lastBreakdownRow');

  const parts = rawResult
    .split(' • ')
    .map((part) => part.trim())
    .filter(Boolean);

  const headline = parts[0] ?? 'Idle';
  const extras = parts.slice(1);
  primary.textContent = headline;

  const lower = rawResult.toLowerCase();
  if (lower.includes('failed') || lower.includes('offline') || lower.includes('paused')) {
    dot.className = 'activity-dot activity-dot-err';
  } else if (
    lower.includes('captured') ||
    lower.includes('sent') ||
    lower.includes('processed') ||
    lower.includes('notified') ||
    lower.includes('flushed')
  ) {
    dot.className = 'activity-dot activity-dot-ok';
  } else if (lower.includes('checked') || lower.includes('dry-run')) {
    dot.className = 'activity-dot activity-dot-info';
  } else {
    dot.className = 'activity-dot activity-dot-muted';
  }

  chipsContainer.replaceChildren();
  if (extras.length === 0) {
    chipsContainer.classList.add('hidden');
    return;
  }

  for (const item of extras) {
    const chip = document.createElement('span');
    chip.textContent = item;
    const itemLower = item.toLowerCase();
    if (itemLower.includes('failed')) {
      chip.className = 'activity-chip activity-chip-err';
    } else if (itemLower.includes('notified') || itemLower.includes('followed up')) {
      chip.className = 'activity-chip activity-chip-ok';
    } else {
      chip.className = 'activity-chip';
    }
    chipsContainer.appendChild(chip);
  }
  chipsContainer.classList.remove('hidden');
}

function formatCompactHost(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/+$/, '') || 'localhost:3000';
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Never' : d.toLocaleTimeString();
}
