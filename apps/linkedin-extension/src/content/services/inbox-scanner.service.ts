import {
  LINKEDIN_URLS,
  buildResumeDedupKey,
  isValidCandidateName,
  type CapturedResumeCandidate,
  type ResumeProcessResponse
} from '@bluechip-automations/shared';
import { randomDelayMs, sleep } from '../../shared/timing.js';
import type { ExtensionMessage, ScanSummary } from '../../shared/types.js';
import {
  extractAttachmentBytes,
  findAttachmentsInActiveThread
} from '../dom/attachment.reader.js';
import {
  getThreadCandidateName,
  getThreadId,
  getVisibleThreads,
  isThreadUnread
} from '../dom/thread.reader.js';

export async function scanMessagingInbox(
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
  const targetThreads = getVisibleThreads(15).filter((el) =>
    unreadOnly ? isThreadUnread(el) : true
  );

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
    if (attachments.length === 0) continue;

    const candidateKeys = attachments.map((att) =>
      buildResumeDedupKey(validName, att.fileName, threadId)
    );
    await syncKnownProcessedKeys(candidateKeys, processedSet);

    for (let i = attachments.length - 1; i >= 0; i--) {
      const att = attachments[i];
      if (!att) continue;

      const dedupKey = buildResumeDedupKey(validName, att.fileName, threadId);
      if (processedSet.has(dedupKey)) {
        skippedCount++;
        continue;
      }

      const extracted = await extractAttachmentBytes(att, validName, threadId);
      if (!extracted.success || !extracted.fileBase64) continue;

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

async function syncKnownProcessedKeys(
  dedupKeys: string[],
  processedSet: Set<string>
): Promise<void> {
  const dedupCheck = (await chrome.runtime
    .sendMessage({
      type: 'CHECK_ALREADY_PROCESSED',
      dedupKeys
    } satisfies ExtensionMessage)
    .catch(() => ({ processed: [] }))) as { processed?: string[] };

  for (const key of dedupCheck.processed ?? []) {
    processedSet.add(key);
  }
}
