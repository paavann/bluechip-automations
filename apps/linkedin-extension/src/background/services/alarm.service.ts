import { getSettings } from '../../shared/storage.js';
import type { ExtensionSettings } from '../../shared/types.js';

export const POLL_ALARM_NAME = 'linkedin-resume-poll';
export const DEBOUNCE_ALARM_NAME = 'linkedin-activity-debounce';

export async function scheduleNextPollAlarm(settings?: ExtensionSettings): Promise<void> {
  const activeSettings = settings ?? (await getSettings());
  await chrome.alarms.clear(POLL_ALARM_NAME);

  if (!activeSettings.enabled) return;

  // Use a recurring periodInMinutes alarm so polling can never stop permanently if a single cycle aborts.
  await chrome.alarms.create(POLL_ALARM_NAME, {
    delayInMinutes: activeSettings.pollIntervalMinutes,
    periodInMinutes: activeSettings.pollIntervalMinutes
  });
}

export async function ensurePollAlarmExists(): Promise<void> {
  const settings = await getSettings();
  if (!settings.enabled) return;

  const existing = await chrome.alarms.get(POLL_ALARM_NAME);
  if (!existing) {
    await scheduleNextPollAlarm(settings);
  }
}

export async function scheduleDebouncedActivityAlarm(): Promise<void> {
  await chrome.alarms.create(DEBOUNCE_ALARM_NAME, { delayInMinutes: 0.25 });
}
