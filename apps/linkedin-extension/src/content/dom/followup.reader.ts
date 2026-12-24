import {
  isFollowupAlreadySentText,
  isProposalSentMessageText
} from '@bluechip-automations/shared';
import { sleep } from '../../shared/timing.js';
import { findAttachmentsInActiveThread } from './attachment.reader.js';
import {
  getActiveThreadMessageNodes,
  isSelfSentMessageNode,
  looksLikeResumeAttachmentText
} from './thread-messages.reader.js';

export interface ThreadFollowupInspection {
  hasResume: boolean;
  hasProposal: boolean;
  followupAlreadySent: boolean;
}

export function inspectActiveThreadForFollowup(
  configuredFollowup: string,
  senderName: string
): ThreadFollowupInspection {
  const attachments = findAttachmentsInActiveThread();
  const normalizedSender = senderName.trim().toLowerCase();
  const eventNodes = getActiveThreadMessageNodes();

  let hasIncomingResumeText = false;
  let hasProposal = false;
  let followupAlreadySent = false;

  for (const node of eventNodes) {
    const text = (node.innerText || node.textContent || '').trim();
    if (text.length < 5) continue;

    const isSentBySelf =
      isSelfSentMessageNode(node, normalizedSender) ||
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
 * so scans/backfills can inspect read threads, and return a cleanup callback to restore it.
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
