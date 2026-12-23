import type { CreateDraftInput, EmailDraftConfig } from '../types.js';
import {
  cleanMarkdownForPlainEmail,
  escapeHtml,
  formatCritiqueAsHtml
} from './critique-formatter.js';

export { cleanMarkdownForPlainEmail };

const DIVIDER =
  '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━';

export interface RenderedProposalEmail {
  subject: string;
  plainText: string;
  html: string;
}

export function renderProposalEmail(
  input: CreateDraftInput,
  config: EmailDraftConfig,
  hasRecipient: boolean
): RenderedProposalEmail {
  const greetingName = input.candidateName.trim().split(/\s+/)[0] || input.candidateName.trim();
  const locationLabel = input.location?.trim() || 'International';

  const subjectTags: string[] = [];
  if (!hasRecipient) subjectTags.push('[ADD EMAIL]');
  if (input.isInternational) {
    subjectTags.push(
      `[INTERNATIONAL - ${locationLabel}, ${input.yearsExperience} yrs - VERIFY PRICING]`
    );
  }
  const prefix = subjectTags.length > 0 ? `${subjectTags.join(' ')} ` : '';
  const subject = `${prefix}Resume & LinkedIn Profile Enhancement Proposal for ${input.candidateName} - Deepa`;

  const plainText = renderPlainBody(greetingName, locationLabel, input, config);
  const html = renderHtmlBody(greetingName, locationLabel, input, config);

  return { subject, plainText, html };
}

function resolveSignatureIdentity(senderName: string): { person: string; role: string } {
  const trimmed = senderName.trim();
  if (!trimmed || trimmed.toLowerCase() === 'bluechip career coaching') {
    return {
      person: 'Deepa Rajan',
      role: 'Founder & Career Strategist | Bluechip Community'
    };
  }
  return {
    person: trimmed,
    role: 'Founder & Career Strategist | Bluechip Community'
  };
}

function renderPlainBody(
  greetingName: string,
  locationLabel: string,
  input: CreateDraftInput,
  config: EmailDraftConfig
): string {
  const cleanedCritique = cleanMarkdownForPlainEmail(input.critique);
  const paymentStep = input.isInternational
    ? `2. Complete an 80% advance payment: [VERIFY INTERNATIONAL PAYMENT DETAILS — ${locationLabel}]`
    : config.upiId
      ? `2. Make a 80% advance payment to: UPI: ${config.upiId}`
      : '2. Complete the 80% advance payment as per the proposal details';

  const internationalNotice = input.isInternational
    ? [
        '',
        `[INTERNAL REVIEW BEFORE SENDING — International Profile detected (${locationLabel}, ${input.yearsExperience} yrs experience). Please fill in custom international pricing & payment details above before sending.]`
      ]
    : [];

  const identity = resolveSignatureIdentity(config.senderName);

  return [
    `Dear ${greetingName},`,
    '',
    'Greetings!!!',
    '',
    'PFA the proposal attached with the details needed to proceed further with the services.',
    '',
    'Pls share a confirmation on the services you opt-in for:',
    `- Resume Writing – ${input.resumePriceDisplay} – (${input.resumePriceNote})`,
    `- LinkedIn Optimisation – ${input.linkedinPriceDisplay} – (${input.linkedinPriceNote})`,
    ...internationalNotice,
    '',
    "To proceed, I've reviewed your resume and noticed areas for improvement that can significantly enhance its impact:",
    DIVIDER,
    cleanedCritique,
    DIVIDER,
    '',
    'Next Steps',
    '',
    'To proceed, kindly:',
    '1. Confirm which services you would like to avail',
    paymentStep,
    '3. Fill out and return the attached LinkedIn Glossary Sheet',
    '',
    'Excited to support your career journey and help you unlock high-level opportunities!',
    '',
    "Let's get started!",
    '',
    '-- ',
    'To your success,',
    identity.person,
    identity.role,
    '___________________________________________',
    ...(config.senderEmail ? [`📧 ${config.senderEmail}`] : []),
    ...(config.senderPhone ? [`📞 ${config.senderPhone}`] : []),
    '🌐 https://bluechipcircle.net/'
  ].join('\n');
}

function renderHtmlBody(
  greetingName: string,
  locationLabel: string,
  input: CreateDraftInput,
  config: EmailDraftConfig
): string {
  const paymentStepHtml = input.isInternational
    ? `2. Complete an 80% advance payment: <strong>[VERIFY INTERNATIONAL PAYMENT DETAILS — ${escapeHtml(locationLabel)}]</strong>`
    : config.upiId
      ? `2. Make a 80% advance payment to: <strong>UPI: ${escapeHtml(config.upiId)}</strong>`
      : '2. Complete the 80% advance payment as per the proposal details';

  const internationalBanner = input.isInternational
    ? `<p style="background:#fef3c7;border:1px solid #f59e0b;padding:8px 12px;border-radius:4px;"><strong>[INTERNAL REVIEW BEFORE SENDING]</strong> International Candidate (${escapeHtml(locationLabel)}, ${input.yearsExperience} yrs experience). Please verify custom pricing &amp; payment details before sending.</p>`
    : '';

  const critiqueHtml = formatCritiqueAsHtml(input.critique);
  const identity = resolveSignatureIdentity(config.senderName);
  const contactLines = [
    config.senderEmail
      ? `<div>📧 <a href="mailto:${escapeHtml(config.senderEmail)}">${escapeHtml(config.senderEmail)}</a></div>`
      : '',
    config.senderPhone ? `<div>📞 ${escapeHtml(config.senderPhone)}</div>` : '',
    '<div>🌐 <a href="https://bluechipcircle.net/">https://bluechipcircle.net/</a></div>',
    '<div style="margin-top:4px;"><a href="https://www.linkedin.com/in/deeparajan369/">LinkedIn</a> | <a href="https://www.youtube.com/@Successalchemywithdeeps">YouTube</a> | <a href="https://www.instagram.com/successalchemywithdeeps/">Instagram</a></div>'
  ]
    .filter(Boolean)
    .join('');

  return `<div dir="ltr" style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1f2937;">
<p>Dear ${escapeHtml(greetingName)},</p>
<p>Greetings!!!</p>
<p>PFA the proposal attached with the details needed to proceed further with the services.</p>
<p>Pls share a confirmation on the services you opt-in for:<br>
- <strong>Resume Writing – ${escapeHtml(input.resumePriceDisplay)}</strong> – (${escapeHtml(input.resumePriceNote)})<br>
- <strong>LinkedIn Optimisation – ${escapeHtml(input.linkedinPriceDisplay)}</strong> – (${escapeHtml(input.linkedinPriceNote)})</p>
${internationalBanner}
<p>To proceed, I've reviewed your resume and noticed areas for improvement that can significantly enhance its impact:</p>
<div style="color:#6b7280;margin:8px 0;">${DIVIDER}</div>
<div>${critiqueHtml}</div>
<div style="color:#6b7280;margin:12px 0;">${DIVIDER}</div>
<p style="font-weight:700;font-size:15px;color:#111827;margin:14px 0 6px;">Next Steps</p>
<p>To proceed, kindly:<br>
1. Confirm which services you would like to avail<br>
${paymentStepHtml}<br>
3. Fill out and return the attached LinkedIn Glossary Sheet</p>
<p>Excited to support your career journey and help you unlock high-level opportunities!</p>
<p>Let's get started!</p>
<br><span class="gmail_signature_prefix">-- </span><br>
<div>To your success,<br><strong>${escapeHtml(identity.person)}</strong><br>${escapeHtml(identity.role)}<br>___________________________________________<br><br>${contactLines}</div>
</div>`;
}
