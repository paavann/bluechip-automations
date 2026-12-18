import { arrayBufferToBase64 } from '../../shared/encoding.js';
import {
  getCapturedDownload,
  getPendingCapture,
  setCapturedDownload,
  setPendingCapture
} from '../../shared/storage.js';
import { sleep } from '../../shared/timing.js';
import type { CapturedDownloadResult, ExtensionMessage } from '../../shared/types.js';

const CAPTURE_TTL_MS = 25_000;

export async function handleDownloadCreated(item: chrome.downloads.DownloadItem): Promise<void> {
  const pending = await getPendingCapture();
  if (!pending) return;

  if (Date.now() - pending.armedAt > CAPTURE_TTL_MS) {
    await setPendingCapture(null);
    return;
  }

  const downloadUrl = item.finalUrl || item.url;
  console.info('[ResumeWatcher] Download created:', {
    id: item.id,
    url: item.url,
    finalUrl: item.finalUrl,
    mime: item.mime
  });

  if (!downloadUrl) {
    // Wait briefly for onChanged or Chrome to populate url/finalUrl.
    return;
  }

  await captureFromDownloadItem(item.id, downloadUrl, pending.tabId);
}

export async function handleDownloadChanged(delta: chrome.downloads.DownloadDelta): Promise<void> {
  const pending = await getPendingCapture();
  if (!pending) return;

  if (Date.now() - pending.armedAt > CAPTURE_TTL_MS) {
    await setPendingCapture(null);
    return;
  }

  const updatedUrl = delta.finalUrl?.current || delta.url?.current;
  if (!updatedUrl) return;

  console.info('[ResumeWatcher] Download URL resolved via onChanged:', {
    id: delta.id,
    updatedUrl
  });

  await captureFromDownloadItem(delta.id, updatedUrl, pending.tabId);
}

async function captureFromDownloadItem(
  downloadId: number,
  downloadUrl: string,
  tabId: number
): Promise<void> {
  if (!isLinkedInAttachmentUrl(downloadUrl)) {
    await setPendingCapture(null);
    await setCapturedDownload({
      success: false,
      error: `Unexpected download URL: ${safeSchemeAndHost(downloadUrl)}`
    });
    return;
  }

  // Cancel & erase Chrome's native download so ~/Downloads stays clean.
  await chrome.downloads.cancel(downloadId).catch(() => undefined);
  await chrome.downloads.erase({ id: downloadId }).catch(() => undefined);
  await setPendingCapture(null);

  try {
    if (downloadUrl.startsWith('blob:')) {
      const blobResult = (await chrome.tabs
        .sendMessage(tabId, {
          type: 'FETCH_BLOB_URL',
          url: downloadUrl
        } satisfies ExtensionMessage)
        .catch(() => null)) as CapturedDownloadResult | null;

      await setCapturedDownload(
        blobResult ?? { success: false, error: 'Failed to read blob URL from tab' }
      );
      return;
    }

    const res = await fetch(downloadUrl, { credentials: 'include' });
    if (!res.ok) {
      await setCapturedDownload({
        success: false,
        error: `Download fetch failed with HTTP ${res.status} (${safeHostname(downloadUrl)})`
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
    const host = safeHostname(downloadUrl);
    const reason = err instanceof Error ? err.message : 'Download capture failed';
    await setCapturedDownload({
      success: false,
      error: `${reason}${host ? ` (${host})` : ''}`
    });
  }
}

export async function waitForCapturedDownload(
  timeoutMs = 20_000
): Promise<CapturedDownloadResult> {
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

function isLinkedInAttachmentUrl(url: string): boolean {
  return url.startsWith('https://') || url.startsWith('blob:https://www.linkedin.com');
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function safeSchemeAndHost(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.hostname}`;
  } catch {
    return url.slice(0, 40);
  }
}
