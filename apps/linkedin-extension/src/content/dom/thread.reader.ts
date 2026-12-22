import {
  isLinkedInTimestampBeforeDate,
  isLinkedInTimestampInRange,
  isLinkedInTimestampWithinMaxAge,
  namesAreSimilar,
  parseIsoDateOnly
} from '@bluechip-automations/shared';
import { randomDelayMs, sleep } from '../../shared/timing.js';
import type { BackfillDateRangeSpec } from '../../shared/types.js';
import { LINKEDIN_SELECTORS } from './selectors.js';

const DEFAULT_MAX_RECENT_SCROLLS = 3;
const MAX_BACKFILL_SCROLLS = 80;

export function getVisibleThreads(limit = 15): Element[] {
  return Array.from(document.querySelectorAll(LINKEDIN_SELECTORS.threadItem)).slice(0, limit);
}

export function getThreadTimestamp(threadEl: Element): string | null {
  const timeEl = threadEl.querySelector(LINKEDIN_SELECTORS.threadTimestamp);
  const text = (timeEl?.textContent ?? '').trim().replace(/\s+/g, ' ');
  return text.length > 0 ? text : null;
}

export interface ThreadCollectionOptions {
  unreadOnly: boolean;
  maxAgeDays?: number;
  maxResultCount?: number;
  dateRange?: BackfillDateRangeSpec;
}

/**
 * Loads and returns conversation threads either within a rolling `maxAgeDays` window or within
 * an explicit [startDate, endDate] dev backfill range (no result cap).
 */
export async function collectEligibleThreads(options: ThreadCollectionOptions): Promise<Element[]> {
  const now = new Date();
  const parsedRange = options.dateRange
    ? {
        start: parseIsoDateOnly(options.dateRange.startDate),
        end: parseIsoDateOnly(options.dateRange.endDate)
      }
    : null;

  if (options.dateRange && (!parsedRange?.start || !parsedRange?.end)) {
    return [];
  }

  const maxAgeDays = options.maxAgeDays ?? 30;
  const maxScrolls = parsedRange ? MAX_BACKFILL_SCROLLS : DEFAULT_MAX_RECENT_SCROLLS;
  const listEl = document.querySelector<HTMLElement>(LINKEDIN_SELECTORS.threadList);
  const scrollEl = resolveScrollContainer(listEl);

  if (scrollEl) {
    let stalledAttempts = 0;

    for (let scroll = 0; scroll < maxScrolls; scroll++) {
      const current = Array.from(document.querySelectorAll(LINKEDIN_SELECTORS.threadItem));
      const lastThread = current[current.length - 1];
      if (!lastThread) break;

      const lastTimestamp = getThreadTimestamp(lastThread);
      const reachedOlderBoundary = parsedRange?.start
        ? isLinkedInTimestampBeforeDate(lastTimestamp, parsedRange.start, now)
        : !isLinkedInTimestampWithinMaxAge(lastTimestamp, maxAgeDays, now);

      if (reachedOlderBoundary) {
        break;
      }

      const prevHeight = scrollEl.scrollHeight;
      scrollEl.scrollTop = scrollEl.scrollHeight;
      await sleep(parsedRange ? 1100 : 900);

      if (scrollEl.scrollHeight === prevHeight) {
        stalledAttempts++;
        // Allow one extra pause on backfill scrolls in case LinkedIn network pagination is slow.
        if (!parsedRange || stalledAttempts >= 2) {
          break;
        }
        await sleep(1200);
      } else {
        stalledAttempts = 0;
      }
    }

    scrollEl.scrollTop = 0;
  }

  const allLoaded = Array.from(document.querySelectorAll(LINKEDIN_SELECTORS.threadItem));
  const eligible: Element[] = [];

  for (const threadEl of allLoaded) {
    const timestamp = getThreadTimestamp(threadEl);
    const matchesTimeWindow =
      parsedRange?.start && parsedRange?.end
        ? isLinkedInTimestampInRange(timestamp, parsedRange.start, parsedRange.end, now)
        : isLinkedInTimestampWithinMaxAge(timestamp, maxAgeDays, now);

    if (!matchesTimeWindow) continue;
    if (options.unreadOnly && !isThreadUnread(threadEl)) continue;

    eligible.push(threadEl);
    if (options.maxResultCount && eligible.length >= options.maxResultCount) {
      break;
    }
  }

  return eligible;
}

export async function collectRecentThreads(
  maxAgeDays: number,
  unreadOnly: boolean,
  maxResultCount = 25
): Promise<Element[]> {
  return await collectEligibleThreads({ maxAgeDays, unreadOnly, maxResultCount });
}

function resolveScrollContainer(listEl: HTMLElement | null): HTMLElement | null {
  if (!listEl) return null;
  if (listEl.scrollHeight > listEl.clientHeight) return listEl;
  const parent = listEl.parentElement;
  if (parent && parent.scrollHeight > parent.clientHeight) return parent;
  return listEl;
}

export async function openConversationThread(
  threadEl: Element,
  expectedCandidateName?: string
): Promise<void> {
  const previousHeader = getActiveThreadHeaderText();
  const clickTarget =
    threadEl.querySelector<HTMLElement>(LINKEDIN_SELECTORS.threadClickTarget) ??
    (threadEl as HTMLElement);

  clickTarget.scrollIntoView({ block: 'nearest' });
  clickTarget.click();

  await waitForThreadToLoad(expectedCandidateName, previousHeader);

  const msgList = document.querySelector<HTMLElement>(LINKEDIN_SELECTORS.messageList);
  if (msgList) {
    // Scroll slightly up then to bottom so LinkedIn renders older attachment cards.
    msgList.scrollTop = Math.max(0, msgList.scrollTop - 400);
    await sleep(400);
    msgList.scrollTop = msgList.scrollHeight;
    await sleep(randomDelayMs(1000, 1600));
  }
}

function getActiveThreadHeaderText(): string {
  const headerEl = document.querySelector(LINKEDIN_SELECTORS.activeThreadHeader);
  return (headerEl?.textContent ?? '').trim().toLowerCase();
}

async function waitForThreadToLoad(
  expectedCandidateName: string | undefined,
  previousHeader: string
): Promise<void> {
  const firstWord = (expectedCandidateName ?? '').trim().toLowerCase().split(/\s+/)[0] ?? '';
  const startedAt = Date.now();

  while (Date.now() - startedAt < 6500) {
    const currentHeader = getActiveThreadHeaderText();
    const matchedExpected = firstWord.length >= 2 && currentHeader.includes(firstWord);
    const changedHeader = Boolean(currentHeader && currentHeader !== previousHeader);

    if (matchedExpected || changedHeader) {
      await sleep(randomDelayMs(800, 1300));
      return;
    }
    await sleep(300);
  }

  await sleep(randomDelayMs(1000, 1500));
}

export async function findConversationThread(
  candidateName: string,
  threadId: string
): Promise<HTMLElement | null> {
  const match = matchThreadInDom(candidateName, threadId);
  if (match) return match;

  // Gently scroll the thread list a few times without reloading the SPA.
  const listEl = document.querySelector<HTMLElement>(LINKEDIN_SELECTORS.threadList);
  const scrollEl = resolveScrollContainer(listEl);
  if (!scrollEl) return null;

  for (let i = 0; i < 6; i++) {
    scrollEl.scrollTop = scrollEl.scrollHeight;
    await sleep(1200);
    const scrolledMatch = matchThreadInDom(candidateName, threadId);
    if (scrolledMatch) return scrolledMatch;
  }

  return null;
}

function matchThreadInDom(candidateName: string, threadId: string): HTMLElement | null {
  const allThreads = Array.from(document.querySelectorAll<HTMLElement>(LINKEDIN_SELECTORS.threadItem));

  for (const el of allThreads) {
    const elName = getThreadCandidateName(el) ?? '';
    const elThreadId = getThreadId(el, elName);
    if (threadId && elThreadId === threadId) {
      return el;
    }
  }

  for (const el of allThreads) {
    const elName = getThreadCandidateName(el);
    if (elName && (isFuzzyNameMatch(elName, candidateName) || namesAreSimilar(elName, candidateName))) {
      return el;
    }
  }

  return null;
}

function isFuzzyNameMatch(actualName: string, targetName: string): boolean {
  const actual = actualName.toLowerCase().trim();
  const target = targetName.toLowerCase().trim();
  if (actual === target) return true;

  const targetWords = target.split(/\s+/).filter((w) => w.length >= 3);
  const actualWords = actual.split(/\s+/).filter((w) => w.length >= 3);
  if (targetWords.length === 0) return false;

  let matches = 0;
  for (const tw of targetWords) {
    if (actualWords.some((aw) => aw === tw || aw.startsWith(tw) || tw.startsWith(aw))) {
      matches++;
    }
  }
  return matches >= targetWords.length;
}

export function getThreadCandidateName(threadEl: Element): string | null {
  for (const selector of LINKEDIN_SELECTORS.participantNames) {
    const el = threadEl.querySelector(selector);
    if (!el) continue;

    const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ');
    if (text.length >= 2 && text.length <= 100) {
      return text;
    }
  }
  return null;
}

export function getThreadId(threadEl: Element, fallbackName: string): string {
  const urn = threadEl.getAttribute('data-urn') || threadEl.getAttribute('data-entity-urn');
  if (urn) return urn;

  const link = threadEl.querySelector<HTMLAnchorElement>(LINKEDIN_SELECTORS.threadLink);
  if (link?.href) {
    const match = link.href.match(/\/messaging\/thread\/([^/?#]+)/);
    if (match?.[1]) return match[1];
  }

  return fallbackName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

export function isThreadUnread(threadEl: Element): boolean {
  if (threadEl.classList.contains('msg-conversation-listitem--unread')) return true;
  if (threadEl.querySelector(LINKEDIN_SELECTORS.unreadContainer)) return true;
  if (threadEl.querySelector(LINKEDIN_SELECTORS.unreadBadge)) return true;
  return Boolean(threadEl.querySelector(LINKEDIN_SELECTORS.unreadAriaLabel));
}
