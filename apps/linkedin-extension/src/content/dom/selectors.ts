export const LINKEDIN_SELECTORS = {
  threadList: '.msg-conversations-container__conversations-list, ul[class*="conversations-list"]',
  threadItem: 'li.msg-conversation-listitem, li[class*="msg-conversation"]',
  threadClickTarget:
    '.msg-conversation-listitem__link, .msg-conversations-container__convo-item-link, a[href*="/messaging/thread/"]',
  activeThreadHeader:
    '.msg-entity-lockup__entity-title, .msg-thread__link-to-profile, h2.msg-overlay-bubble-header__title, .msg-title-bar__title',
  activeThreadHeaders: [
    '.msg-thread .msg-entity-lockup__entity-title',
    '.msg-thread__link-to-profile h2',
    '.msg-thread__link-to-profile .msg-entity-lockup__entity-title',
    'main .msg-entity-lockup__entity-title',
    '.msg-thread__link-to-profile',
    '.msg-title-bar__title'
  ],
  messageList: '.msg-s-message-list__list',
  participantNames: [
    'h3.msg-conversation-listitem__participant-names',
    '.msg-conversation-listitem__participant-names',
    'h3 span',
    'h4 span',
    '[class*="participant-name"]'
  ],
  threadLink: 'a[href*="/messaging/thread/"]',
  threadTimestamp:
    'time.msg-conversation-listitem__time-stamp, .msg-conversation-card__time-stamp, time',
  threadSnippet:
    '.msg-conversation-card__message-snippet, .msg-conversation-listitem__message-snippet, p[class*="message-snippet"]',
  unreadContainer:
    '.msg-conversation-card__convo-item-container--unread, .msg-conversation-card__message-snippet--unread, [class*="--unread"]',
  unreadBadge:
    '.msg-conversation-card__unread-count, .artdeco-notification-badge--new, [class*="unread-count"], [data-test-unread-badge]',
  unreadAriaLabel: '[aria-label*="unread" i]',
  activeThreadPane: '.msg-thread, main .msg-s-message-list__list',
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
  ],
  messageSearchInputs: [
    'main input[placeholder*="Search messages" i]',
    'main input[aria-label*="Search messages" i]',
    '#search-conversations',
    'main input[name="searchTerm"]'
  ],
  messageSearchClearButtons: [
    'main button[aria-label*="Clear" i]',
    'button[aria-label*="Clear search" i]',
    '.msg-search-form__clear-button'
  ]
} as const;
