import { LINKEDIN_URLS, isValidProposalRecipientName } from '@bluechip-automations/shared';
import { sleep } from '../../shared/timing.js';
import { findVisibleElement, isElementVisible } from './editor.helper.js';
import { PROPOSAL_SELECTORS } from './proposal.selectors.js';

const SUBMIT_CTA_WORDS = ['send proposal', 'submit proposal', 'send', 'submit', 'confirm', 'continue'];
const CANCEL_CTA_PATTERN = /cancel|close|discard|dismiss/;
const EXCLUDED_DIALOG_ANCESTOR_SELECTOR =
  '.msg-overlay-list-bubble, .msg-overlay-container, aside, nav, header';
const TIMESTAMP_NAME_LINE_PATTERN =
  /^\s*([^\n·•]{2,60}?)\s*[·•]\s*(?:\d+\s*(?:s|m|h|d|w|mo|yr)s?\s*ago|just\s*now|now)\b/i;
const INLINE_TIMESTAMP_NAME_PATTERN =
  /([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'.-]*(?:\s+[A-Za-zÀ-ÿ'.-]+){0,3})\s*[·•]\s*(?:\d+\s*(?:s|m|h|d|w|mo|yr)s?\s*ago|just\s*now|now)\b/i;

export async function waitForProposalDialog(timeoutMs = 5500): Promise<HTMLElement | null> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const dialog = findVisibleProposalDialog();
    if (dialog) return dialog;
    await sleep(250);
  }
  return null;
}

function findVisibleProposalDialog(): HTMLElement | null {
  for (const selector of PROPOSAL_SELECTORS.dialogs) {
    const matches = Array.from(document.querySelectorAll<HTMLElement>(selector));
    for (const el of matches) {
      if (!isElementVisible(el)) continue;
      if (el.closest(EXCLUDED_DIALOG_ANCESTOR_SELECTOR)) continue;
      return el;
    }
  }
  return null;
}

export function findProposalDialogEditor(dialog: HTMLElement): HTMLElement | null {
  return findVisibleElement(PROPOSAL_SELECTORS.modalEditors, dialog);
}

export async function waitForProposalDialogEditor(
  dialog: HTMLElement,
  timeoutMs = 3000
): Promise<HTMLElement | null> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const editor = findProposalDialogEditor(dialog);
    if (editor) return editor;
    if (!dialog.isConnected || !isElementVisible(dialog)) return null;
    await sleep(250);
  }
  return null;
}

export async function waitForRecipientName(
  dialog: HTMLElement,
  cardEl: HTMLElement,
  senderName: string,
  timeoutMs = 2500
): Promise<string | null> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const fromDialog = detectRecipientNameFromDialog(dialog, senderName);
    if (fromDialog) return fromDialog;
    if (!dialog.isConnected || !isElementVisible(dialog)) break;
    await sleep(250);
  }
  return detectRecipientNameFromDialog(cardEl, senderName);
}

/**
 * Extracts and validates the requester's name from a Service Marketplace dialog or card
 * across LinkedIn DOM variants (timestamp line, creator links, /in/ links, headings, text nodes).
 */
export function detectRecipientNameFromDialog(
  root: HTMLElement,
  senderName: string
): string | null {
  const validate = (raw: string | null | undefined, allowSingleWord = false): string | null => {
    const cleaned = cleanRawCandidateText(raw);
    if (!cleaned) return null;
    return isValidProposalRecipientName(cleaned, { allowSingleWord, senderName }) ? cleaned : null;
  };

  // Strategy 1: Timestamp line ("FirstName LastName · Xm/Xh/Xd ago").
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
    const rawText = el.innerText || el.textContent || '';
    if (!rawText.includes('ago') && !rawText.includes('now')) continue;
    for (const line of rawText.split('\n')) {
      const lineMatch =
        line.match(TIMESTAMP_NAME_LINE_PATTERN) ?? line.match(INLINE_TIMESTAMP_NAME_PATTERN);
      const valid = validate(lineMatch?.[1], true);
      if (valid) return valid;
    }
  }

  // Strategy 2: Creator data-test attributes on detail links.
  for (const sel of [PROPOSAL_SELECTORS.creatorTitleLink, PROPOSAL_SELECTORS.creatorProfileImageLink]) {
    const el = root.querySelector<HTMLElement>(sel);
    const imgAlt = el?.querySelector<HTMLImageElement>('img')?.getAttribute('alt');
    const valid =
      validate(el?.getAttribute('title'), true) ??
      validate(el?.getAttribute('aria-label'), true) ??
      validate(el?.innerText, true) ??
      validate(imgAlt, true);
    if (valid) return valid;
  }

  // Strategy 3: /in/ profile anchors inside root.
  for (const link of Array.from(root.querySelectorAll<HTMLElement>(PROPOSAL_SELECTORS.profileLinks))) {
    const imgAlt = link.querySelector<HTMLImageElement>('img')?.getAttribute('alt');
    const valid =
      validate(link.innerText, true) ??
      validate(link.getAttribute('title'), true) ??
      validate(link.getAttribute('aria-label'), true) ??
      validate(imgAlt, true);
    if (valid) return valid;
  }

  // Strategy 4: Headings (h2, h3, h4).
  for (const heading of Array.from(root.querySelectorAll<HTMLElement>(PROPOSAL_SELECTORS.headings))) {
    const valid = validate(heading.innerText);
    if (valid) return valid;
  }

  // Strategy 5: Visible text tree walk for normal, ALL-CAPS, or initial-prefixed names.
  return scanDialogTextNodesForName(root, senderName);
}

function scanDialogTextNodesForName(dialog: HTMLElement, senderName: string): string | null {
  const patterns = [
    /\b([A-Z][a-zÀ-ÿ'-]+(?:\s+[A-Z][a-zÀ-ÿ'-]+){1,2})\b/,
    /\b([A-Z]{2,}(?:\s+[A-Z]{1,}[A-Z.]*){1,2})\b/,
    /\b([A-Z]{1,2}(?:\s+[A-Z][a-zÀ-ÿ'-]+){1,2})\b/
  ];

  const walker = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const text = (node.textContent ?? '').trim();
    if (text.length < 3 || text.length > 100) continue;

    const parent = node.parentElement;
    if (!parent || parent.tagName === 'BUTTON' || !isElementVisible(parent)) continue;

    for (const pattern of patterns) {
      const match = text.match(pattern);
      const candidate = cleanRawCandidateText(match?.[1]);
      if (candidate && isValidProposalRecipientName(candidate, { senderName })) {
        return candidate;
      }
    }
  }
  return null;
}

export async function clickProposalSubmitButton(
  dialog: HTMLElement,
  initialUrl = window.location.href
): Promise<boolean> {
  const clickedFirst = clickUsableSubmitControl(dialog);
  if (clickedFirst && (await waitForSubmissionConfirmed(dialog, initialUrl))) {
    return true;
  }

  if (didRedirectAfterSubmit(initialUrl)) {
    return true;
  }

  if (!dialog.isConnected || !isElementVisible(dialog)) {
    return clickedFirst;
  }

  await sleep(500);
  if (clickUsableSubmitControl(dialog) && (await waitForSubmissionConfirmed(dialog, initialUrl))) {
    return true;
  }

  return false;
}

export async function closeProposalDialog(dialog: HTMLElement | null): Promise<void> {
  if (!isServiceMarketplaceRequestsUrl(window.location.href)) return;
  if (!dialog || !dialog.isConnected || !isElementVisible(dialog)) return;

  const dismissBtn = findVisibleElement(PROPOSAL_SELECTORS.dismissModalButtons, dialog);
  if (dismissBtn) {
    dismissBtn.click();
    await sleep(400);
  }

  if (dialog.isConnected && isElementVisible(dialog)) {
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })
    );
    await sleep(400);
  }
}

function clickUsableSubmitControl(root: HTMLElement): boolean {
  const acceptBtn = root.querySelector<HTMLElement>(PROPOSAL_SELECTORS.acceptButton);
  if (acceptBtn && isSubmitControlUsable(acceptBtn)) {
    acceptBtn.click();
    return true;
  }

  for (const selector of PROPOSAL_SELECTORS.submitButtons) {
    const candidates = Array.from(root.querySelectorAll<HTMLElement>(selector));
    for (const btn of candidates) {
      if (!isSubmitControlUsable(btn)) continue;
      const txt = (btn.innerText || btn.textContent || '').toLowerCase().trim();
      const aria = (btn.getAttribute('aria-label') || '').toLowerCase().trim();
      const combined = `${txt} ${aria}`.trim();
      if (combined.length > 0 && SUBMIT_CTA_WORDS.some((word) => combined.includes(word))) {
        btn.click();
        return true;
      }
    }
  }

  return false;
}

function isSubmitControlUsable(el: HTMLElement): boolean {
  if (!isElementVisible(el)) return false;
  if (el instanceof HTMLButtonElement && el.disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('disabled')) return false;
  if (el.matches('.artdeco-modal__dismiss, [data-test-modal-close-btn]')) return false;

  const txt = (el.innerText || el.textContent || '').toLowerCase().trim();
  const aria = (el.getAttribute('aria-label') || '').toLowerCase().trim();
  return !CANCEL_CTA_PATTERN.test(txt) && !CANCEL_CTA_PATTERN.test(aria);
}

async function waitForSubmissionConfirmed(
  dialog: HTMLElement,
  initialUrl: string,
  timeoutMs = 6000
): Promise<boolean> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (didRedirectAfterSubmit(initialUrl)) {
      return true;
    }

    const dialogClosed = !dialog.isConnected || !isElementVisible(dialog);
    const toastVisible = document.querySelector<HTMLElement>(PROPOSAL_SELECTORS.toast);
    if (dialogClosed || (toastVisible && isElementVisible(toastVisible))) {
      return true;
    }
    await sleep(250);
  }
  return false;
}

export function isServiceMarketplaceRequestsUrl(url: string): boolean {
  return url.includes('/service-marketplace/provider/requests');
}

export function didRedirectAfterSubmit(
  initialUrl: string,
  currentUrl = window.location.href
): boolean {
  if (LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(currentUrl)) return false;
  const normalizedCurrent = currentUrl.split('#')[0]?.replace(/\/+$/, '') ?? currentUrl;
  const normalizedInitial = initialUrl.split('#')[0]?.replace(/\/+$/, '') ?? initialUrl;
  if (normalizedCurrent === normalizedInitial) return false;

  return (
    currentUrl.includes('/messaging/thread/') ||
    currentUrl.includes('fsd_marketplaceProjectProposal') ||
    currentUrl.includes('/service-marketplace/projects/') ||
    !isServiceMarketplaceRequestsUrl(currentUrl)
  );
}

function cleanRawCandidateText(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const line = raw.split('\n')[0]?.trim() ?? '';
  const withoutViewProfile = line.replace(/^View\s+(.+?)(?:['’]s\s+profile)$/i, '$1');
  const cleaned = withoutViewProfile
    .replace(/^(Hi|Hello|Dear|Greetings?|Hey|To)[,:\s]*/i, '')
    .replace(/[,;:.!?]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 2 && cleaned.length <= 80 ? cleaned : null;
}
