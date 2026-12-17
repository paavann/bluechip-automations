import { SUPPORTED_RESUME_EXTENSIONS, SUPPORTED_RESUME_MIME_TYPES } from './constants.js';

const INVALID_EXACT_NAMES = new Set([
  'unknown',
  'there',
  '=',
  'n/a',
  'na',
  'undefined',
  'null',
  'none',
  'for business',
  'sponsored',
  'linkedin member'
]);

const INVALID_NAME_PATTERNS: RegExp[] = [
  /^view\b/i,
  /^profile\b/i,
  /^notification/i,
  /^dialog/i,
  /^content\b/i,
  /^submit\b/i,
  /^send\b/i,
  /^resume\s/i,
  /^search\b/i,
  /^network\b/i,
  /^thanks\b/i,
  /^business\b/i,
  /^service\b/i,
  /^marketplace\b/i,
  /^linkedin\b/i,
  /^career\b/i,
  /^interview\b/i,
  /^coaching\b/i,
  /^sponsored\b/i
];

/**
 * Validates whether an extracted LinkedIn participant header looks like a real candidate name.
 */
export function isValidCandidateName(name: string | null | undefined): boolean {
  if (!name || typeof name !== 'string') return false;

  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2 || trimmed.length > 100) return false;
  if (INVALID_EXACT_NAMES.has(trimmed.toLowerCase())) return false;
  if (INVALID_NAME_PATTERNS.some((pattern) => pattern.test(trimmed))) return false;

  const words = trimmed.split(' ').filter(Boolean);
  if (words.length < 1 || words.length > 5) return false;

  // Must contain at least two alphabetic characters overall and no URL-like tokens.
  const alphaCount = (trimmed.match(/[a-zA-ZÀ-ÿ]/g) ?? []).length;
  if (alphaCount < 2) return false;
  if (/https?:\/\/|www\.|@/i.test(trimmed)) return false;

  return true;
}

/**
 * Returns true if the filename or MIME type represents a supported resume (.pdf or .docx).
 */
export function isSupportedResumeFile(fileName: string, mimeType?: string): boolean {
  const lowerName = fileName.trim().toLowerCase();
  const hasSupportedExt = SUPPORTED_RESUME_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  if (hasSupportedExt) return true;

  if (mimeType) {
    const normalizedMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
    return (SUPPORTED_RESUME_MIME_TYPES as readonly string[]).includes(normalizedMime);
  }

  return false;
}

/**
 * Builds a stable deduplication key so the same attachment in a thread is not re-processed.
 */
export function buildResumeDedupKey(
  candidateName: string,
  fileName: string,
  threadId?: string
): string {
  const normThread = (threadId ?? '').trim().toLowerCase();
  const normName = candidateName.trim().toLowerCase().replace(/\s+/g, ' ');
  const normFile = fileName.trim().toLowerCase().replace(/\s+/g, '_');

  return normThread ? `${normThread}::${normFile}` : `${normName}::${normFile}`;
}
