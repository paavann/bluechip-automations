import { BLUECHIP_LAUNCHPAD_URL, BLUECHIP_WHATSAPP_URL } from './constants.js';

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

const DEFAULT_FRESHER_INTRO = [
  "I reviewed your resume and see strong potential. The main gap isn't your experience, but how your skills, projects, internships, and achievements are being presented.",
  'Your resume currently feels more academic than recruiter-focused. With better ATS optimization, project storytelling, keywords, and measurable impact, you can improve your chances of getting shortlisted.'
].join('\n\n');

const DEFAULT_EXPERIENCED_INTRO = [
  "I reviewed your resume and see a solid career foundation. The main gap isn't your background, but how clearly your domain positioning, leadership ownership, and measurable impact come through to recruiters.",
  'Strengthening your executive summary, ATS keywords, and quantified achievements will make your profile stand out immediately for your target roles.'
].join('\n\n');

const LAUNCHPAD_SERVICE_BULLETS = [
  'I can help you with:',
  '• Career Strategy & Growth Planning',
  '• LinkedIn Profile Optimization',
  '• ATS-Friendly Resume Revamp',
  '• Personal Branding',
  '• Job Search & Interview Preparation',
  '• Learn 6 months of practical work in just 6 hours using real-time tools and hands-on guidance'
].join('\n');

export function buildDefaultPersonalizedIntro(
  yearsExperience = 0,
  coreAim?: string | null
): string {
  const aimClause = coreAim?.trim() ? ` as you target ${coreAim.trim()}` : '';
  if (yearsExperience <= 2) {
    return aimClause
      ? [
          `I reviewed your resume and see strong potential${aimClause}. The main gap isn't your potential, but how your skills, projects, internships, and achievements are being presented.`,
          'Your resume currently feels more academic than recruiter-focused. With better ATS optimization, project storytelling, keywords, and measurable impact, you can improve your chances of getting shortlisted.'
        ].join('\n\n')
      : DEFAULT_FRESHER_INTRO;
  }

  return aimClause
    ? [
        `I reviewed your resume and see strong potential${aimClause}. With ${yearsExperience}+ years of experience, the main gap is turning daily responsibilities into clear, recruiter-focused outcomes.`,
        'With sharper positioning, ATS keyword alignment, and measurable business impact, you can significantly improve your shortlist rate for senior interviews.'
      ].join('\n\n')
    : DEFAULT_EXPERIENCED_INTRO;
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
    'I have also shared a detailed resume critique and proposal to your email — please review it and let me know how you would like to proceed.',
    '',
    LAUNCHPAD_SERVICE_BULLETS,
    '',
    'To understand what recruiters really look for and how to position yourself effectively, I recommend attending my Bluechip Career Launchpad.',
    '',
    `Register yourself here for more info: ${BLUECHIP_LAUNCHPAD_URL}`,
    '',
    `You can join the WhatsApp Community for more such resources and guidance: ${BLUECHIP_WHATSAPP_URL}`,
    '',
    'Best Regards,',
    'Deepa Rajan',
    'AI Career Strategist & Coach'
  ].join('\n');
}
