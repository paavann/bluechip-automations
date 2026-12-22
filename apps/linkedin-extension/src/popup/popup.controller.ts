import type {
  ExtensionMessage,
  ExtensionSettings,
  PopupStateResponse,
  ProposalBatchSummary,
  ScanSummary
} from '../shared/types.js';

export async function fetchPopupState(): Promise<PopupStateResponse> {
  return (await chrome.runtime.sendMessage({
    type: 'GET_POPUP_STATE'
  } satisfies ExtensionMessage)) as PopupStateResponse;
}

export async function updateExtensionSettings(patch: Partial<ExtensionSettings>): Promise<void> {
  await chrome.runtime.sendMessage({
    type: 'UPDATE_SETTINGS',
    settings: patch
  } satisfies ExtensionMessage);
}

export async function triggerManualScan(): Promise<{ ok: boolean; summary: ScanSummary | null }> {
  return (await chrome.runtime.sendMessage({
    type: 'SCAN_NOW'
  } satisfies ExtensionMessage)) as { ok: boolean; summary: ScanSummary | null };
}

export async function triggerManualProposals(): Promise<{
  ok: boolean;
  summary: ProposalBatchSummary | null;
}> {
  return (await chrome.runtime.sendMessage({
    type: 'RUN_PROPOSALS_NOW'
  } satisfies ExtensionMessage)) as { ok: boolean; summary: ProposalBatchSummary | null };
}

export async function retryQueuedItems(): Promise<void> {
  await chrome.runtime.sendMessage({ type: 'RETRY_QUEUE' } satisfies ExtensionMessage);
}

export async function resumeWatcher(): Promise<void> {
  await chrome.runtime.sendMessage({ type: 'RESUME_WATCHER' } satisfies ExtensionMessage);
}
