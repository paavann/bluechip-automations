import { sleep } from '../../shared/timing.js';
import { isElementVisible } from './editor.helper.js';
import { PROPOSAL_SELECTORS } from './proposal.selectors.js';

export interface ProposalCardEntry {
  cardId: string;
  cardEl: HTMLElement;
  ctaEl: HTMLElement;
}

export async function waitForProposalCardsReady(timeoutMs = 10_000): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (findProposalCardEntries().length > 0) {
      await sleep(500);
      return;
    }
    await sleep(400);
  }
}

export function findProposalCardEntries(): ProposalCardEntry[] {
  const entries: ProposalCardEntry[] = [];
  const seenCards = new Set<HTMLElement>();
  const buttons = Array.from(document.querySelectorAll<HTMLElement>('button, a'));

  for (const btn of buttons) {
    if (!isElementVisible(btn)) continue;

    const text = (btn.innerText || btn.textContent || '').toLowerCase().trim();
    const matchesCta =
      PROPOSAL_SELECTORS.ctaPhrases.some((phrase) => text.includes(phrase)) || text === 'submit';
    if (!matchesCta) continue;

    // Walk up to the nearest individual request card so an outer wrapper never collides.
    const cardEl = btn.closest<HTMLElement>(PROPOSAL_SELECTORS.cardContainer);
    if (!cardEl || seenCards.has(cardEl)) continue;

    seenCards.add(cardEl);
    entries.push({
      cardId: extractProposalCardId(cardEl),
      cardEl,
      ctaEl: btn
    });
  }

  return entries;
}

export function extractProposalCardId(cardEl: HTMLElement): string {
  const attrId =
    cardEl.getAttribute('data-id') ||
    cardEl.getAttribute('data-urn') ||
    cardEl.getAttribute('data-entity-urn') ||
    cardEl.id;
  if (attrId?.trim()) {
    return `attr-${attrId.trim()}`;
  }

  const linkSelectors = [
    'a[href*="/service-marketplace/"]',
    'a[href*="/in/"]',
    'a[href*="/profile/"]',
    'a[href]'
  ];
  for (const selector of linkSelectors) {
    const link = cardEl.querySelector<HTMLAnchorElement>(selector);
    const href = link?.getAttribute('href')?.trim();
    if (href) {
      return `href-${href.slice(0, 140)}`;
    }
  }

  const snippet = Array.from(cardEl.querySelectorAll<HTMLElement>('span, div, p, h3, h4'))
    .map((el) => (el.innerText || '').trim())
    .filter((t) => t.length > 5 && !/submit proposal|send proposal|no thanks/i.test(t))
    .slice(0, 3)
    .join('-')
    .replace(/\s+/g, '_')
    .slice(0, 100);

  if (snippet) {
    return `content-${snippet}`;
  }

  return `fallback-${cardEl.textContent?.trim().slice(0, 60).replace(/\s+/g, '_') || 'card'}`;
}

export async function loadMoreProposalCards(): Promise<boolean> {
  const initialCount = findProposalCardEntries().length;
  if (initialCount === 0) return false;

  for (let i = 0; i < 4; i++) {
    window.scrollTo(0, document.body.scrollHeight);
    await sleep(900);
  }
  await sleep(1500);
  if (findProposalCardEntries().length > initialCount) return true;

  for (let i = 0; i < 6; i++) {
    window.scrollBy(0, window.innerHeight * 0.7);
    await sleep(700);
  }
  await sleep(1400);
  if (findProposalCardEntries().length > initialCount) return true;

  const loadMoreBtn = findLoadMoreButton();
  if (loadMoreBtn) {
    loadMoreBtn.scrollIntoView({ block: 'nearest' });
    await sleep(400);
    loadMoreBtn.click();
    await sleep(2000);
    if (findProposalCardEntries().length > initialCount) return true;
  }

  return false;
}

function findLoadMoreButton(): HTMLElement | null {
  for (const selector of PROPOSAL_SELECTORS.loadMoreButtons) {
    const btn = document.querySelector<HTMLElement>(selector);
    if (btn && isElementVisible(btn)) return btn;
  }

  const allButtons = Array.from(document.querySelectorAll<HTMLElement>('button'));
  return (
    allButtons.find((btn) => {
      if (!isElementVisible(btn)) return false;
      const text = (btn.innerText || btn.textContent || '').toLowerCase();
      return text.includes('show more') || text.includes('load more');
    }) ?? null
  );
}
