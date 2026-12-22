import { isValidProposalRecipientName } from '@bluechip-automations/shared';
import { sleep } from '../../shared/timing.js';
import { findVisibleElement, isElementVisible } from './editor.helper.js';
import { PROPOSAL_SELECTORS } from './proposal.selectors.js';

const SUBMIT_CTA_WORDS = ['send proposal', 'submit proposal', 'send', 'submit', 'confirm', 'continue'];
const CANCEL_CTA_PATTERN = /cancel|close|discard|dismiss/;

export async function waitForProposalDialog(timeoutMs = 5500): Promise<HTMLElement | null> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const dialog = findVisibleElement(PROPOSAL_SELECTORS.dialogs);
    if (dialog) return dialog;
    await sleep(250);
  }
  return null;
}

export function findProposalDialogEditor(dialog: HTMLElement): HTMLElement | null {
  return (
    findVisibleElement(PROPOSAL_SELECTORS.modalEditors, dialog) ??
    findVisibleElement(PROPOSAL_SELECTORS.modalEditors, document)
  );
}

/**
 * Extracts and validates the recipient's name from inside the active Service Marketplace dialog
 * using the layered strategies from the original Step 7 script, scoped cleanly to `dialog`.
 */
export function detectRecipientNameFromDialog(
  dialog: HTMLElement,
  senderName: string
): string | null {
  const validate = (raw: string | null | undefined, allowSingleWord = false): string | null => {
    const cleaned = cleanRawCandidateText(raw);
    if (!cleaned) return null;
    return isValidProposalRecipientName(cleaned, { allowSingleWord, senderName }) ? cleaned : null;
  };

  // Strategy 1: Timestamp line ("FirstName LastName · Xh ago").
  for (const el of Array.from(dialog.querySelectorAll<HTMLElement>('*'))) {
    const text = (el.innerText || el.textContent || '').trim();
    const match = text.match(/([A-Z][A-Za-zÀ-ÿ]*(?:\s+[A-Z][A-Za-zÀ-ÿ'.-]*){1,2})\s*·\s*(\d+[hdw]\s*ago|now)/);
    const valid = validate(match?.[1]);
    if (valid) return valid;
  }

  // Strategy 2: Creator data-test attributes on detail links.
  for (const sel of [PROPOSAL_SELECTORS.creatorTitleLink, PROPOSAL_SELECTORS.creatorProfileImageLink]) {
    const el = dialog.querySelector<HTMLElement>(sel);
    const valid = validate(el?.getAttribute('title') || el?.innerText);
    if (valid) return valid;
  }

  // Strategy 3: /in/ profile anchors inside dialog.
  for (const link of Array.from(dialog.querySelectorAll<HTMLElement>(PROPOSAL_SELECTORS.profileLinks))) {
    const valid = validate(link.innerText) ?? validate(link.getAttribute('title'));
    if (valid) return valid;
  }

  // Strategy 4: Headings (h2, h3, h4).
  for (const heading of Array.from(dialog.querySelectorAll<HTMLElement>(PROPOSAL_SELECTORS.headings))) {
    const valid = validate(heading.innerText);
    if (valid) return valid;
  }

  // Strategy 5: Visible text tree walk for normal, ALL-CAPS, or initial-prefixed names.
  return scanDialogTextNodesForName(dialog, senderName);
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

export async function clickProposalSubmitButton(dialog: HTMLElement): Promise<boolean> {
  const clickedFirst = clickUsableSubmitControl(dialog) || clickUsableSubmitControl(document.body);
  if (clickedFirst && (await waitForSubmissionConfirmed())) {
    return true;
  }

  await sleep(500);
  if (clickUsableSubmitControl(dialog) && (await waitForSubmissionConfirmed())) {
    return true;
  }

  return false;
}

export async function closeProposalDialog(dialog: HTMLElement | null): Promise<void> {
  const dismissBtn = dialog ? findVisibleElement(PROPOSAL_SELECTORS.dismissModalButtons, dialog) : null;
  if (dismissBtn) {
    dismissBtn.click();
    await sleep(400);
  }

  if (findVisibleElement(PROPOSAL_SELECTORS.dialogs)) {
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
      if (!txt || SUBMIT_CTA_WORDS.some((word) => txt.includes(word))) {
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

  const txt = (el.innerText || el.textContent || '').toLowerCase().trim();
  return !CANCEL_CTA_PATTERN.test(txt);
}

async function waitForSubmissionConfirmed(timeoutMs = 4500): Promise<boolean> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const dialogStillVisible = findVisibleElement(PROPOSAL_SELECTORS.dialogs);
    const toastVisible = document.querySelector<HTMLElement>(PROPOSAL_SELECTORS.toast);
    if (!dialogStillVisible || (toastVisible && isElementVisible(toastVisible))) {
      return true;
    }
    await sleep(250);
  }
  return false;
}

function cleanRawCandidateText(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const line = raw.split('\n')[0]?.trim() ?? '';
  const cleaned = line
    .replace(/^(Hi|Hello|Dear|Greetings?|Hey|To)[,:\s]*/i, '')
    .replace(/[,;:.!?]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 2 && cleaned.length <= 80 ? cleaned : null;
}
