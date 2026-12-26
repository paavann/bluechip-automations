import {
  isFollowupAlreadySentText,
  isProposalSentMessageText
} from '@bluechip-automations/shared';
import { sleep } from '../../shared/timing.js';
import { findAttachmentsInActiveThread } from './attachment.reader.js';
import { LINKEDIN_SELECTORS } from './selectors.js';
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

export interface ThreadResumePresenceCheck {
  hasResume: boolean;
  hasProposal: boolean;
}

/**
 * Checks whether the active thread pane contains a resume attachment (scrolling up once
 * if nothing is immediately visible near the bottom of the thread), plus whether it holds a proposal.
 */
export async function verifyActiveThreadHasResume(
  senderName: string
): Promise<ThreadResumePresenceCheck> {
  const initial = inspectCurrentDomForResumeAndProposal(senderName);
  if (initial.hasResume) return initial;

  const msgList = document.querySelector<HTMLElement>(LINKEDIN_SELECTORS.messageList);
  if (!msgList) return initial;

  const previousTop = msgList.scrollTop;
  let foundResume = false;
  let foundProposal: boolean = initial.hasProposal;

  try {
    if (msgList.scrollHeight > msgList.clientHeight) {
      msgList.scrollTop = 0;
      await sleep(500);
      const topCheck = inspectCurrentDomForResumeAndProposal(senderName);
      foundResume = foundResume || topCheck.hasResume;
      foundProposal = foundProposal || topCheck.hasProposal;

      if (!foundResume && msgList.scrollHeight > msgList.clientHeight * 1.6) {
        msgList.scrollTop = Math.floor(msgList.scrollHeight / 2);
        await sleep(350);
        const midCheck = inspectCurrentDomForResumeAndProposal(senderName);
        foundResume = foundResume || midCheck.hasResume;
        foundProposal = foundProposal || midCheck.hasProposal;
      }
    }
  } finally {
    msgList.scrollTop = Math.max(previousTop, msgList.scrollHeight);
    await sleep(250);
  }

  return {
    hasResume: foundResume,
    hasProposal: foundProposal
  };
}

function inspectCurrentDomForResumeAndProposal(senderName: string): ThreadResumePresenceCheck {
  const attachments = findAttachmentsInActiveThread();
  const normalizedSender = senderName.trim().toLowerCase();
  const eventNodes = getActiveThreadMessageNodes();

  let hasIncomingResumeText = false;
  let hasProposal = false;

  for (const node of eventNodes) {
    const text = (node.innerText || node.textContent || '').trim();
    if (text.length < 5) continue;

    const isSentBySelf =
      isSelfSentMessageNode(node, normalizedSender) ||
      node.classList.contains('msg-s-event-listitem--message');

    if (isSentBySelf) {
      if (isProposalSentMessageText(text)) hasProposal = true;
    } else if (looksLikeResumeAttachmentText(text)) {
      hasIncomingResumeText = true;
    }
  }

  return {
    hasResume: attachments.length > 0 || hasIncomingResumeText,
    hasProposal
  };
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
