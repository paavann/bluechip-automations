import { LINKEDIN_URLS } from '@bluechip-automations/shared';
import { getRuntimeState, getSettings, updateRuntimeState } from '../../shared/storage.js';
import { sleep } from '../../shared/timing.js';

export async function refreshBadge(): Promise<void> {
  const [settings, state] = await Promise.all([getSettings(), getRuntimeState()]);

  if (state.pausedReason) {
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setBadgeBackgroundColor({ color: '#DC2626' });
    return;
  }

  if (!settings.enabled) {
    await chrome.action.setBadgeText({ text: 'OFF' });
    await chrome.action.setBadgeBackgroundColor({ color: '#6B7280' });
    return;
  }

  if (state.pendingQueue.length > 0) {
    await chrome.action.setBadgeText({ text: String(state.pendingQueue.length) });
    await chrome.action.setBadgeBackgroundColor({ color: '#D97706' });
    return;
  }

  await chrome.action.setBadgeText({ text: '' });
}

export async function pauseForAuthWall(reason: string): Promise<void> {
  await updateRuntimeState((state) => ({
    ...state,
    pausedReason: reason,
    lastResult: 'Paused (Auth required)'
  }));
  await refreshBadge();
}

export async function ensureMessagingTabReady(
  createIfMissing: boolean
): Promise<chrome.tabs.Tab | null> {
  let tab = await findLinkedInMessagingTab();

  if (!tab) {
    if (!createIfMissing) return null;
    tab = await chrome.tabs.create({
      url: LINKEDIN_URLS.MESSAGING,
      pinned: true,
      active: false
    });
    if (!tab.id) return null;
    tab = await waitForTabComplete(tab.id);
  }

  if (!tab?.id) return null;

  if (tab.url && LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(tab.url)) {
    await pauseForAuthWall('LinkedIn requires login or security checkpoint verification.');
    return null;
  }

  // Wake lazily-restored or discarded pinned tabs silently in the background.
  if (tab.discarded || tab.status === 'unloaded') {
    await chrome.tabs.reload(tab.id);
    tab = await waitForTabComplete(tab.id);
    if (!tab?.id) return null;
  }

  if (tab.url && !tab.url.startsWith(LINKEDIN_URLS.MESSAGING)) {
    await chrome.tabs.update(tab.id, { url: LINKEDIN_URLS.MESSAGING });
    tab = await waitForTabComplete(tab.id);
    if (!tab?.id) return null;
  }

  if (tab.url && LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(tab.url)) {
    await pauseForAuthWall('LinkedIn requires login or security checkpoint verification.');
    return null;
  }

  await keepTabAwake(tab);
  return tab;
}

export async function keepTabAwake(tab: chrome.tabs.Tab): Promise<void> {
  if (!tab.id || tab.autoDiscardable === false) return;
  await chrome.tabs.update(tab.id, { autoDiscardable: false }).catch(() => undefined);
}

/**
 * Navigates an existing LinkedIn tab to a specific URL (such as a canonical thread URL)
 * and waits for document load plus initial SPA hydration.
 */
export async function navigateTabToUrl(
  tabId: number,
  targetUrl: string
): Promise<chrome.tabs.Tab | null> {
  await chrome.tabs.update(tabId, { url: targetUrl });
  const tab = await waitForTabComplete(tabId);
  if (!tab?.id) return null;

  if (tab.url && LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(tab.url)) {
    await pauseForAuthWall('LinkedIn requires login or security checkpoint verification.');
    return null;
  }

  await keepTabAwake(tab);
  await sleep(1200);
  return tab;
}

export interface OpenedTabResult {
  tab: chrome.tabs.Tab;
  createdByExtension: boolean;
}

export async function openServiceMarketplaceTab(): Promise<OpenedTabResult | null> {
  const existingTabs = await chrome.tabs.query({ url: LINKEDIN_URLS.SERVICE_MARKETPLACE_MATCH });
  let tab =
    existingTabs.find((t) =>
      (t.url ?? '').startsWith(LINKEDIN_URLS.SERVICE_MARKETPLACE_REQUESTS)
    ) ?? existingTabs[0];
  let createdByExtension = false;

  if (!tab?.id) {
    tab = await chrome.tabs.create({
      url: LINKEDIN_URLS.SERVICE_MARKETPLACE_REQUESTS,
      active: false
    });
    createdByExtension = true;
  }

  if (!tab?.id) return null;

  if (tab.discarded || tab.status === 'unloaded') {
    await chrome.tabs.reload(tab.id);
    tab = (await waitForTabComplete(tab.id)) ?? undefined;
  } else if (tab.status !== 'complete') {
    tab = (await waitForTabComplete(tab.id)) ?? undefined;
  }

  if (!tab?.id) return null;

  if (!createdByExtension && tab.url && !tab.url.startsWith(LINKEDIN_URLS.SERVICE_MARKETPLACE_REQUESTS)) {
    await chrome.tabs.update(tab.id, { url: LINKEDIN_URLS.SERVICE_MARKETPLACE_REQUESTS });
    tab = (await waitForTabComplete(tab.id)) ?? undefined;
    if (!tab?.id) return null;
  }

  if (tab.url && LINKEDIN_URLS.LOGIN_OR_CHECKPOINT.test(tab.url)) {
    await pauseForAuthWall('LinkedIn requires login or security checkpoint verification.');
    if (createdByExtension) await closeTabSafely(tab.id);
    return null;
  }

  // Give freshly opened/reloaded background tabs extra time to hydrate Service Marketplace components.
  await sleep(1800);
  return { tab, createdByExtension };
}

export async function closeTabSafely(tabId: number | undefined): Promise<void> {
  if (!tabId) return;
  await chrome.tabs.remove(tabId).catch(() => undefined);
}

export async function sendMessageToTabWithInjectFallback<TResponse>(
  tabId: number,
  message: unknown
): Promise<TResponse | null> {
  try {
    return (await chrome.tabs.sendMessage(tabId, message)) as TResponse;
  } catch {
    // Tab may have been open before extension install/reload or before document_idle finished.
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['content.js']
      });
      await sleep(400);
      return (await chrome.tabs.sendMessage(tabId, message)) as TResponse;
    } catch {
      return null;
    }
  }
}

async function findLinkedInMessagingTab(): Promise<chrome.tabs.Tab | null> {
  const messagingTabs = await chrome.tabs.query({ url: LINKEDIN_URLS.MESSAGING_MATCH });
  const pinnedMessaging = messagingTabs.find((t) => t.pinned) ?? messagingTabs[0];
  if (pinnedMessaging) return pinnedMessaging;

  const anyLinkedInTabs = await chrome.tabs.query({ url: 'https://www.linkedin.com/*' });
  return anyLinkedInTabs.find((t) => t.pinned) ?? anyLinkedInTabs[0] ?? null;
}

async function waitForTabComplete(
  tabId: number,
  timeoutMs = 30_000
): Promise<chrome.tabs.Tab | null> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return null;
    if (tab.status === 'complete') return tab;
    await sleep(500);
  }
  return await chrome.tabs.get(tabId).catch(() => null);
}
