import { sleep } from '../../shared/timing.js';
import { isElementVisible } from './editor.helper.js';
import { PROPOSAL_SELECTORS } from './proposal.selectors.js';

export interface ProposalCardEntry {
  cardId: string;
  cardEl: HTMLElement;
  ctaEl: HTMLElement;
}

const SKIP_SNIPPET_PATTERN =
  /^(submit\s+proposal|send\s+proposal|submit|no\s+thanks|decline|dismiss|message|view\s+profile|show\s+more|load\s+more)$/i;

export async function waitForProposalCardsReady(timeoutMs = 15_000): Promise<void> {
  const startedAt = Date.now();
  let nudged = false;
  while (Date.now() - startedAt < timeoutMs) {
    if (findProposalCardEntries().length > 0) {
      await sleep(500);
      return;
    }
    if (!nudged && Date.now() - startedAt >= 5000) {
      nudged = true;
      window.scrollBy(0, 200);
      await sleep(200);
      window.scrollTo(0, 0);
    }
    await sleep(400);
  }
}

export function findProposalCardEntries(): ProposalCardEntry[] {
  const entries: ProposalCardEntry[] = [];
  const seenCards = new Set<HTMLElement>();
  const ctaButtons = Array.from(document.querySelectorAll<HTMLElement>('button, a')).filter(
    (btn) => {
      if (!isElementVisible(btn)) return false;
      const text = (btn.innerText || btn.textContent || '').toLowerCase().trim();
      return (
        PROPOSAL_SELECTORS.ctaPhrases.some((phrase) => text.includes(phrase)) || text === 'submit'
      );
    }
  );

  for (const btn of ctaButtons) {
    const cardEl = resolveSingleCardContainer(btn, ctaButtons);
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

/**
 * Walks upward past small button wrappers to find the outermost single-card container holding
 * only this card's CTA button (stopping before list containers that wrap multiple requests).
 */
export function resolveSingleCardContainer(
  ctaEl: HTMLElement,
  allCtaButtons: HTMLElement[]
): HTMLElement | null {
  const exactCard = ctaEl.closest<HTMLElement>(
    '[data-view-name="service-marketplace-request-card"], .service-request-card, .provider-request-card, .requests-list-item'
  );
  if (exactCard && countContainedButtons(exactCard, allCtaButtons) === 1) {
    return exactCard;
  }

  let best: HTMLElement | null = ctaEl.closest<HTMLElement>('li');
  if (best && countContainedButtons(best, allCtaButtons) === 1) {
    return best;
  }

  best = null;
  let current = ctaEl.parentElement;
  while (current && !['MAIN', 'BODY', 'HTML', 'UL', 'OL'].includes(current.tagName)) {
    const containedCount = countContainedButtons(current, allCtaButtons);
    if (containedCount > 1) {
      break;
    }
    if (containedCount === 1) {
      best = current;
    }
    current = current.parentElement;
  }

  return best ?? ctaEl.closest<HTMLElement>(PROPOSAL_SELECTORS.cardContainer);
}

export function extractProposalCardId(cardEl: HTMLElement): string {
  const attrId =
    cardEl.getAttribute('data-id') ||
    cardEl.getAttribute('data-urn') ||
    cardEl.getAttribute('data-entity-urn') ||
    (cardEl.id && !/^ember\d+$/i.test(cardEl.id) ? cardEl.id : '');
  if (attrId?.trim()) {
    return `attr-${attrId.trim()}`;
  }

  const projectLink = cardEl.querySelector<HTMLAnchorElement>(
    'a[href*="/service-marketplace/projects/"]'
  );
  const projectHref = projectLink?.getAttribute('href')?.trim() ?? '';
  const projectMatch = projectHref.match(/\/service-marketplace\/projects\/([^/?#]+)/i);
  if (projectMatch?.[1]) {
    return `project-${projectMatch[1]}`;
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
    if (href && !href.startsWith('#') && !href.startsWith('javascript:')) {
      return `href-${href.slice(0, 140)}`;
    }
  }

  const snippets: string[] = [];
  for (const el of Array.from(cardEl.querySelectorAll<HTMLElement>('h2, h3, h4, p, span'))) {
    if (el.closest('button, a[role="button"]')) continue;
    const text = (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ');
    if (text.length < 3 || SKIP_SNIPPET_PATTERN.test(text)) continue;
    if (!snippets.includes(text)) {
      snippets.push(text);
    }
    if (snippets.length >= 3) break;
  }

  if (snippets.length > 0) {
    const slug = snippets.join('-').replace(/\s+/g, '_').slice(0, 100);
    return `content-${slug}`;
  }

  const rawText = (cardEl.textContent ?? '')
    .replace(/\b(submit\s+proposal|send\s+proposal|no\s+thanks)\b/gi, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 60);
  return `fallback-${rawText || 'card'}`;
}

function countContainedButtons(container: HTMLElement, buttons: HTMLElement[]): number {
  let count = 0;
  for (const btn of buttons) {
    if (container.contains(btn)) count++;
  }
  return count;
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
