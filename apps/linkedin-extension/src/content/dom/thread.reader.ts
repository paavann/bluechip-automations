import {
  isLinkedInTimestampBeforeDate,
  isLinkedInTimestampInRange,
  isLinkedInTimestampWithinMaxAge,
  parseIsoDateOnly
} from '@bluechip-automations/shared';
import { randomDelayMs, sleep } from '../../shared/timing.js';
import type { BackfillDateRangeSpec } from '../../shared/types.js';
import { LINKEDIN_SELECTORS } from './selectors.js';
import {
  extractThreadIdFromMessagingUrl,
  isExactCandidateNameMatch,
  isRealLinkedInThreadId,
  isStrictCandidateThreadMatch,
  type StrictNameMatchOptions
} from './thread-match.helper.js';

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
      const grew = await waitForScrollGrowth(scrollEl, prevHeight, parsedRange ? 1100 : 900);

      if (!grew) {
        stalledAttempts++;
        // Allow one extra pause on backfill scrolls in case LinkedIn network pagination is slow.
        if (!parsedRange || stalledAttempts >= 2) {
          break;
        }
        await waitForScrollGrowth(scrollEl, prevHeight, 1200);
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

    // During backfill, skip threads where the sidebar preview shows you sent the very last message.
    if (options.dateRange && isSidebarLastMessageFromSelf(threadEl)) continue;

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

export interface ActiveThreadVerification {
  ok: boolean;
  actualHeader: string | null;
  activeThreadId: string | null;
  reason?: string;
}

export async function openConversationThread(
  threadEl: Element,
  expectedCandidateName?: string,
  options: { fast?: boolean; matchOptions?: StrictNameMatchOptions } = {}
): Promise<boolean> {
  const previousHeader = getActiveThreadHeaderText();
  const previousUrlId = getActiveThreadIdFromLocation();
  const clickTarget =
    threadEl.querySelector<HTMLElement>(LINKEDIN_SELECTORS.threadClickTarget) ??
    (threadEl as HTMLElement);

  clickTarget.scrollIntoView({ block: 'nearest' });
  clickTarget.click();

  const loaded = await waitForThreadToLoad(
    expectedCandidateName,
    previousHeader,
    previousUrlId,
    options.fast ?? false,
    options.matchOptions
  );

  if (expectedCandidateName && !loaded) {
    return false;
  }

  const msgList = document.querySelector<HTMLElement>(LINKEDIN_SELECTORS.messageList);
  if (!msgList) return loaded;

  msgList.scrollTop = msgList.scrollHeight;
  await sleep(options.fast ? randomDelayMs(250, 420) : randomDelayMs(500, 800));

  const hasVisibleAttachment = Boolean(
    msgList.querySelector(
      `${LINKEDIN_SELECTORS.primaryAttachmentButton}, ${LINKEDIN_SELECTORS.attachmentFilename}, ${LINKEDIN_SELECTORS.fallbackAttachmentTriggers}`
    )
  );
  const isLongThread = msgList.scrollHeight > msgList.clientHeight * 1.4;
  if (!hasVisibleAttachment && (!options.fast || isLongThread)) {
    // Scroll slightly up then to bottom so LinkedIn renders older lazy attachment cards.
    msgList.scrollTop = Math.max(0, msgList.scrollTop - 400);
    await sleep(options.fast ? 250 : 400);
    msgList.scrollTop = msgList.scrollHeight;
    await sleep(options.fast ? randomDelayMs(450, 700) : randomDelayMs(900, 1400));
  }

  return true;
}

export function getActiveThreadHeaderName(): string | null {
  const headerEl = document.querySelector(LINKEDIN_SELECTORS.activeThreadHeader);
  const text = (headerEl?.textContent ?? '').trim().replace(/\s+/g, ' ');
  return text.length > 0 ? text : null;
}

export function getActiveThreadIdFromLocation(): string | null {
  return extractThreadIdFromMessagingUrl(window.location.href);
}

/**
 * Verifies that the currently rendered right-hand LinkedIn Messaging pane
 * genuinely belongs to `expectedCandidateName` (and real `expectedThreadId`, if stored).
 */
export function verifyActiveThreadForCandidate(
  expectedCandidateName: string,
  expectedThreadId?: string,
  options: StrictNameMatchOptions = {}
): ActiveThreadVerification {
  const actualHeader = getActiveThreadHeaderName();
  const activeThreadId = getActiveThreadIdFromLocation();

  if (!actualHeader) {
    return {
      ok: false,
      actualHeader: null,
      activeThreadId,
      reason: 'Active LinkedIn conversation header could not be read'
    };
  }

  if (
    expectedThreadId &&
    isRealLinkedInThreadId(expectedThreadId) &&
    activeThreadId &&
    activeThreadId !== expectedThreadId
  ) {
    return {
      ok: false,
      actualHeader,
      activeThreadId,
      reason: `Active thread URL ID "${activeThreadId}" did not match expected "${expectedThreadId}"`
    };
  }

  if (!isStrictCandidateThreadMatch(actualHeader, expectedCandidateName, options)) {
    return {
      ok: false,
      actualHeader,
      activeThreadId,
      reason: `Active thread header "${actualHeader}" does not match "${expectedCandidateName}"`
    };
  }

  return { ok: true, actualHeader, activeThreadId };
}

function getActiveThreadHeaderText(): string {
  return (getActiveThreadHeaderName() ?? '').toLowerCase();
}

async function waitForThreadToLoad(
  expectedCandidateName: string | undefined,
  previousHeader: string,
  previousUrlId: string | null,
  fast: boolean,
  matchOptions?: StrictNameMatchOptions
): Promise<boolean> {
  const startedAt = Date.now();
  const maxWaitMs = fast ? 3200 : 7500;

  while (Date.now() - startedAt < maxWaitMs) {
    const currentHeaderName = getActiveThreadHeaderName();
    const currentHeader = (currentHeaderName ?? '').toLowerCase();
    const currentUrlId = getActiveThreadIdFromLocation();

    if (expectedCandidateName) {
      if (
        currentHeaderName &&
        isStrictCandidateThreadMatch(currentHeaderName, expectedCandidateName, matchOptions)
      ) {
        await sleep(fast ? randomDelayMs(220, 400) : randomDelayMs(750, 1200));
        return true;
      }
    } else {
      const urlChanged = Boolean(currentUrlId && currentUrlId !== previousUrlId);
      const changedHeader = Boolean(currentHeader && currentHeader !== previousHeader);
      if (urlChanged || changedHeader) {
        await sleep(fast ? randomDelayMs(220, 400) : randomDelayMs(750, 1200));
        return true;
      }
    }
    await sleep(150);
  }

  await sleep(fast ? randomDelayMs(300, 500) : randomDelayMs(900, 1400));
  if (!expectedCandidateName) return true;
  return isStrictCandidateThreadMatch(
    getActiveThreadHeaderName(),
    expectedCandidateName,
    matchOptions
  );
}

async function waitForScrollGrowth(
  scrollEl: HTMLElement,
  prevHeight: number,
  maxWaitMs: number
): Promise<boolean> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < maxWaitMs) {
    if (scrollEl.scrollHeight > prevHeight) {
      return true;
    }
    await sleep(150);
  }
  return scrollEl.scrollHeight > prevHeight;
}

function isSidebarLastMessageFromSelf(threadEl: Element): boolean {
  const snippetEl = threadEl.querySelector(LINKEDIN_SELECTORS.threadSnippet);
  const snippet = (snippetEl?.textContent ?? '').trim().replace(/\s+/g, ' ');
  return /^you\s*:/i.test(snippet);
}

export async function findConversationThread(
  candidateName: string,
  threadId: string,
  options: StrictNameMatchOptions = {}
): Promise<HTMLElement | null> {
  const match = matchThreadInDom(candidateName, threadId, options);
  if (match) return match;

  // Gently scroll the thread list without reloading the SPA.
  const listEl = document.querySelector<HTMLElement>(LINKEDIN_SELECTORS.threadList);
  const scrollEl = resolveScrollContainer(listEl);
  if (!scrollEl) return null;

  let stalledScrolls = 0;
  for (let i = 0; i < 20; i++) {
    const prevHeight = scrollEl.scrollHeight;
    scrollEl.scrollTop = scrollEl.scrollHeight;
    const grew = await waitForScrollGrowth(scrollEl, prevHeight, 1200);
    const scrolledMatch = matchThreadInDom(candidateName, threadId, options);
    if (scrolledMatch) return scrolledMatch;

    if (!grew) {
      stalledScrolls++;
      if (stalledScrolls >= 2) break;
    } else {
      stalledScrolls = 0;
    }
  }

  return null;
}

function matchThreadInDom(
  candidateName: string,
  threadId: string,
  options: StrictNameMatchOptions
): HTMLElement | null {
  const allThreads = Array.from(document.querySelectorAll<HTMLElement>(LINKEDIN_SELECTORS.threadItem));

  // Match canonical LinkedIn thread IDs only (never synthetic name-slug fallbacks).
  if (isRealLinkedInThreadId(threadId)) {
    for (const el of allThreads) {
      const elName = getThreadCandidateName(el) ?? '';
      const elThreadId = getThreadId(el, elName);
      if (elThreadId === threadId) {
        return el;
      }
    }
  }

  // Prefer exact normalized full-name equality before token-subset / ordered matches.
  for (const el of allThreads) {
    const elName = getThreadCandidateName(el);
    if (elName && isExactCandidateNameMatch(elName, candidateName)) {
      return el;
    }
  }

  for (const el of allThreads) {
    const elName = getThreadCandidateName(el);
    if (elName && isStrictCandidateThreadMatch(elName, candidateName, options)) {
      return el;
    }
  }

  return null;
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
