import {
  isFollowupAlreadySentText,
  isProposalSentMessageText
} from '@bluechip-automations/shared';
import { sleep } from '../../shared/timing.js';
import { findAttachmentsInActiveThread } from './attachment.reader.js';
import { LINKEDIN_SELECTORS } from './selectors.js';

export interface ThreadFollowupInspection {
  hasResume: boolean;
  hasProposal: boolean;
  followupAlreadySent: boolean;
}

const MESSAGE_EVENT_SELECTORS =
  '.msg-s-event-listitem, .msg-s-message-list__event, [data-event-urn], .msg-s-message-group';

export function inspectActiveThreadForFollowup(
  configuredFollowup: string,
  senderName: string
): ThreadFollowupInspection {
  const attachments = findAttachmentsInActiveThread();
  const scopeRoot: ParentNode =
    document.querySelector(LINKEDIN_SELECTORS.activeThreadPane) ?? document;

  const normalizedSender = senderName.trim().toLowerCase();
  const eventNodes = Array.from(scopeRoot.querySelectorAll<HTMLElement>(MESSAGE_EVENT_SELECTORS));

  let hasIncomingResumeText = false;
  let hasProposal = false;
  let followupAlreadySent = false;

  for (const node of eventNodes) {
    const text = (node.innerText || node.textContent || '').trim();
    if (text.length < 5) continue;

    const isSentBySelf =
      text.includes('You:') ||
      text.includes('Via Services Page') ||
      (normalizedSender.length >= 2 && text.toLowerCase().includes(normalizedSender)) ||
      node.classList.contains('msg-s-event-listitem--message');

    if (isSentBySelf) {
      if (isProposalSentMessageText(text)) hasProposal = true;
      if (isFollowupAlreadySentText(text, configuredFollowup)) followupAlreadySent = true;
    } else if (looksLikeResumeAttachmentText(text)) {
      hasIncomingResumeText = true;
    }
  }

  return {
    hasResume: attachments.length > 0 || hasIncomingResumeText,
    hasProposal,
    followupAlreadySent
  };
}

/**
 * If the Messaging inbox currently has the "Unread" pill active, toggle it off temporarily
 * so Step 8 can find read "Via Services Page" threads, and return a cleanup callback to restore it.
 */
export async function temporarilyClearUnreadFilter(): Promise<(() => Promise<void>) | null> {
  const filterButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('button[aria-pressed="true"]')
  );
  const activeUnreadBtn = filterButtons.find((btn) =>
    /^unread$/i.test((btn.innerText || btn.textContent || '').trim())
  );

  if (!activeUnreadBtn) return null;

  activeUnreadBtn.click();
  await sleep(1200);

  return async () => {
    const btnStillInDom = document.body.contains(activeUnreadBtn)
      ? activeUnreadBtn
      : Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
          /^unread$/i.test((b.innerText || b.textContent || '').trim())
        );

    if (btnStillInDom && btnStillInDom.getAttribute('aria-pressed') !== 'true') {
      btnStillInDom.click();
      await sleep(700);
    }
  };
}

function looksLikeResumeAttachmentText(text: string): boolean {
  const lower = text.toLowerCase();
  const hasFileExt = /\.(pdf|doc|docx)\b/i.test(lower);
  const hasFileSize = /\d+\s*(kb|mb|bytes)/i.test(lower);
  const hasDownloadHint = /download/i.test(lower);
  const hasResumeWord = /\b(resume|cv|curriculum)\b/i.test(lower);
  const hasAttachHint = /attach|send|file|document/i.test(lower);

  return (
    (hasFileExt && hasFileSize) ||
    (hasResumeWord && (hasFileExt || hasDownloadHint)) ||
    (hasAttachHint && hasFileExt)
  );
}
