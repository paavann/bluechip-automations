import {
  fetchPopupState,
  resumeWatcher,
  retryQueuedItems,
  triggerManualProposals,
  triggerManualScan,
  updateExtensionSettings
} from './popup.controller.js';
import { getElement, renderPopup } from './popup.view.js';

async function refreshView(): Promise<void> {
  const state = await fetchPopupState();
  renderPopup(state);
}

document.addEventListener('DOMContentLoaded', () => {
  void refreshView();

  getElement<HTMLInputElement>('enabledToggle').addEventListener('change', (e) => {
    const target = e.currentTarget as HTMLInputElement;
    void (async () => {
      await updateExtensionSettings({ enabled: target.checked });
      await refreshView();
    })();
  });

  getElement<HTMLInputElement>('autoProposalsToggle').addEventListener('change', (e) => {
    const target = e.currentTarget as HTMLInputElement;
    void (async () => {
      await updateExtensionSettings({ autoSubmitProposals: target.checked });
      await refreshView();
    })();
  });

  getElement<HTMLInputElement>('autoFollowupToggle').addEventListener('change', (e) => {
    const target = e.currentTarget as HTMLInputElement;
    void (async () => {
      await updateExtensionSettings({ autoFollowupProposals: target.checked });
      await refreshView();
    })();
  });

  getElement<HTMLInputElement>('unreadOnlyToggle').addEventListener('change', (e) => {
    const target = e.currentTarget as HTMLInputElement;
    void (async () => {
      await updateExtensionSettings({ unreadOnly: target.checked });
      await refreshView();
    })();
  });

  getElement<HTMLInputElement>('notifyToggle').addEventListener('change', (e) => {
    const target = e.currentTarget as HTMLInputElement;
    void (async () => {
      await updateExtensionSettings({ autoNotifyOnEmailSent: target.checked });
      await refreshView();
    })();
  });

  getElement<HTMLInputElement>('pollIntervalInput').addEventListener('change', (e) => {
    const target = e.currentTarget as HTMLInputElement;
    void (async () => {
      await updateExtensionSettings({ pollIntervalMinutes: Number(target.value) });
      await refreshView();
    })();
  });

  getElement<HTMLInputElement>('serverUrlInput').addEventListener('change', (e) => {
    const target = e.currentTarget as HTMLInputElement;
    void (async () => {
      await updateExtensionSettings({ serverUrl: target.value });
      await refreshView();
    })();
  });

  getElement<HTMLButtonElement>('scanNowBtn').addEventListener('click', () => {
    void (async () => {
      const btn = getElement<HTMLButtonElement>('scanNowBtn');
      btn.disabled = true;
      btn.textContent = 'Scanning...';
      try {
        await triggerManualScan();
        await refreshView();
      } finally {
        btn.disabled = false;
        btn.textContent = 'Scan Inbox Now';
      }
    })();
  });

  getElement<HTMLButtonElement>('runProposalsBtn').addEventListener('click', () => {
    void (async () => {
      const btn = getElement<HTMLButtonElement>('runProposalsBtn');
      btn.disabled = true;
      btn.textContent = 'Sending...';
      try {
        await triggerManualProposals();
        await refreshView();
      } finally {
        btn.disabled = false;
        btn.textContent = 'Send Proposals';
      }
    })();
  });

  getElement<HTMLButtonElement>('retryQueueBtn').addEventListener('click', () => {
    void (async () => {
      const btn = getElement<HTMLButtonElement>('retryQueueBtn');
      btn.disabled = true;
      try {
        await retryQueuedItems();
      } finally {
        await refreshView();
      }
    })();
  });

  getElement<HTMLButtonElement>('resumeBtn').addEventListener('click', () => {
    void (async () => {
      await resumeWatcher();
      await refreshView();
    })();
  });
});
