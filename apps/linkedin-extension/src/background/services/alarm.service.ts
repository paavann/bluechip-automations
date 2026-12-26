import { getSettings } from '../../shared/storage.js';
import type { ExtensionSettings } from '../../shared/types.js';

export const POLL_ALARM_NAME = 'linkedin-resume-poll';
export const DEBOUNCE_ALARM_NAME = 'linkedin-activity-debounce';
export const BACKEND_TASK_ALARM_NAME = 'linkedin-backend-tasks';
export const PROPOSAL_ALARM_NAME = 'linkedin-proposal-schedule';

const PROPOSAL_SCHEDULE_CHECK_MINUTES = 5;

export async function scheduleNextPollAlarm(settings?: ExtensionSettings): Promise<void> {
  const activeSettings = settings ?? (await getSettings());
  await chrome.alarms.clear(POLL_ALARM_NAME);
  await chrome.alarms.clear(BACKEND_TASK_ALARM_NAME);
  await chrome.alarms.clear(PROPOSAL_ALARM_NAME);

  if (!activeSettings.enabled) return;

  // Use a recurring periodInMinutes alarm so polling can never stop permanently if a single cycle aborts.
  await chrome.alarms.create(POLL_ALARM_NAME, {
    delayInMinutes: activeSettings.pollIntervalMinutes,
    periodInMinutes: activeSettings.pollIntervalMinutes
  });

  // Lightweight 1-minute local backend check for queued notifications or dev backfill jobs.
  await chrome.alarms.create(BACKEND_TASK_ALARM_NAME, {
    delayInMinutes: 1,
    periodInMinutes: 1
  });

  // Independent 5-minute scheduler check for Service Marketplace proposals (respects checkIntervalMinutes cooldown).
  await chrome.alarms.create(PROPOSAL_ALARM_NAME, {
    delayInMinutes: 2,
    periodInMinutes: PROPOSAL_SCHEDULE_CHECK_MINUTES
  });
}

export async function ensurePollAlarmExists(): Promise<void> {
  const settings = await getSettings();
  if (!settings.enabled) return;

  const [existingPoll, existingTask, existingProposal] = await Promise.all([
    chrome.alarms.get(POLL_ALARM_NAME),
    chrome.alarms.get(BACKEND_TASK_ALARM_NAME),
    chrome.alarms.get(PROPOSAL_ALARM_NAME)
  ]);
  if (!existingPoll || !existingTask || !existingProposal) {
    await scheduleNextPollAlarm(settings);
  }
}

export async function scheduleDebouncedActivityAlarm(): Promise<void> {
  await chrome.alarms.create(DEBOUNCE_ALARM_NAME, { delayInMinutes: 0.25 });
}
