import { MAX_BACKFILL_MONTHS } from './constants.js';

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11
};

const WEEKDAYS: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6
};

const MS_PER_DAY = 86_400_000;

export type BackfillRangeValidation =
  | {
      valid: true;
      startDate: Date;
      endDate: Date;
      startIso: string;
      endIso: string;
    }
  | {
      valid: false;
      error: string;
    };

/**
 * Parses a YYYY-MM-DD calendar date string strictly into local midnight.
 */
export function parseIsoDateOnly(value: string | null | undefined): Date | null {
  const trimmed = (value ?? '').trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const year = Number.parseInt(match[1] ?? '', 10);
  const month = Number.parseInt(match[2] ?? '', 10);
  const day = Number.parseInt(match[3] ?? '', 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const candidate = new Date(year, month - 1, day);
  if (
    candidate.getFullYear() !== year ||
    candidate.getMonth() !== month - 1 ||
    candidate.getDate() !== day
  ) {
    return null;
  }

  return candidate;
}

/**
 * Formats a Date as YYYY-MM-DD using local calendar components.
 */
export function formatIsoDateOnly(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns true if an ISO/parseable timestamp falls on the same local calendar day as `reference`.
 */
export function isTimestampOnLocalDate(
  timestamp: string | null | undefined,
  reference = new Date()
): boolean {
  if (!timestamp) return false;
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return false;
  return formatIsoDateOnly(parsed) === formatIsoDateOnly(reference);
}

/**
 * Adds calendar months while clamping end-of-month overflow (e.g. Nov 30 + 3 months -> Feb 28/29).
 */
export function addCalendarMonths(date: Date, months: number): Date {
  const targetMonthIndex = date.getMonth() + months;
  const targetYear = date.getFullYear() + Math.floor(targetMonthIndex / 12);
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12;
  const daysInTargetMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate();
  const clampedDay = Math.min(date.getDate(), daysInTargetMonth);
  return new Date(targetYear, normalizedMonth, clampedDay);
}

/**
 * Validates that startDate <= endDate and span is at most MAX_BACKFILL_MONTHS (3 months).
 */
export function validateBackfillDateRange(
  startDateInput: string,
  endDateInput: string
): BackfillRangeValidation {
  const startDate = parseIsoDateOnly(startDateInput);
  if (!startDate) {
    return { valid: false, error: 'Invalid startDate. Expected YYYY-MM-DD.' };
  }

  const endDate = parseIsoDateOnly(endDateInput);
  if (!endDate) {
    return { valid: false, error: 'Invalid endDate. Expected YYYY-MM-DD.' };
  }

  if (startDate.getTime() > endDate.getTime()) {
    return { valid: false, error: 'startDate must be on or before endDate.' };
  }

  const maxAllowedEnd = addCalendarMonths(startDate, MAX_BACKFILL_MONTHS);
  if (endDate.getTime() > maxAllowedEnd.getTime()) {
    return {
      valid: false,
      error: `Date range cannot exceed ${MAX_BACKFILL_MONTHS} months (max end date for ${formatIsoDateOnly(startDate)} is ${formatIsoDateOnly(maxAllowedEnd)}).`
    };
  }

  return {
    valid: true,
    startDate,
    endDate,
    startIso: formatIsoDateOnly(startDate),
    endIso: formatIsoDateOnly(endDate)
  };
}

/**
 * Parses LinkedIn sidebar timestamps ("4:21 PM", "Yesterday", "Mon", "Nov 25", "Nov 6, 2025")
 * into a local midnight calendar Date. Returns null if unrecognized or blank.
 */
export function parseLinkedInTimestampDate(
  rawTimestamp: string | null | undefined,
  now = new Date()
): Date | null {
  const text = (rawTimestamp ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return null;

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (/^\d{1,2}:\d{2}(?:\s*[ap]m)?$/i.test(text)) return startOfToday;
  if (/^(today|just now|now)$/i.test(text)) return startOfToday;
  if (/^yesterday$/i.test(text)) return new Date(startOfToday.getTime() - MS_PER_DAY);

  const weekdayIndex = WEEKDAYS[text.toLowerCase()];
  if (weekdayIndex !== undefined) {
    const diff = (startOfToday.getDay() - weekdayIndex + 7) % 7 || 7;
    return new Date(startOfToday.getTime() - diff * MS_PER_DAY);
  }

  const relMatch = text.match(/^(\d+)\s*(mo|mos|[mhdw])$/i);
  if (relMatch) {
    const value = Number.parseInt(relMatch[1] ?? '0', 10);
    const unit = (relMatch[2] ?? '').toLowerCase();
    if (unit === 'mo' || unit === 'mos') {
      return addCalendarMonths(startOfToday, -value);
    }
    const ageDays = unit === 'w' ? value * 7 : unit === 'd' ? value : 0;
    return new Date(startOfToday.getTime() - ageDays * MS_PER_DAY);
  }

  return parseLinkedInCalendarDate(text, now);
}

/**
 * Returns true if a LinkedIn sidebar timestamp falls within `maxAgeDays` from `now`.
 */
export function isLinkedInTimestampWithinMaxAge(
  rawTimestamp: string | null | undefined,
  maxAgeDays = 30,
  now = new Date()
): boolean {
  const parsedDate = parseLinkedInTimestampDate(rawTimestamp, now);
  if (!parsedDate) return true;

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const ageDays = (startOfToday.getTime() - parsedDate.getTime()) / MS_PER_DAY;
  return ageDays <= maxAgeDays;
}

/**
 * Returns true only when the timestamp parses cleanly and is strictly older than `startDate`.
 */
export function isLinkedInTimestampBeforeDate(
  rawTimestamp: string | null | undefined,
  startDate: Date,
  now = new Date()
): boolean {
  const parsedDate = parseLinkedInTimestampDate(rawTimestamp, now);
  if (!parsedDate) return false;

  const startBoundary = new Date(
    startDate.getFullYear(),
    startDate.getMonth(),
    startDate.getDate()
  );
  return parsedDate.getTime() < startBoundary.getTime();
}

/**
 * Returns true when the LinkedIn sidebar timestamp falls inclusively inside [startDate, endDate].
 */
export function isLinkedInTimestampInRange(
  rawTimestamp: string | null | undefined,
  startDate: Date,
  endDate: Date,
  now = new Date()
): boolean {
  const parsedDate = parseLinkedInTimestampDate(rawTimestamp, now);
  if (!parsedDate) return false;

  const startBoundary = new Date(
    startDate.getFullYear(),
    startDate.getMonth(),
    startDate.getDate()
  );
  const endBoundary = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
  const time = parsedDate.getTime();
  return time >= startBoundary.getTime() && time <= endBoundary.getTime();
}

function parseLinkedInCalendarDate(text: string, now: Date): Date | null {
  // Format: "Nov 6, 2025" or "Nov 25"
  const monthFirst = text.match(/^([A-Za-z]+)\s+(\d{1,2})(?:,\s*(\d{4}))?$/);
  if (monthFirst) {
    const month = MONTHS[(monthFirst[1] ?? '').toLowerCase()];
    const day = Number.parseInt(monthFirst[2] ?? '', 10);
    const year = monthFirst[3] ? Number.parseInt(monthFirst[3], 10) : null;
    if (month !== undefined && day >= 1 && day <= 31) {
      return resolveCalendarDate(year, month, day, now);
    }
  }

  // Format: "6 Nov 2025" or "25 Nov"
  const dayFirst = text.match(/^(\d{1,2})\s+([A-Za-z]+)(?:,?\s*(\d{4}))?$/);
  if (dayFirst) {
    const day = Number.parseInt(dayFirst[1] ?? '', 10);
    const month = MONTHS[(dayFirst[2] ?? '').toLowerCase()];
    const year = dayFirst[3] ? Number.parseInt(dayFirst[3], 10) : null;
    if (month !== undefined && day >= 1 && day <= 31) {
      return resolveCalendarDate(year, month, day, now);
    }
  }

  return null;
}

function resolveCalendarDate(
  explicitYear: number | null,
  month: number,
  day: number,
  now: Date
): Date {
  if (explicitYear !== null) {
    return new Date(explicitYear, month, day);
  }

  // Handle Jan/Dec year rollover when LinkedIn omits the year (e.g. "Dec 20" seen in Jan).
  const candidate = new Date(now.getFullYear(), month, day);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (candidate.getTime() > tomorrow.getTime()) {
    candidate.setFullYear(now.getFullYear() - 1);
  }
  return candidate;
}
