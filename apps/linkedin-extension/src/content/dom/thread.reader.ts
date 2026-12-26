import {
  isLinkedInTimestampBeforeDate,
  isLinkedInTimestampInRange,
  isLinkedInTimestampWithinMaxAge,
  parseIsoDateOnly
} from '@bluechip-automations/shared';
import { randomDelayMs, sleep } from '../../shared/timing.js';
import type { BackfillDateRangeSpec } from '../../shared/types.js';
import { findVisibleElement, setNativeInputValue } from './editor.helper.js';
import { LINKEDIN_SELECTORS } from './selectors.js';
import {
  cleanLinkedInHeaderName,
  extractThreadIdFromMessagingUrl,
  isExactCandidateNameMatch,
  isRealLinkedInThreadId,
  isStrictCandidateThreadMatch,
  type StrictNameMatchOptions
} from './thread-match.helper.js';

const DEFAULT_MAX_RECENT_SCROLLS = 3;
const MAX_BACKFILL_SCROLLS = 80;
export const MAX_NOTIFICATION_SCROLLS = 120;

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

function getMessagingMainRoot(): ParentNode {
  return document.querySelector('main') ?? document;
}

export async function waitForConversationListReady(timeoutMs = 3500): Promise<number> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const count = getMessagingMainRoot().querySelectorAll(LINKEDIN_SELECTORS.threadItem).length;
    if (count > 0) return count;
    await sleep(250);
  }
  return getMessagingMainRoot().querySelectorAll(LINKEDIN_SELECTORS.threadItem).length;
}

function resolveScrollContainer(listEl: HTMLElement | null): HTMLElement | null {
  if (!listEl) return null;

  let current: HTMLElement | null = listEl;
  for (let depth = 0; depth < 6 && current; depth++) {
    if (current.scrollHeight > current.clientHeight + 2) {
      return current;
    }
    const overflowY = window.getComputedStyle(current).overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && current.clientHeight > 0) {
      return current;
    }
    current = current.parentElement;
  }

  return listEl.parentElement ?? listEl;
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
  const previousHeaderName = getActiveThreadHeaderName();
  const previousHeader = (previousHeaderName ?? '').toLowerCase();
  const previousUrlId = getActiveThreadIdFromLocation();
  const wasAlreadyMatchingName = Boolean(
    expectedCandidateName &&
      previousHeaderName &&
      isStrictCandidateThreadMatch(previousHeaderName, expectedCandidateName, options.matchOptions)
  );
  const isCardAlreadyActive =
    threadEl.classList.contains('msg-conversations-container__convo-item--active') ||
    Boolean(
      threadEl.querySelector('.msg-conversations-container__convo-item--active, [aria-current="page"]')
    );

  const clickTarget =
    threadEl.querySelector<HTMLElement>(LINKEDIN_SELECTORS.threadClickTarget) ??
    (threadEl as HTMLElement);

  clickTarget.scrollIntoView({ block: 'nearest' });
  clickTarget.click();

  const loaded = await waitForThreadToLoad({
    expectedCandidateName,
    previousHeader,
    previousUrlId,
    requireUrlChange: Boolean(wasAlreadyMatchingName && !isCardAlreadyActive && previousUrlId),
    fast: options.fast ?? false,
    matchOptions: options.matchOptions
  });

  if (expectedCandidateName && !loaded) {
    return false;
  }

  await scrollActiveMessageListToBottom(options.fast ?? false);
  return true;
}

/**
 * Waits for a directly navigated `/messaging/thread/<id>/` page to finish rendering
 * its active header and message list, then returns strict verification result.
 */
export async function waitForDirectThreadReady(
  expectedCandidateName: string,
  expectedThreadId: string,
  timeoutMs = 9000
): Promise<ActiveThreadVerification> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const check = verifyActiveThreadForCandidate(expectedCandidateName, expectedThreadId);
    if (check.ok) {
      await sleep(randomDelayMs(600, 1000));
      await scrollActiveMessageListToBottom(false);
      return verifyActiveThreadForCandidate(expectedCandidateName, expectedThreadId);
    }
    await sleep(250);
  }
  return verifyActiveThreadForCandidate(expectedCandidateName, expectedThreadId);
}

export function getActiveThreadHeaderName(): string | null {
  const root = getMessagingMainRoot();
  for (const selector of LINKEDIN_SELECTORS.activeThreadHeaders) {
    const headerEl = root.querySelector(selector);
    if (!headerEl) continue;

    const titleEl =
      headerEl.querySelector('h1, h2, h3, .msg-entity-lockup__entity-title') ?? headerEl;
    const cloned = titleEl.cloneNode(true) as Element;
    for (const hidden of cloned.querySelectorAll('.visually-hidden, .a11y-text')) {
      hidden.remove();
    }

    const cleaned = cleanLinkedInHeaderName(cloned.textContent);
    if (cleaned.length > 0) {
      return cleaned;
    }
  }
  return null;
}

export function getActiveThreadProfileUrl(): string | null {
  const root: ParentNode = document.querySelector('.msg-thread, main') ?? document;
  const link = root.querySelector<HTMLAnchorElement>(
    'a.msg-thread__link-to-profile[href*="/in/"], a[href*="linkedin.com/in/"]'
  );
  if (!link?.href) return null;
  try {
    const parsed = new URL(link.href);
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch {
    return null;
  }
}

export function getActiveThreadIdFromLocation(): string | null {
  return extractThreadIdFromMessagingUrl(window.location.href);
}

async function scrollActiveMessageListToBottom(fast: boolean): Promise<void> {
  const msgList = document.querySelector<HTMLElement>(LINKEDIN_SELECTORS.messageList);
  if (!msgList) return;

  msgList.scrollTop = msgList.scrollHeight;
  await sleep(fast ? randomDelayMs(250, 420) : randomDelayMs(500, 800));

  const hasVisibleAttachment = Boolean(
    msgList.querySelector(
      `${LINKEDIN_SELECTORS.primaryAttachmentButton}, ${LINKEDIN_SELECTORS.attachmentFilename}, ${LINKEDIN_SELECTORS.fallbackAttachmentTriggers}`
    )
  );
  const isLongThread = msgList.scrollHeight > msgList.clientHeight * 1.4;
  if (!hasVisibleAttachment && (!fast || isLongThread)) {
    // Scroll slightly up then to bottom so LinkedIn renders older lazy attachment cards.
    msgList.scrollTop = Math.max(0, msgList.scrollTop - 400);
    await sleep(fast ? 250 : 400);
    msgList.scrollTop = msgList.scrollHeight;
    await sleep(fast ? randomDelayMs(450, 700) : randomDelayMs(900, 1400));
  }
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

async function waitForThreadToLoad(opts: {
  expectedCandidateName: string | undefined;
  previousHeader: string;
  previousUrlId: string | null;
  requireUrlChange: boolean;
  fast: boolean;
  matchOptions?: StrictNameMatchOptions;
}): Promise<boolean> {
  const startedAt = Date.now();
  const maxWaitMs = opts.fast ? 3200 : 7500;
  let sawUrlChange = !opts.requireUrlChange;

  while (Date.now() - startedAt < maxWaitMs) {
    const currentHeaderName = getActiveThreadHeaderName();
    const currentHeader = (currentHeaderName ?? '').toLowerCase();
    const currentUrlId = getActiveThreadIdFromLocation();

    if (currentUrlId && opts.previousUrlId && currentUrlId !== opts.previousUrlId) {
      sawUrlChange = true;
    }

    if (opts.expectedCandidateName) {
      if (
        (sawUrlChange || Date.now() - startedAt >= 1200) &&
        currentHeaderName &&
        isStrictCandidateThreadMatch(
          currentHeaderName,
          opts.expectedCandidateName,
          opts.matchOptions
        )
      ) {
        await sleep(opts.fast ? randomDelayMs(220, 400) : randomDelayMs(750, 1200));
        return true;
      }
    } else {
      const urlChanged = Boolean(currentUrlId && currentUrlId !== opts.previousUrlId);
      const changedHeader = Boolean(currentHeader && currentHeader !== opts.previousHeader);
      if (urlChanged || changedHeader) {
        await sleep(opts.fast ? randomDelayMs(220, 400) : randomDelayMs(750, 1200));
        return true;
      }
    }
    await sleep(150);
  }

  await sleep(opts.fast ? randomDelayMs(300, 500) : randomDelayMs(900, 1400));
  if (!opts.expectedCandidateName) return true;
  return isStrictCandidateThreadMatch(
    getActiveThreadHeaderName(),
    opts.expectedCandidateName,
    opts.matchOptions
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

export interface FindConversationThreadOptions extends StrictNameMatchOptions {
  maxScrolls?: number;
  skipScroll?: boolean;
  onReachedEnd?: () => void;
}

export async function findConversationThread(
  candidateName: string,
  threadId: string,
  options: FindConversationThreadOptions = {}
): Promise<HTMLElement | null> {
  const match = matchThreadInDom(candidateName, threadId, options);
  if (match) return match;
  if (options.skipScroll) return null;

  const listEl = getMessagingMainRoot().querySelector<HTMLElement>(LINKEDIN_SELECTORS.threadList);
  const scrollEl = resolveScrollContainer(listEl);
  if (!scrollEl) {
    return null;
  }

  if (scrollEl.scrollHeight <= scrollEl.clientHeight + 2) {
    const initialCount = getMessagingMainRoot().querySelectorAll(
      LINKEDIN_SELECTORS.threadItem
    ).length;
    if (initialCount > 0) {
      options.onReachedEnd?.();
    }
    return null;
  }

  const maxScrolls = options.maxScrolls ?? MAX_NOTIFICATION_SCROLLS;
  let stalledScrolls = 0;
  for (let i = 0; i < maxScrolls; i++) {
    const prevHeight = scrollEl.scrollHeight;
    scrollEl.scrollTop = scrollEl.scrollHeight;
    const grew = await waitForScrollGrowth(scrollEl, prevHeight, 1600);
    const scrolledMatch = matchThreadInDom(candidateName, threadId, options);
    if (scrolledMatch) return scrolledMatch;

    if (!grew) {
      stalledScrolls++;
      const nearBottom =
        scrollEl.scrollTop + scrollEl.clientHeight >= scrollEl.scrollHeight - 8;
      if (stalledScrolls >= 3 && nearBottom) {
        options.onReachedEnd?.();
        break;
      }
    } else {
      stalledScrolls = 0;
    }
  }

  return null;
}

/**
 * Fallback lookup via LinkedIn's "Search messages" input when scrolling did not load
 * a deep historical conversation. Always invoke the returned `cleanup()` callback
 * in a `finally` block to restore the main inbox list afterward.
 */
export async function searchConversationThreadByName(
  candidateName: string,
  threadId: string,
  options: StrictNameMatchOptions = {}
): Promise<{ threadEl: HTMLElement | null; cleanup: () => Promise<void> }> {
  const noop = async () => undefined;
  const searchInput = findVisibleElement(
    LINKEDIN_SELECTORS.messageSearchInputs,
    getMessagingMainRoot()
  );
  if (!(searchInput instanceof HTMLInputElement)) {
    return { threadEl: null, cleanup: noop };
  }

  const baselineCount = getMessagingMainRoot().querySelectorAll(
    LINKEDIN_SELECTORS.threadItem
  ).length;

  searchInput.focus();
  setNativeInputValue(searchInput, candidateName);
  searchInput.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true })
  );
  searchInput.dispatchEvent(
    new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true })
  );

  let found: HTMLElement | null = null;
  const startedAt = Date.now();
  while (Date.now() - startedAt < 4500) {
    found = matchThreadInDom(candidateName, threadId, options);
    if (found) break;
    await sleep(250);
  }

  const cleanup = async () => {
    const clearBtn = findVisibleElement(
      LINKEDIN_SELECTORS.messageSearchClearButtons,
      getMessagingMainRoot()
    );
    if (clearBtn) {
      clearBtn.click();
    } else if (document.body.contains(searchInput)) {
      setNativeInputValue(searchInput, '');
      searchInput.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })
      );
    }

    const restoreStart = Date.now();
    while (Date.now() - restoreStart < 2500) {
      const currentCount = getMessagingMainRoot().querySelectorAll(
        LINKEDIN_SELECTORS.threadItem
      ).length;
      if (currentCount >= Math.min(baselineCount, 5)) {
        break;
      }
      await sleep(200);
    }
    await sleep(300);
  };

  return { threadEl: found, cleanup };
}

function matchThreadInDom(
  candidateName: string,
  threadId: string,
  options: StrictNameMatchOptions
): HTMLElement | null {
  const allThreads = Array.from(
    getMessagingMainRoot().querySelectorAll<HTMLElement>(LINKEDIN_SELECTORS.threadItem)
  );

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
