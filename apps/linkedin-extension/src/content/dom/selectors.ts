export const LINKEDIN_SELECTORS = {
  threadList: '.msg-conversations-container__conversations-list, ul[class*="conversations-list"]',
  threadItem: 'li.msg-conversation-listitem, li[class*="msg-conversation"]',
  participantNames: [
    'h3.msg-conversation-listitem__participant-names',
    '.msg-conversation-listitem__participant-names',
    'h3 span',
    'h4 span',
    '[class*="participant-name"]'
  ],
  threadLink: 'a[href*="/messaging/thread/"]',
  unreadBadge:
    '.msg-conversation-card__unread-count, [class*="unread-count"], [data-test-unread-badge]',
  unreadAriaLabel: '[aria-label*="unread" i]',
  primaryAttachmentButton: '.msg-s-event-listitem__download-attachment-button',
  attachmentFilename: '.ui-attachment__filename',
  fallbackAttachmentTriggers:
    'a[download], a[href*=".pdf" i], a[href*=".docx" i], button[aria-label*="download" i]'
} as const;
