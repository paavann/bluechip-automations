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
    'a[download], a[href*=".pdf" i], a[href*=".docx" i], button[aria-label*="download" i]',
  composerInputs: [
    'div[role="textbox"][contenteditable="true"]',
    '.msg-form__contenteditable',
    '[class*="msg-form__contenteditable"]',
    'div.msg-form__msg-content-container div[contenteditable="true"]'
  ],
  sendButtons: [
    'button.msg-form__send-button:not([disabled])',
    'button[data-test-msg-send-button]:not([disabled])',
    'button[type="submit"]:not([disabled])',
    'button[aria-label*="Send" i]:not([disabled])'
  ]
} as const;
