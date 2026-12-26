const HONORIFIC_TOKENS = new Set(['ca', 'dr', 'er', 'mr', 'ms', 'mrs', 'prof', 'adv', 'cs']);

/**
 * Distinguishes real LinkedIn thread identifiers (`2-...` base64 tokens or URNs)
 * from synthetic name-slug fallbacks like `"ashoka-nerlige-gowda"`.
 */
export function isRealLinkedInThreadId(threadId: string | null | undefined): boolean {
  const trimmed = (threadId ?? '').trim();
  if (!trimmed) return false;
  if (/^urn:/i.test(trimmed)) return true;
  if (/^2-[A-Za-z0-9+/_-]{12,}={0,2}$/.test(trimmed)) return true;
  return false;
}

/**
 * Extracts LinkedIn's canonical thread ID from `/messaging/thread/<id>/` URLs.
 */
export function extractThreadIdFromMessagingUrl(url: string): string | null {
  const match = url.match(/\/messaging\/thread\/([^/?#]+)/);
  if (!match?.[1]) return null;
  const candidate = match[1].trim();
  if (!candidate || candidate.toLowerCase() === 'new') return null;
  return candidate;
}

/**
 * Normalizes a LinkedIn participant name into clean lowercase tokens,
 * stripping parenthetical notes, apostrophes, and punctuation while preserving initials.
 */
export function normalizeStrictNameTokens(
  name: string | null | undefined,
  stripHonorifics = false
): string[] {
  const cleaned = (name ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/['’`]/g, '')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .trim()
    .toLowerCase();

  if (!cleaned) return [];
  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (!stripHonorifics || tokens.length < 2) return tokens;

  const withoutHonorifics = tokens.filter(
    (token, index) => !(index === 0 && HONORIFIC_TOKENS.has(token))
  );
  return withoutHonorifics.length > 0 ? withoutHonorifics : tokens;
}

export interface StrictNameMatchOptions {
  allowInitialSurname?: boolean;
}

/**
 * Checks whether two LinkedIn participant names strictly refer to the same person.
 * Never allows single shared words (e.g. `"Pavan Kumar"` vs `"Sharath Kumar"`) or
 * substring containment inside words (e.g. `"Ashok"` inside `"Ashoka"` or `"Arif"` inside `"Shariffuddin"`).
 */
export function isStrictCandidateThreadMatch(
  actualName: string | null | undefined,
  targetName: string | null | undefined,
  options: StrictNameMatchOptions = {}
): boolean {
  const rawA = normalizeStrictNameTokens(actualName, false);
  const rawB = normalizeStrictNameTokens(targetName, false);
  if (rawA.length === 0 || rawB.length === 0) return false;
  if (rawA.join(' ') === rawB.join(' ')) return true;

  const tokensA = normalizeStrictNameTokens(actualName, true);
  const tokensB = normalizeStrictNameTokens(targetName, true);
  if (tokensA.join(' ') === tokensB.join(' ')) return true;

  // Same tokens re-ordered (e.g., "Panchamukhi Sri Chaitanya" vs "Sri Chaitanya Panchamukhi").
  if (tokensA.length >= 2 && tokensA.length === tokensB.length) {
    const hasSubstantialToken = tokensA.some((t) => t.length >= 3);
    if (hasSubstantialToken && haveIdenticalTokenMultiset(tokensA, tokensB)) {
      return true;
    }
  }

  // Omitted middle names (e.g. "Alya' Shariffuddin" vs full legal name "Alya' ... Shariffuddin"):
  // require at least 2 tokens, exact first & last token match, and every shorter token present verbatim.
  const [shorter, longer] =
    tokensA.length <= tokensB.length ? [tokensA, tokensB] : [tokensB, tokensA];
  if (shorter.length >= 2 && longer.length > shorter.length) {
    const substantialCount = shorter.filter((t) => t.length >= 3).length;
    const endsMatchExactly =
      shorter[0] === longer[0] && shorter[shorter.length - 1] === longer[longer.length - 1];
    if (substantialCount >= 2 && endsMatchExactly && allTokensPresentVerbatim(shorter, longer)) {
      return true;
    }
  }

  // Optional Service Marketplace card abbreviation support: exact first name (>= 3 chars)
  // plus single-letter initial matching the start of the full surname ("Pratiksha S." vs "Pratiksha Sawardekar").
  if (options.allowInitialSurname && tokensA.length === 2 && tokensB.length === 2) {
    const [firstA, surnameA] = tokensA;
    const [firstB, surnameB] = tokensB;
    if (firstA && firstB && surnameA && surnameB && firstA.length >= 3 && firstA === firstB) {
      if (
        (surnameA.length === 1 && surnameB.startsWith(surnameA)) ||
        (surnameB.length === 1 && surnameA.startsWith(surnameB))
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Exact normalized full-name equality check, used to prefer exact matches over subset/order matches.
 */
export function isExactCandidateNameMatch(
  actualName: string | null | undefined,
  targetName: string | null | undefined
): boolean {
  const tokensA = normalizeStrictNameTokens(actualName, true);
  const tokensB = normalizeStrictNameTokens(targetName, true);
  return tokensA.length > 0 && tokensA.join(' ') === tokensB.join(' ');
}

/**
 * Strips LinkedIn screen-reader presence and profile headline text appended inside
 * `.msg-thread__link-to-profile` (e.g. `"Anuj Sharma Status is offline Staff Engineer..."`).
 */
export function cleanLinkedInHeaderName(rawHeader: string | null | undefined): string {
  return (rawHeader ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\s+Status\s+is\s+(?:offline|online|reachable|idle|away|busy)\b[\s\S]*$/i, '')
    .trim();
}

function haveIdenticalTokenMultiset(a: string[], b: string[]): boolean {
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((token, index) => token === sortedB[index]);
}

function allTokensPresentVerbatim(subset: string[], superset: string[]): boolean {
  const remaining = [...superset];
  for (const token of subset) {
    const matchIndex = remaining.indexOf(token);
    if (matchIndex === -1) return false;
    remaining.splice(matchIndex, 1);
  }
  return true;
}
