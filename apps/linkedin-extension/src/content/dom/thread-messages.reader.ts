import { LINKEDIN_SELECTORS } from './selectors.js';

export interface ActiveThreadMessagesInspection {
  lastAttachmentIndex: number;
  hasSelfReplyAfterLastAttachment: boolean;
  hasEmailNotificationAlreadySent: boolean;
}

const MESSAGE_EVENT_SELECTORS =
  '.msg-s-event-listitem, .msg-s-message-list__event, [data-event-urn], .msg-s-message-group';

const GROUP_HEADER_SELECTORS =
  '.msg-s-message-group__name, .msg-s-message-group__profile-link, .msg-s-message-group__meta';

const EMAIL_NOTIFICATION_PATTERNS = [
  'shared a detailed mail',
  'shared a detailed email',
  'detailed review to your email',
  'sent an email',
  'sent you an email',
  'check your email',
  'check your inbox',
  'check your spam',
  'reviewed your resume and sent'
] as const;

export function getActiveThreadMessageNodes(): HTMLElement[] {
  const scopeRoot: ParentNode =
    document.querySelector(LINKEDIN_SELECTORS.activeThreadPane) ?? document;
  return Array.from(scopeRoot.querySelectorAll<HTMLElement>(MESSAGE_EVENT_SELECTORS));
}

export function isSelfSentMessageNode(
  node: HTMLElement,
  normalizedSenderName: string
): boolean {
  const text = (node.innerText || node.textContent || '').trim();
  if (text.includes('You:') || text.includes('Via Services Page')) {
    return true;
  }

  if (node.classList.contains('msg-s-event-listitem--self')) {
    return true;
  }

  if (normalizedSenderName.length >= 2) {
    if (text.toLowerCase().includes(normalizedSenderName)) {
      return true;
    }

    const groupEl = node.closest<HTMLElement>('.msg-s-message-group');
    const headerText = (groupEl?.querySelector(GROUP_HEADER_SELECTORS)?.textContent ?? '')
      .trim()
      .toLowerCase();
    if (headerText.includes(normalizedSenderName)) {
      return true;
    }
  }

  return false;
}

export function looksLikeResumeAttachmentNode(node: HTMLElement): boolean {
  if (
    node.querySelector(LINKEDIN_SELECTORS.primaryAttachmentButton) ||
    node.querySelector(LINKEDIN_SELECTORS.attachmentFilename) ||
    node.querySelector(LINKEDIN_SELECTORS.fallbackAttachmentTriggers)
  ) {
    return true;
  }

  const text = (node.innerText || node.textContent || '').trim();
  return looksLikeResumeAttachmentText(text);
}

export function looksLikeResumeAttachmentText(text: string): boolean {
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

export function hasEmailNotificationPhrasing(text: string): boolean {
  const lower = text.toLowerCase().replace(/\s+/g, ' ');
  return EMAIL_NOTIFICATION_PATTERNS.some((phrase) => lower.includes(phrase));
}

export function inspectActiveThreadMessages(
  senderName: string
): ActiveThreadMessagesInspection {
  const normalizedSender = senderName.trim().toLowerCase();
  const nodes = getActiveThreadMessageNodes();

  let lastAttachmentIndex = -1;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node) continue;
    if (looksLikeResumeAttachmentNode(node)) {
      lastAttachmentIndex = i;
    }
  }

  let hasSelfReplyAfterLastAttachment = false;
  let hasEmailNotificationAlreadySent = false;
  const startIndex = lastAttachmentIndex >= 0 ? lastAttachmentIndex + 1 : 0;

  for (let i = startIndex; i < nodes.length; i++) {
    const node = nodes[i];
    if (!node) continue;

    const text = (node.innerText || node.textContent || '').trim();
    if (text.length < 5) continue;
    if (looksLikeResumeAttachmentNode(node)) continue;
    if (!isSelfSentMessageNode(node, normalizedSender)) continue;

    if (hasEmailNotificationPhrasing(text)) {
      hasEmailNotificationAlreadySent = true;
    }
    if (lastAttachmentIndex >= 0 && !text.includes('Via Services Page')) {
      hasSelfReplyAfterLastAttachment = true;
    }
  }

  return {
    lastAttachmentIndex,
    hasSelfReplyAfterLastAttachment,
    hasEmailNotificationAlreadySent
  };
}
