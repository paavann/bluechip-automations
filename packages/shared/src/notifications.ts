export function extractFirstName(fullName: string | null | undefined): string {
  const trimmed = (fullName ?? '').trim();
  if (!trimmed) return 'there';
  const first = trimmed.split(/\s+/)[0];
  return first && first.length > 0 ? first : 'there';
}

export interface LinkedInFollowupMessageOptions {
  firstName?: string | null;
  candidateName?: string | null;
  yearsExperience?: number;
  coreAim?: string | null;
  personalizedIntro?: string | null;
}

export function buildDefaultPersonalizedIntro(
  yearsExperience = 0,
  coreAim?: string | null
): string {
  const aimClause = coreAim?.trim() ? ` for ${coreAim.trim()}` : '';
  if (yearsExperience <= 2) {
    return `I reviewed your resume${aimClause} — you have strong potential, though your skills and projects need sharper recruiter-focused positioning.`;
  }

  return `I reviewed your resume${aimClause} — your ${yearsExperience}+ years of experience are strong, though your leadership scope and measurable outcomes can be positioned much more clearly.`;
}

export function buildLinkedInFollowupMessage(
  firstNameOrOptions: string | null | undefined | LinkedInFollowupMessageOptions,
  candidateName?: string | null
): string {
  const opts: LinkedInFollowupMessageOptions =
    typeof firstNameOrOptions === 'object' && firstNameOrOptions !== null
      ? firstNameOrOptions
      : { firstName: firstNameOrOptions, candidateName };

  const name = (opts.firstName ?? '').trim() || extractFirstName(opts.candidateName);
  const intro =
    (opts.personalizedIntro ?? '').trim() ||
    buildDefaultPersonalizedIntro(opts.yearsExperience ?? 0, opts.coreAim);

  return [
    `Hi ${name},`,
    '',
    intro,
    '',
    "I've shared a detailed resume critique and service proposal to your email — please check your inbox (and spam/promotions) and reply there to proceed.",
    '',
    'Best,',
    'Deepa Rajan'
  ].join('\n');
}
