import {
  LINKEDIN_URLS,
  MAX_THREAD_AGE_DAYS,
  PROPOSAL_DEFAULTS,
  buildResumeDedupKey,
  isValidCandidateName,
  type CapturedResumeCandidate,
  type ResumeProcessResponse
} from '@bluechip-automations/shared';
import { randomDelayMs, sleep } from '../../shared/timing.js';
import type { BackfillDateRangeSpec, ExtensionMessage, ScanSummary } from '../../shared/types.js';
import {
  extractAttachmentBytes,
  findAttachmentsInActiveThread
} from '../dom/attachment.reader.js';
import { temporarilyClearUnreadFilter } from '../dom/followup.reader.js';
import { inspectActiveThreadMessages } from '../dom/thread-messages.reader.js';
import { isRealLinkedInThreadId } from '../dom/thread-match.helper.js';
import {
  collectEligibleThreads,
  getActiveThreadProfileUrl,
  getThreadCandidateName,
  getThreadId,
  openConversationThread,
  verifyActiveThreadForCandidate
} from '../dom/thread.reader.js';

export async function scanMessagingInbox(
  unreadOnly: boolean,
  initialProcessedKeys: string[],
  dateRange?: BackfillDateRangeSpec,
  senderName: string = PROPOSAL_DEFAULTS.SENDER_NAME
): Promise<ScanSummary> {
  if (LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(window.location.href)) {
    return {
      scannedThreads: 0,
      capturedCount: 0,
      skippedCount: 0,
      pausedReason: 'LinkedIn requires login or checkpoint verification.'
    };
  }

  const restoreUnreadFilter = !unreadOnly ? await temporarilyClearUnreadFilter() : null;

  try {
    const processedSet = new Set(initialProcessedKeys);
    const targetThreads = dateRange
      ? await collectEligibleThreads({ unreadOnly, dateRange })
      : await collectEligibleThreads({
          maxAgeDays: MAX_THREAD_AGE_DAYS,
          unreadOnly,
          maxResultCount: 25
        });

    let scannedThreads = 0;
    let capturedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    let lastError: string | null = null;

    if (dateRange?.jobId) {
      await sendBackfillHeartbeat({
        jobId: dateRange.jobId,
        scannedThreads,
        capturedCount,
        skippedCount,
        failedCount
      });
    }

    for (const threadEl of targetThreads) {
      const candidateName = getThreadCandidateName(threadEl);
      if (!isValidCandidateName(candidateName)) {
        skippedCount++;
        continue;
      }

      const validName = candidateName as string;
      const legacyThreadId = getThreadId(threadEl, validName);

      scannedThreads++;
      if (dateRange?.jobId && (scannedThreads === 1 || scannedThreads % 5 === 0)) {
        void sendBackfillHeartbeat({
          jobId: dateRange.jobId,
          scannedThreads,
          capturedCount,
          skippedCount,
          failedCount,
          currentCandidate: validName
        });
      }
      const opened = await openConversationThread(threadEl, validName, { fast: Boolean(dateRange) });
      const verification = verifyActiveThreadForCandidate(validName);
      if (!opened || !verification.ok) {
        console.warn(
          `[ResumeWatcher] ${validName}: skipped because active thread could not be verified (${verification.reason ?? 'load mismatch'})`
        );
        skippedCount++;
        continue;
      }

      const threadId = isRealLinkedInThreadId(legacyThreadId)
        ? legacyThreadId
        : (verification.activeThreadId ?? legacyThreadId);
      const profileUrl = getActiveThreadProfileUrl();

      const attachments = findAttachmentsInActiveThread();
      console.info(`[ResumeWatcher] ${validName}: found ${attachments.length} attachment(s)`);
      if (attachments.length === 0) continue;

      const replyInspection = inspectActiveThreadMessages(senderName);
      if (replyInspection.hasEmailNotificationAlreadySent) {
        console.info(
          `[ResumeWatcher] ${validName}: skipped because email notification was already sent in LinkedIn`
        );
        skippedCount++;
        continue;
      }

      if (dateRange && replyInspection.hasSelfReplyAfterLastAttachment) {
        console.info(
          `[ResumeWatcher] ${validName}: skipped historical backfill thread because you already replied after their resume`
        );
        skippedCount++;
        continue;
      }

      const canonicalKeys = attachments.map((att) =>
        buildResumeDedupKey(validName, att.fileName, threadId)
      );
      const legacyKeys =
        threadId !== legacyThreadId
          ? attachments.map((att) => buildResumeDedupKey(validName, att.fileName, legacyThreadId))
          : [];
      await syncKnownProcessedKeys([...canonicalKeys, ...legacyKeys], processedSet);

      for (let i = attachments.length - 1; i >= 0; i--) {
        const att = attachments[i];
        if (!att) continue;

        const dedupKey = buildResumeDedupKey(validName, att.fileName, threadId);
        const legacyDedupKey =
          threadId !== legacyThreadId
            ? buildResumeDedupKey(validName, att.fileName, legacyThreadId)
            : undefined;

        if (processedSet.has(dedupKey) || (legacyDedupKey && processedSet.has(legacyDedupKey))) {
          processedSet.add(dedupKey);
          skippedCount++;
          continue;
        }

        const extracted = await extractAttachmentBytes(att, validName, threadId);
        if (!extracted.success || !extracted.fileBase64) {
          failedCount++;
          lastError = `${validName}: ${extracted.error ?? 'download failed'}`;
          console.warn(`[ResumeWatcher] ${lastError}`);
          break;
        }

        const candidatePayload: CapturedResumeCandidate = {
          candidateName: validName,
          threadId,
          dedupKey,
          ...(legacyDedupKey ? { alternateDedupKeys: [legacyDedupKey] } : {}),
          ...(profileUrl ? { profileUrl } : {}),
          fileName: att.fileName,
          mimeType: extracted.mimeType || att.mimeType,
          fileSizeBytes: extracted.sizeBytes ?? 0,
          fileBase64: extracted.fileBase64,
          capturedAt: new Date().toISOString()
        };

        const submitResp = (await chrome.runtime.sendMessage({
          type: 'SUBMIT_RESUME',
          candidate: candidatePayload,
          ...(dateRange?.skipNotify ? { skipNotify: true } : {}),
          ...(dateRange ? { async: true } : {})
        } satisfies ExtensionMessage)) as ResumeProcessResponse;

        if (submitResp?.status === 'duplicate') {
          processedSet.add(dedupKey);
          skippedCount++;
        } else if (submitResp?.success) {
          processedSet.add(dedupKey);
          capturedCount++;
        } else {
          failedCount++;
          lastError = `${validName}: ${submitResp?.error ?? submitResp?.message ?? 'submit failed'}`;
          console.warn(`[ResumeWatcher] ${lastError}`);
        }
        break;
      }

      if (dateRange?.jobId) {
        void sendBackfillHeartbeat({
          jobId: dateRange.jobId,
          scannedThreads,
          capturedCount,
          skippedCount,
          failedCount,
          currentCandidate: validName
        });
      }

      await sleep(dateRange ? randomDelayMs(350, 750) : randomDelayMs(1500, 3000));
    }

    return { scannedThreads, capturedCount, skippedCount, failedCount, lastError };
  } finally {
    if (restoreUnreadFilter) {
      await restoreUnreadFilter();
    }
  }
}

async function sendBackfillHeartbeat(payload: {
  jobId: string;
  scannedThreads: number;
  capturedCount: number;
  skippedCount: number;
  failedCount: number;
  currentCandidate?: string;
}): Promise<void> {
  await chrome.runtime
    .sendMessage({
      type: 'BACKFILL_HEARTBEAT',
      ...payload
    } satisfies ExtensionMessage)
    .catch(() => undefined);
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
