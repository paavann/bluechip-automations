import type { ExtensionMessage } from '../../shared/types.js';
import { LINKEDIN_SELECTORS } from '../dom/selectors.js';

const ACTIVITY_THROTTLE_MS = 60_000;
const POST_SCAN_COOLDOWN_MS = 15_000;

export function startInboxObserver(shouldIgnoreMutations: () => boolean): void {
  let lastSentAt = 0;
  let ignoreUntil = 0;

  const attach = (): boolean => {
    if (!chrome.runtime?.id) return true;

    const listEl = document.querySelector(LINKEDIN_SELECTORS.threadList);
    if (!listEl) return false;

    const observer = new MutationObserver(() => {
      if (!chrome.runtime?.id) {
        observer.disconnect();
        return;
      }

      const now = Date.now();
      if (shouldIgnoreMutations()) {
        ignoreUntil = now + POST_SCAN_COOLDOWN_MS;
        return;
      }
      if (now < ignoreUntil || now - lastSentAt < ACTIVITY_THROTTLE_MS) {
        return;
      }

      lastSentAt = now;
      try {
        void chrome.runtime
          .sendMessage({ type: 'CONVERSATION_LIST_ACTIVITY' } satisfies ExtensionMessage)
          .catch(() => undefined);
      } catch {
        // Old content script context was invalidated after extension reload.
        observer.disconnect();
      }
    });

    observer.observe(listEl, { childList: true, subtree: true });
    return true;
  };

  if (attach()) return;

  // LinkedIn mounts the conversation list asynchronously after document_idle.
  const retryTimer = window.setInterval(() => {
    if (!chrome.runtime?.id || attach()) {
      window.clearInterval(retryTimer);
    }
  }, 1500);
}
