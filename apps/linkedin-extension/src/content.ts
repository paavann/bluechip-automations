import {
  LINKEDIN_URLS,
  buildResumeDedupKey,
  isSupportedResumeFile,
  isValidCandidateName,
  type CapturedResumeCandidate,
  type ResumeProcessResponse
} from '@bluechip-automations/shared';
import { arrayBufferToBase64 } from './encoding.js';
import type {
  CapturedDownloadResult,
  ExtensionMessage,
  ScanSummary
} from './types.js';

interface DiscoveredAttachment {
  fileName: string;
  mimeType: string;
  directUrl: string | null;
  triggerEl: HTMLElement;
}

const THREAD_LIST_SELECTOR =
  '.msg-conversations-container__conversations-list, ul[class*="conversations-list"]';
const THREAD_ITEM_SELECTOR = 'li.msg-conversation-listitem, li[class*="msg-conversation"]';

let isScanning = false;

function randomDelayMs(minMs: number, maxMs: number): number {
  return minMs + Math.floor(Math.random() * (maxMs - minMs));
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function getThreadCandidateName(threadEl: Element): string | null {
  const selectors = [
    'h3.msg-conversation-listitem__participant-names',
    '.msg-conversation-listitem__participant-names',
    'h3 span',
    'h4 span',
    '[class*="participant-name"]'
  ];

  for (const sel of selectors) {
    const el = threadEl.querySelector(sel);
    if (el) {
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ');
      if (text.length >= 2 && text.length <= 100) return text;
    }
  }
  return null;
}

function getThreadId(threadEl: Element, fallbackName: string): string {
  const urn = threadEl.getAttribute('data-urn') || threadEl.getAttribute('data-entity-urn');
  if (urn) return urn;

  const link = threadEl.querySelector<HTMLAnchorElement>('a[href*="/messaging/thread/"]');
  if (link?.href) {
    const match = link.href.match(/\/messaging\/thread\/([^/?#]+)/);
    if (match?.[1]) return match[1];
  }

  return fallbackName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

function isThreadUnread(threadEl: Element): boolean {
  if (threadEl.classList.contains('msg-conversation-listitem--unread')) return true;

  const unreadBadge = threadEl.querySelector(
    '.msg-conversation-card__unread-count, [class*="unread-count"], [data-test-unread-badge]'
  );
  if (unreadBadge && (unreadBadge.textContent ?? '').trim() !== '') return true;

  const unreadSpan = threadEl.querySelector('[aria-label*="unread" i]');
  return Boolean(unreadSpan);
}

function inferMimeType(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  return 'application/octet-stream';
}

function findAttachmentsInActiveThread(): DiscoveredAttachment[] {
  const discovered: DiscoveredAttachment[] = [];
  const seenFiles = new Set<string>();

  // 1. Primary LinkedIn attachment download buttons
  const primaryButtons = document.querySelectorAll<HTMLElement>(
    '.msg-s-event-listitem__download-attachment-button'
  );
  for (const btn of primaryButtons) {
    const nameEl = btn.querySelector('.ui-attachment__filename');
    const fileName = (nameEl?.textContent ?? btn.textContent ?? '').trim();
    const mimeType = inferMimeType(fileName);

    if (!fileName || !isSupportedResumeFile(fileName, mimeType)) continue;

    const key = fileName.toLowerCase();
    if (seenFiles.has(key)) continue;
    seenFiles.add(key);

    const anchor = btn.closest<HTMLAnchorElement>('a[href]') ?? btn.querySelector<HTMLAnchorElement>('a[href]');
    discovered.push({
      fileName,
      mimeType,
      directUrl: anchor?.href ?? null,
      triggerEl: btn
    });
  }

  // 2. Fallback: generic download links/buttons mentioning .pdf or .docx
  if (discovered.length === 0) {
    const candidates = document.querySelectorAll<HTMLElement>(
      'a[download], a[href*=".pdf" i], a[href*=".docx" i], button[aria-label*="download" i]'
    );

    for (const el of candidates) {
      const contextText =
        el.getAttribute('download') ||
        el.getAttribute('aria-label') ||
        el.closest('[class*="attachment"], [class*="event"]')?.textContent ||
        el.textContent ||
        '';

      const match = contextText.match(/([^\s/\\]+\.(?:pdf|docx))/i);
      const fileName = match?.[1]?.trim();
      if (!fileName || !isSupportedResumeFile(fileName)) continue;

      const key = fileName.toLowerCase();
      if (seenFiles.has(key)) continue;
      seenFiles.add(key);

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
  }

  return discovered;
}

async function fetchUrlAsBase64(url: string): Promise<CapturedDownloadResult> {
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

async function extractAttachmentBytes(
  attachment: DiscoveredAttachment,
  candidateName: string,
  threadId: string
): Promise<CapturedDownloadResult> {
  if (attachment.directUrl) {
    const directResult = await fetchUrlAsBase64(attachment.directUrl);
    if (directResult.success) return directResult;
  }

  // Arm the service worker download interceptor, click the attachment button, and wait for bytes.
  await chrome.runtime.sendMessage({
    type: 'ARM_DOWNLOAD_CAPTURE',
    capture: {
      candidateName,
      threadId,
      fileName: attachment.fileName
    }
  } satisfies ExtensionMessage);

  attachment.triggerEl.click();

  const captured = (await chrome.runtime.sendMessage({
    type: 'WAIT_CAPTURED_DOWNLOAD',
    timeoutMs: 15_000
  } satisfies ExtensionMessage)) as CapturedDownloadResult;

  if (!captured?.success) {
    await chrome.runtime.sendMessage({ type: 'CANCEL_DOWNLOAD_CAPTURE' } satisfies ExtensionMessage);
  }

  return captured;
}

async function scanMessagingInbox(
  unreadOnly: boolean,
  initialProcessedKeys: string[]
): Promise<ScanSummary> {
  if (LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(window.location.href)) {
    return {
      scannedThreads: 0,
      capturedCount: 0,
      skippedCount: 0,
      pausedReason: 'LinkedIn requires login or checkpoint verification.'
    };
  }

  const processedSet = new Set(initialProcessedKeys);
  const allThreads = Array.from(document.querySelectorAll(THREAD_ITEM_SELECTOR));

  // Only examine the top 15 visible threads to avoid robotic full-inbox scrolling.
  const targetThreads = allThreads.slice(0, 15).filter((el) => {
    return unreadOnly ? isThreadUnread(el) : true;
  });

  let scannedThreads = 0;
  let capturedCount = 0;
  let skippedCount = 0;

  for (const threadEl of targetThreads) {
    const candidateName = getThreadCandidateName(threadEl);
    if (!isValidCandidateName(candidateName)) {
      skippedCount++;
      continue;
    }
    const validName = candidateName as string;
    const threadId = getThreadId(threadEl, validName);

    scannedThreads++;
    (threadEl as HTMLElement).click();
    await sleep(randomDelayMs(2200, 3800));

    const attachments = findAttachmentsInActiveThread();
    if (attachments.length === 0) {
      continue;
    }

    // Check dedup keys before downloading bytes.
    const candidateKeys = attachments.map((att) =>
      buildResumeDedupKey(validName, att.fileName, threadId)
    );

    const dedupCheck = (await chrome.runtime
      .sendMessage({
        type: 'CHECK_ALREADY_PROCESSED',
        dedupKeys: candidateKeys
      } satisfies ExtensionMessage)
      .catch(() => ({ processed: [] }))) as { processed?: string[] };

    for (const k of dedupCheck.processed ?? []) {
      processedSet.add(k);
    }

    // Process the latest resume attachment in the thread that hasn't been handled yet.
    for (let i = attachments.length - 1; i >= 0; i--) {
      const att = attachments[i];
      if (!att) continue;

      const dedupKey = buildResumeDedupKey(validName, att.fileName, threadId);
      if (processedSet.has(dedupKey)) {
        skippedCount++;
        continue;
      }

      const extracted = await extractAttachmentBytes(att, validName, threadId);
      if (!extracted.success || !extracted.fileBase64) {
        continue;
      }

      const candidatePayload: CapturedResumeCandidate = {
        candidateName: validName,
        threadId,
        dedupKey,
        fileName: att.fileName,
        mimeType: extracted.mimeType || att.mimeType,
        fileSizeBytes: extracted.sizeBytes ?? 0,
        fileBase64: extracted.fileBase64,
        capturedAt: new Date().toISOString()
      };

      const submitResp = (await chrome.runtime.sendMessage({
        type: 'SUBMIT_RESUME',
        candidate: candidatePayload
      } satisfies ExtensionMessage)) as ResumeProcessResponse;

      if (submitResp?.success || submitResp?.status === 'duplicate') {
        processedSet.add(dedupKey);
        capturedCount++;
      }
      break;
    }

    await sleep(randomDelayMs(1500, 3000));
  }

  return { scannedThreads, capturedCount, skippedCount };
}

function observeConversationUpdates(): void {
  const attachObserver = () => {
    const listEl = document.querySelector(THREAD_LIST_SELECTOR);
    if (!listEl) return false;

    const observer = new MutationObserver(() => {
      if (isScanning) return;
      void chrome.runtime
        .sendMessage({ type: 'CONVERSATION_LIST_ACTIVITY' } satisfies ExtensionMessage)
        .catch(() => undefined);
    });

    observer.observe(listEl, {
      childList: true,
      subtree: true
    });
    return true;
  };

  if (attachObserver()) return;

  // LinkedIn renders the conversation list asynchronously after document_idle.
  const retryTimer = window.setInterval(() => {
    if (attachObserver()) {
      window.clearInterval(retryTimer);
    }
  }, 1500);
}

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  (async () => {
    switch (message.type) {
      case 'SCAN_MESSAGES': {
        isScanning = true;
        try {
          const summary = await scanMessagingInbox(message.unreadOnly, message.processedKeys);
          sendResponse(summary);
        } finally {
          isScanning = false;
        }
        return;
      }

      case 'FETCH_BLOB_URL': {
        const result = await fetchUrlAsBase64(message.url);
        sendResponse(result);
        return;
      }

      default:
        sendResponse({ ok: false });
    }
  })().catch((err) => {
    sendResponse({
      success: false,
      error: err instanceof Error ? err.message : 'Content script error'
    });
  });

  return true;
});

if (LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(window.location.href)) {
  void chrome.runtime.sendMessage({
    type: 'REPORT_AUTH_WALL',
    reason: 'LinkedIn requires login or security checkpoint verification.'
  } satisfies ExtensionMessage);
} else {
  observeConversationUpdates();
  void chrome.runtime.sendMessage({ type: 'CONTENT_READY' } satisfies ExtensionMessage);
}
