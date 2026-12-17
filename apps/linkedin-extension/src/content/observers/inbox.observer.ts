import type { ExtensionMessage } from '../../shared/types.js';
import { LINKEDIN_SELECTORS } from '../dom/selectors.js';

export function startInboxObserver(shouldIgnoreMutations: () => boolean): void {
  const attach = (): boolean => {
    const listEl = document.querySelector(LINKEDIN_SELECTORS.threadList);
    if (!listEl) return false;

    const observer = new MutationObserver(() => {
      if (shouldIgnoreMutations()) return;
      void chrome.runtime
        .sendMessage({ type: 'CONVERSATION_LIST_ACTIVITY' } satisfies ExtensionMessage)
        .catch(() => undefined);
    });

    observer.observe(listEl, { childList: true, subtree: true });
    return true;
  };

  if (attach()) return;

  // LinkedIn mounts the conversation list asynchronously after document_idle.
  const retryTimer = window.setInterval(() => {
    if (attach()) {
      window.clearInterval(retryTimer);
    }
  }, 1500);
}
