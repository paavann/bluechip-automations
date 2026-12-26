export const PROPOSAL_SELECTORS = {
  cardContainer:
    '[data-view-name="service-marketplace-request-card"], .service-request-card, .provider-request-card, .requests-list-item, li, section[class*="request"], div[class*="request"], div[class*="card"]',
  ctaPhrases: ['submit proposal', 'send proposal'],
  loadMoreButtons: [
    'button[aria-label*="more" i]',
    'button[aria-label*="load" i]',
    '.scaffold-finite-scroll__load-button'
  ],
  dialogs: [
    '.artdeco-modal[role="dialog"]',
    '.artdeco-modal',
    '[role="dialog"][aria-modal="true"]',
    '[role="dialog"]',
    'div[class*="modal"]',
    'div[class*="dialog"]'
  ],
  creatorTitleLink: 'a[data-test-service-requests-detail__creator-title-link]',
  creatorProfileImageLink: 'a[data-test-service-requests-detail__creator-profile-image-link]',
  profileLinks: 'a[href*="/in/"]',
  headings: 'h2, h3, h4',
  modalEditors: [
    'textarea[aria-label*="proposal" i]',
    'textarea[placeholder*="client" i]',
    'textarea.artdeco-text-input--textarea',
    'textarea[id*="multiline"]',
    'textarea',
    'div[contenteditable="true"]',
    '[role="textbox"][contenteditable="true"]'
  ],
  acceptButton: 'button[data-test-service-request-details__accept]',
  submitButtons: [
    'button[data-test-service-request-details__accept]',
    'button[data-test*="send"]:not([disabled])',
    'button[data-test*="submit"]:not([disabled])',
    'button[type="submit"]:not([disabled])',
    'button[aria-label*="Send proposal" i]:not([disabled])',
    'button[aria-label*="Submit" i]:not([disabled])',
    'button[aria-label*="Send" i]:not([disabled])',
    '.artdeco-modal footer .artdeco-button--primary:not([disabled])',
    'button.artdeco-button--primary:not([disabled])'
  ],
  toast: '.artdeco-toast-item, .artdeco-toast',
  dismissModalButtons: [
    'button[aria-label*="Dismiss" i]',
    'button[aria-label*="Close" i]',
    '.artdeco-modal__dismiss'
  ]
} as const;
