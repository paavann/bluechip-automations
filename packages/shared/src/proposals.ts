import { PROPOSAL_DEFAULTS } from './constants.js';
import { extractFirstName } from './notifications.js';

export interface ServiceProposalMessageOptions {
  recipientName: string | null | undefined;
  senderName?: string | null;
  senderPhone?: string | null;
  senderEmail?: string | null;
}

/**
 * Builds the personalized Service Marketplace proposal pitch ported from the original Step 7 template.
 */
export function buildServiceProposalMessage(options: ServiceProposalMessageOptions): string {
  const recipient = (options.recipientName ?? '').trim() || 'there';
  const senderName = (options.senderName ?? '').trim() || PROPOSAL_DEFAULTS.SENDER_NAME;
  const senderPhone = (options.senderPhone ?? '').trim();
  const senderEmail = (options.senderEmail ?? '').trim();

  const signatureLines = ['Cheers,', senderName];
  if (senderPhone) signatureLines.push(`Ph: ${senderPhone}`);
  if (senderEmail) signatureLines.push(`Write to: ${senderEmail}`);

  return [
    `Hello ${recipient},`,
    '',
    'Greetings!!!',
    '',
    'Are you tired of your resume getting lost in the shuffle?',
    '',
    'Did you know that 85% of resumes are rejected by Applicant Tracking Systems (ATS)?',
    '',
    'As a seasoned career coach with 15+ years of experience, I help ambitious professionals like you craft ATS-friendly resumes and LinkedIn profiles that showcase your strengths and achievements.',
    '',
    "Whether you're a C-level executive, leadership aspirant, or mid-career professional, my expert services will help you:",
    '',
    '• Stand out in a competitive job market',
    '• Increase your visibility to recruiters and hiring managers',
    '• Boost your confidence and career growth',
    '',
    'Ready to transform your career?',
    '',
    "Let's get started!",
    '',
    "Share your resume and contact details, and I'll be in touch to discuss how my personalized services can help you achieve your career goals.",
    '',
    'Services Offered:',
    '• Resume Writing',
    '• LinkedIn Profile Optimization',
    '• Career Coaching',
    '• Interview Preparation',
    '',
    'Looking forward to empowering your career success!',
    '',
    ...signatureLines
  ].join('\n');
}

export function normalizePersonName(name: string | null | undefined): string {
  return (name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Fuzzy name matching used by Step 8 follow-ups to match Service Marketplace names to inbox threads.
 */
export function namesAreSimilar(nameA: string | null | undefined, nameB: string | null | undefined): boolean {
  const a = normalizePersonName(nameA);
  const b = normalizePersonName(nameB);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;

  const partsA = a.split(' ').filter((part) => part.length > 2);
  const partsB = b.split(' ').filter((part) => part.length > 2);
  if (partsA.length === 0 || partsB.length === 0) return false;

  if (
    partsA.length >= 2 &&
    partsB.length >= 2 &&
    partsA[0] === partsB[0] &&
    partsA[partsA.length - 1] === partsB[partsB.length - 1]
  ) {
    return true;
  }

  return partsA.some((pa) =>
    partsB.some((pb) => pa === pb || (pa.length >= 4 && pb.length >= 4 && (pa.includes(pb) || pb.includes(pa))))
  );
}

/**
 * Matches sent proposal messages created automatically by LinkedIn Service Marketplace
 * or typed via the proposal modal template.
 */
export function isProposalSentMessageText(text: string): boolean {
  const lower = text.toLowerCase();
  const hasLinkedInMarketplaceCard =
    lower.includes('please take a look at my proposal') &&
    lower.includes('interested in working with me');
  const hasProposalBodyMarker =
    lower.includes('greetings!!!') &&
    (lower.includes('applicant tracking systems') || lower.includes('share your resume and contact details'));

  return hasLinkedInMarketplaceCard || hasProposalBodyMarker;
}

export function isFollowupAlreadySentText(text: string, configuredFollowup?: string): boolean {
  const lower = text.toLowerCase();
  if (
    lower.includes('pls share your resume') ||
    lower.includes('share your resume to proceed') ||
    lower.includes('hi, pls share') ||
    lower.includes('shared a detailed resume critique') ||
    lower.includes('shared a detailed mail')
  ) {
    return true;
  }

  const normalizedCustom = (configuredFollowup ?? '').trim().toLowerCase();
  return normalizedCustom.length >= 10 && lower.includes(normalizedCustom);
}

export function buildProposalLeadId(cardId: string, clientName: string, submittedAt: string): string {
  const normalizedCard = cardId.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 64);
  const normalizedName = extractFirstName(clientName).toLowerCase().replace(/[^a-z0-9]+/g, '');
  const stamp = Date.parse(submittedAt) || Date.now();
  return `prop_${normalizedName || 'lead'}_${normalizedCard || stamp}`;
}
