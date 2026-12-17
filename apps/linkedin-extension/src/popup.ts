import type {
  ExtensionMessage,
  ExtensionRuntimeState,
  ExtensionSettings,
  ScanSummary
} from './types.js';

interface PopupStateResponse {
  settings: ExtensionSettings;
  state: ExtensionRuntimeState;
  backendHealthy: boolean;
}

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing popup element: #${id}`);
  return el as T;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Never' : d.toLocaleTimeString();
}

function renderPopup(data: PopupStateResponse): void {
  const { settings, state, backendHealthy } = data;

  const badge = getEl<HTMLSpanElement>('statusBadge');
  const alertBox = getEl<HTMLElement>('alertBox');
  const resumeBtn = getEl<HTMLButtonElement>('resumeBtn');
  const retryQueueBtn = getEl<HTMLButtonElement>('retryQueueBtn');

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

  getEl<HTMLElement>('processedCount').textContent = String(state.processedCount);
  getEl<HTMLElement>('queuedCount').textContent = String(state.pendingQueue.length);

  const backendEl = getEl<HTMLElement>('backendStatus');
  backendEl.textContent = backendHealthy ? 'Online' : 'Offline';
  backendEl.style.color = backendHealthy ? '#166534' : '#991b1b';

  getEl<HTMLElement>('lastScanAt').textContent = formatTimestamp(state.lastScanAt);
  getEl<HTMLElement>('lastResult').textContent = state.lastResult;

  getEl<HTMLInputElement>('enabledToggle').checked = settings.enabled;
  getEl<HTMLInputElement>('unreadOnlyToggle').checked = settings.unreadOnly;
  getEl<HTMLInputElement>('pollIntervalInput').value = String(settings.pollIntervalMinutes);
  getEl<HTMLInputElement>('serverUrlInput').value = settings.serverUrl;

  retryQueueBtn.disabled = state.pendingQueue.length === 0;
}

async function loadPopupState(): Promise<void> {
  const response = (await chrome.runtime.sendMessage({
    type: 'GET_POPUP_STATE'
  } satisfies ExtensionMessage)) as PopupStateResponse;

  renderPopup(response);
}

async function saveSettingsPatch(patch: Partial<ExtensionSettings>): Promise<void> {
  await chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: patch
  } satisfies ExtensionMessage);
  await loadPopupState();
}

document.addEventListener('DOMContentLoaded', () => {
  void loadPopupState();

  getEl<HTMLInputElement>('enabledToggle').addEventListener('change', (e) => {
    const target = e.currentTarget as HTMLInputElement;
    void saveSettingsPatch({ enabled: target.checked });
  });

  getEl<HTMLInputElement>('unreadOnlyToggle').addEventListener('change', (e) => {
    const target = e.currentTarget as HTMLInputElement;
    void saveSettingsPatch({ unreadOnly: target.checked });
  });

  getEl<HTMLInputElement>('pollIntervalInput').addEventListener('change', (e) => {
    const target = e.currentTarget as HTMLInputElement;
    void saveSettingsPatch({ pollIntervalMinutes: Number(target.value) });
  });

  getEl<HTMLInputElement>('serverUrlInput').addEventListener('change', (e) => {
    const target = e.currentTarget as HTMLInputElement;
    void saveSettingsPatch({ serverUrl: target.value });
  });

  getEl<HTMLButtonElement>('scanNowBtn').addEventListener('click', () => {
    void (async () => {
      const btn = getEl<HTMLButtonElement>('scanNowBtn');
      btn.disabled = true;
      btn.textContent = 'Scanning...';
      try {
        await chrome.runtime.sendMessage({ type: 'SCAN_NOW' } satisfies ExtensionMessage) as {
          ok: boolean;
          summary: ScanSummary | null;
        };
        await loadPopupState();
      } finally {
        btn.disabled = false;
        btn.textContent = 'Scan Now';
      }
    })();
  });

  getEl<HTMLButtonElement>('retryQueueBtn').addEventListener('click', () => {
    void (async () => {
      const btn = getEl<HTMLButtonElement>('retryQueueBtn');
      btn.disabled = true;
      try {
        await chrome.runtime.sendMessage({ type: 'RETRY_QUEUE' } satisfies ExtensionMessage);
      } finally {
        await loadPopupState();
      }
    })();
  });

  getEl<HTMLButtonElement>('resumeBtn').addEventListener('click', () => {
    void (async () => {
      await chrome.runtime.sendMessage({ type: 'RESUME_WATCHER' } satisfies ExtensionMessage);
      await loadPopupState();
    })();
  });
});
