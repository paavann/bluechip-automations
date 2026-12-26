import { LINKEDIN_URLS } from '@bluechip-automations/shared';
import type { ExtensionMessage } from '../shared/types.js';
import { fetchUrlAsBase64 } from './dom/attachment.reader.js';
import { startInboxObserver } from './observers/inbox.observer.js';
import { dispatchProposalFollowups } from './services/followup.service.js';
import { scanMessagingInbox } from './services/inbox-scanner.service.js';
import { dispatchLinkedInNotifications } from './services/notifier.service.js';
import { runProposalBatchOnPage } from './services/proposal-runner.service.js';

const WATCHER_INIT_KEY = '__bluechipLinkedInWatcherInitialized';
const globalScope = globalThis as unknown as Record<string, unknown>;

let isScanning = false;

if (!globalScope[WATCHER_INIT_KEY]) {
  globalScope[WATCHER_INIT_KEY] = true;

  chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
    (async () => {
      switch (message.type) {
        case 'SCAN_MESSAGES': {
          if (isScanning) {
            sendResponse({ scannedThreads: 0, capturedCount: 0, skippedCount: 0, busy: true });
            return;
          }
          isScanning = true;
          try {
            const summary = await scanMessagingInbox(
              message.unreadOnly,
              message.processedKeys,
              message.dateRange,
              message.senderName
            );
            sendResponse(summary);
          } finally {
            isScanning = false;
          }
          return;
        }

        case 'SEND_LINKEDIN_NOTIFICATIONS': {
          if (isScanning) {
            sendResponse({ results: [], busy: true });
            return;
          }
          isScanning = true;
          try {
            const summary = await dispatchLinkedInNotifications(
              message.jobs,
              message.senderName,
              (result) => {
                void chrome.runtime
                  .sendMessage({
                    type: 'NOTIFICATION_JOB_PROGRESS',
                    result
                  } satisfies ExtensionMessage)
                  .catch(() => undefined);
              },
              { directOnly: message.directOnly }
            );
            sendResponse(summary);
          } finally {
            isScanning = false;
          }
          return;
        }

        case 'SEND_PROPOSAL_FOLLOWUPS': {
          if (isScanning) {
            sendResponse({ results: [], busy: true });
            return;
          }
          isScanning = true;
          try {
            const summary = await dispatchProposalFollowups(message.followups, message.senderName);
            sendResponse(summary);
          } finally {
            isScanning = false;
          }
          return;
        }

        case 'RUN_PROPOSAL_BATCH': {
          if (isScanning) {
            sendResponse({
              attemptedCards: 0,
              submittedCount: 0,
              dryRunCount: 0,
              skippedCount: 0,
              failedCount: 0,
              busy: true
            });
            return;
          }
          isScanning = true;
          try {
            const summary = await runProposalBatchOnPage(
              message.processedCardIds,
              message.remainingTodayCount,
              message.config
            );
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
  } else if (window.location.href.startsWith(LINKEDIN_URLS.MESSAGING)) {
    startInboxObserver(() => isScanning);
    void chrome.runtime.sendMessage({ type: 'CONTENT_READY' } satisfies ExtensionMessage);
  }
}
