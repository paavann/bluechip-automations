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

const WEEKDAY_PATTERN =
  /^(mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday)$/i;

const MS_PER_DAY = 86_400_000;

/**
 * Parses LinkedIn sidebar timestamps ("4:21 PM", "Yesterday", "Mon", "Nov 25", "Nov 6, 2025")
 * and returns true only if the message falls within `maxAgeDays` from `now`.
 */
export function isLinkedInTimestampWithinMaxAge(
  rawTimestamp: string | null | undefined,
  maxAgeDays = 30,
  now = new Date()
): boolean {
  const text = (rawTimestamp ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return true;

  // Same-day clock time ("4:21 PM", "16:21") or relative ("Today", "Just now", "2h", "3d")
  if (/^\d{1,2}:\d{2}(?:\s*[ap]m)?$/i.test(text)) return true;
  if (/^(today|just now|now)$/i.test(text)) return true;
  if (/^yesterday$/i.test(text)) return maxAgeDays >= 1;
  if (WEEKDAY_PATTERN.test(text)) return maxAgeDays >= 7;

  const relMatch = text.match(/^(\d+)\s*([mhdw])$/i);
  if (relMatch) {
    const value = Number.parseInt(relMatch[1] ?? '0', 10);
    const unit = (relMatch[2] ?? '').toLowerCase();
    const ageDays = unit === 'w' ? value * 7 : unit === 'd' ? value : 0;
    return ageDays <= maxAgeDays;
  }

  const parsedDate = parseLinkedInCalendarDate(text, now);
  if (!parsedDate) return true;

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const ageDays = (startOfToday.getTime() - parsedDate.getTime()) / MS_PER_DAY;
  return ageDays <= maxAgeDays;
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
