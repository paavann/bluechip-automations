import { getSettings } from '../../shared/storage.js';
import type { ExtensionSettings } from '../../shared/types.js';

export const POLL_ALARM_NAME = 'linkedin-resume-poll';
export const DEBOUNCE_ALARM_NAME = 'linkedin-activity-debounce';

export async function scheduleNextPollAlarm(settings?: ExtensionSettings): Promise<void> {
  const activeSettings = settings ?? (await getSettings());
  await chrome.alarms.clear(POLL_ALARM_NAME);

  if (!activeSettings.enabled) return;

  // Add 0-90 seconds of random jitter so polling never fires at an exact robotic cadence.
  const jitterMinutes = Math.random() * 1.5;
  await chrome.alarms.create(POLL_ALARM_NAME, {
    delayInMinutes: activeSettings.pollIntervalMinutes + jitterMinutes
  });
}

export async function scheduleDebouncedActivityAlarm(): Promise<void> {
  await chrome.alarms.create(DEBOUNCE_ALARM_NAME, { delayInMinutes: 0.2 });
}
