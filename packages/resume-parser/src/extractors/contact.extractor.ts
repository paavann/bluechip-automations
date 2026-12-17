import type { FallbackContactExtraction } from '../types.js';

const RESUME_SIGNAL_PATTERN = /(experience|education|skills|work|project|email|phone|summary)/i;
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_PATTERN = /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4,5}\b/g;

export function isResumeReadable(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 100 && RESUME_SIGNAL_PATTERN.test(trimmed);
}

export function extractEmailFallback(text: string): string | null {
  const matches = text.match(EMAIL_PATTERN);
  return matches?.[0]?.trim() ?? null;
}

export function extractPhoneFallback(text: string): string | null {
  const matches = text.match(PHONE_PATTERN) ?? [];
  for (const raw of matches) {
    const cleaned = raw.trim();
    const digitsOnly = cleaned.replace(/\D/g, '');
    // Reject short codes, pincodes, or year ranges (e.g. 2018-2022 -> 20182022 is 8 digits).
    if (digitsOnly.length < 10 || digitsOnly.length > 15) continue;
    if (/^(?:19|20)\d{2}(?:19|20)\d{2}$/.test(digitsOnly)) continue;
    return cleaned;
  }
  return null;
}

export function extractExperienceYearsFallback(text: string): number {
  const patterns: RegExp[] = [
    /(\d{1,2})\s*\+?\s*years?[\s\w]{0,25}experience/gi,
    /experience[\s:\w]{0,25}(\d{1,2})\s*\+?\s*years?/gi
  ];

  let maxYears = 0;
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const parsed = Number.parseInt(match[1] ?? '', 10);
      if (Number.isFinite(parsed) && parsed > maxYears && parsed < 50) {
        maxYears = parsed;
      }
    }
  }
  return maxYears;
}

export function extractContactFallback(text: string): FallbackContactExtraction {
  return {
    email: extractEmailFallback(text),
    phone: extractPhoneFallback(text),
    yearsExperience: extractExperienceYearsFallback(text)
  };
}
