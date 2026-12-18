import { isSupportedResumeFile } from '@bluechip-automations/shared';
import { arrayBufferToBase64 } from '../../shared/encoding.js';
import type { CapturedDownloadResult, ExtensionMessage } from '../../shared/types.js';
import { LINKEDIN_SELECTORS } from './selectors.js';

export interface DiscoveredAttachment {
  fileName: string;
  mimeType: string;
  directUrl: string | null;
  triggerEl: HTMLElement;
}

export function findAttachmentsInActiveThread(): DiscoveredAttachment[] {
  const discovered: DiscoveredAttachment[] = [];
  const seenFiles = new Set<string>();
  const scopeRoot: ParentNode =
    document.querySelector(LINKEDIN_SELECTORS.activeThreadPane) ?? document;

  const primaryButtons = scopeRoot.querySelectorAll<HTMLElement>(
    LINKEDIN_SELECTORS.primaryAttachmentButton
  );

  for (const btn of primaryButtons) {
    if (btn.offsetParent === null) continue;
    const nameEl = btn.querySelector(LINKEDIN_SELECTORS.attachmentFilename);
    const rawText = (
      nameEl?.textContent ??
      btn.getAttribute('aria-label') ??
      btn.textContent ??
      ''
    ).trim();
    const fileName = extractResumeFilename(rawText) ?? rawText;
    const mimeType = inferMimeType(fileName);

    if (!fileName || !isSupportedResumeFile(fileName, mimeType)) continue;
    if (seenFiles.has(fileName.toLowerCase())) continue;
    seenFiles.add(fileName.toLowerCase());

    const anchor =
      btn.closest<HTMLAnchorElement>('a[href]') ?? btn.querySelector<HTMLAnchorElement>('a[href]');

    discovered.push({
      fileName,
      mimeType,
      directUrl: anchor?.href ?? null,
      triggerEl: btn
    });
  }

  if (discovered.length > 0) return discovered;

  const fallbackTriggers = scopeRoot.querySelectorAll<HTMLElement>(
    LINKEDIN_SELECTORS.fallbackAttachmentTriggers
  );

  for (const el of fallbackTriggers) {
    if (el.offsetParent === null) continue;
    const contextText =
      el.getAttribute('download') ||
      el.getAttribute('aria-label') ||
      el.closest('[class*="attachment"], [class*="event"]')?.textContent ||
      el.textContent ||
      '';

    const match = contextText.match(/([^\s/\\]+\.(?:pdf|docx))/i);
    const fileName = match?.[1]?.trim();
    if (!fileName || !isSupportedResumeFile(fileName)) continue;
    if (seenFiles.has(fileName.toLowerCase())) continue;
    seenFiles.add(fileName.toLowerCase());

    const directUrl =
      el instanceof HTMLAnchorElement && el.href && !el.href.startsWith('javascript:')
        ? el.href
        : null;

    discovered.push({
      fileName,
      mimeType: inferMimeType(fileName),
      directUrl,
      triggerEl: el
    });
  }

  return discovered;
}

export async function fetchUrlAsBase64(url: string): Promise<CapturedDownloadResult> {
  try {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) {
      return { success: false, error: `HTTP ${res.status}` };
    }

    const buffer = await res.arrayBuffer();
    const mimeType = res.headers.get('content-type') || 'application/octet-stream';
    return {
      success: true,
      fileBase64: arrayBufferToBase64(buffer),
      mimeType,
      sizeBytes: buffer.byteLength
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to fetch attachment'
    };
  }
}

export async function extractAttachmentBytes(
  attachment: DiscoveredAttachment,
  candidateName: string,
  threadId: string
): Promise<CapturedDownloadResult> {
  if (attachment.directUrl) {
    const directResult = await fetchUrlAsBase64(attachment.directUrl);
    if (directResult.success) return directResult;
  }

  await chrome.runtime.sendMessage({
    type: 'ARM_DOWNLOAD_CAPTURE',
    capture: {
      candidateName,
      threadId,
      fileName: attachment.fileName
    }
  } satisfies ExtensionMessage);

  attachment.triggerEl.scrollIntoView({ block: 'center' });
  await new Promise((resolve) => setTimeout(resolve, 250));
  attachment.triggerEl.click();

  const captured = (await chrome.runtime.sendMessage({
    type: 'WAIT_CAPTURED_DOWNLOAD',
    timeoutMs: 20_000
  } satisfies ExtensionMessage)) as CapturedDownloadResult;

  if (!captured?.success) {
    await chrome.runtime.sendMessage({ type: 'CANCEL_DOWNLOAD_CAPTURE' } satisfies ExtensionMessage);
  }

  return captured;
}

function extractResumeFilename(text: string): string | null {
  const match = text.match(/([^\n\r/\\]+\.(?:pdf|docx))/i);
  return match?.[1]?.trim() ?? null;
}

function inferMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  return 'application/octet-stream';
}
