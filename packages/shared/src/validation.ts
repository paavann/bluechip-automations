import {
  LINKEDIN_URLS,
  SUPPORTED_RESUME_EXTENSIONS,
  SUPPORTED_RESUME_MIME_TYPES
} from './constants.js';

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

const INVALID_MARKETPLACE_PHRASES = [
  'my network',
  'career development',
  'career coaching',
  'resume writing',
  'interview preparation',
  'linkedin profile',
  'profile optimization',
  'career services',
  'job search',
  'professional development',
  'skill development',
  'business consulting',
  'project management',
  'digital marketing',
  'software development',
  'data analysis',
  'graphic design',
  'content writing',
  'web development',
  'submit proposal',
  'send proposal',
  'no thanks',
  'dialog content',
  'see more',
  'show more',
  'view profile',
  'service request',
  'project details',
  'delivery time',
  'project description',
  'requirements',
  'small business',
  'large business',
  'enterprise',
  'startup'
];

const PROPOSAL_NAME_WORD_PATTERNS: RegExp[] = [
  /^[A-Z][a-zÀ-ÿ]+$/,
  /^[A-Z]+$/,
  /^[A-Z]\.?$/,
  /^\.[A-Z]$/,
  /^[A-Z][a-zÀ-ÿ]*[A-Z][a-zÀ-ÿ]*$/,
  /^[a-zÀ-ÿ]+$/
];

function isValidProposalNameWord(word: string): boolean {
  if (!word) return false;
  if (PROPOSAL_NAME_WORD_PATTERNS.some((pattern) => pattern.test(word))) {
    return true;
  }
  if (word.includes('-') || word.includes("'")) {
    const parts = word.split(/[-']/).filter(Boolean);
    return (
      parts.length > 0 &&
      parts.every((part) => PROPOSAL_NAME_WORD_PATTERNS.some((pattern) => pattern.test(part)))
    );
  }
  return false;
}

/**
 * Validates whether an extracted Service Marketplace modal name looks like a real person's name
 * rather than LinkedIn UI labels, service category headings, or placeholder tokens.
 */
export function isValidProposalRecipientName(
  name: string | null | undefined,
  options?: { allowSingleWord?: boolean; senderName?: string | null }
): boolean {
  if (!isValidCandidateName(name)) return false;

  const trimmed = (name ?? '').trim().replace(/\s+/g, ' ');
  const lower = trimmed.toLowerCase();
  if (INVALID_MARKETPLACE_PHRASES.some((phrase) => lower.includes(phrase))) {
    return false;
  }

  const normalizedSender = (options?.senderName ?? '').trim().toLowerCase();
  if (normalizedSender && lower === normalizedSender) {
    return false;
  }

  const words = trimmed.split(' ').filter(Boolean);
  const minWords = options?.allowSingleWord ? 1 : 2;
  if (words.length < minWords || words.length > 4) return false;

  if (words.some((word) => /^\d+$/.test(word))) return false;
  if (/[!@#$%^&*()_+=,[\]{};:"\\|/<>?`~]/.test(trimmed)) return false;
  if (!words.some((word) => word.length >= 2)) return false;

  return words.every((word) => isValidProposalNameWord(word));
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

/**
 * Builds a direct LinkedIn Messaging conversation URL when `threadId` is a canonical
 * `2-...` thread token captured from LinkedIn's URL bar (never synthetic slugs or URNs).
 */
export function buildLinkedInThreadUrl(threadId: string | null | undefined): string | null {
  const trimmed = (threadId ?? '').trim();
  if (!/^2-[A-Za-z0-9+/_-]{12,}={0,2}$/.test(trimmed)) {
    return null;
  }
  return `${LINKEDIN_URLS.MESSAGING}thread/${trimmed}/`;
}
