import type { CreateDraftInput, EmailDraftConfig } from '../types.js';

const DIVIDER = '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━';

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
  const cleanedCritique = cleanMarkdownForPlainEmail(input.critique);

  const subjectTags: string[] = [];
  if (!hasRecipient) subjectTags.push('[ADD EMAIL]');
  if (input.isInternational) {
    subjectTags.push(
      `[INTERNATIONAL - ${locationLabel}, ${input.yearsExperience} yrs - VERIFY PRICING]`
    );
  }
  const prefix = subjectTags.length > 0 ? `${subjectTags.join(' ')} ` : '';
  const subject = `${prefix}Resume & LinkedIn Profile Enhancement Proposal for ${input.candidateName} - Deepa`;

  const plainText = renderPlainBody(greetingName, locationLabel, input, cleanedCritique, config);
  const html = renderHtmlBody(greetingName, locationLabel, input, cleanedCritique, config);

  return { subject, plainText, html };
}

export function cleanMarkdownForPlainEmail(text: string): string {
  return text
    .replace(/^#{1,3}\s+(.+)$/gm, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/_(.+?)_/g, '$1')
    .replace(/`(.+?)`/g, '$1')
    .replace(/^[*-]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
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
  cleanedCritique: string,
  config: EmailDraftConfig
): string {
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
    'RESUME CRITIQUE',
    DIVIDER,
    '',
    cleanedCritique,
    '',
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
    '',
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
  cleanedCritique: string,
  config: EmailDraftConfig
): string {
  const paymentStepHtml = input.isInternational
    ? `2. Complete an 80% advance payment: <b>[VERIFY INTERNATIONAL PAYMENT DETAILS — ${escapeHtml(locationLabel)}]</b>`
    : config.upiId
      ? `2. Make a 80% advance payment to: UPI: ${escapeHtml(config.upiId)}`
      : '2. Complete the 80% advance payment as per the proposal details';

  const internationalBanner = input.isInternational
    ? `<p style="background:#fef3c7;border:1px solid #f59e0b;padding:8px 12px;border-radius:4px;"><b>[INTERNAL REVIEW BEFORE SENDING]</b> International Candidate (${escapeHtml(locationLabel)}, ${input.yearsExperience} yrs experience). Please verify custom pricing &amp; payment details before sending.</p>`
    : '';

  const critiqueHtml = formatCritiqueAsHtml(cleanedCritique);
  const identity = resolveSignatureIdentity(config.senderName);
  const contactLines = [
    config.senderEmail
      ? `<div><b>📧 <a href="mailto:${escapeHtml(config.senderEmail)}">${escapeHtml(config.senderEmail)}</a></b></div>`
      : '',
    config.senderPhone ? `<div><b>📞 ${escapeHtml(config.senderPhone)}</b></div>` : '',
    '<div><b>🌐 <a href="https://bluechipcircle.net/">https://bluechipcircle.net/</a></b></div>',
    '<p><b><a href="https://www.linkedin.com/in/deeparajan369/">LinkedIn</a> | <a href="https://www.youtube.com/@Successalchemywithdeeps">YouTube</a> | <a href="https://www.instagram.com/successalchemywithdeeps/">Instagram</a></b></p>'
  ]
    .filter(Boolean)
    .join('');

  return `<div dir="ltr" style="font-family:arial,sans-serif;">
<p><b>Dear ${escapeHtml(greetingName)},</b></p>
<p><b>Greetings!!!</b></p>
<p><b>PFA the proposal attached with the details needed to proceed further with the services.</b></p>
<p><b>Pls share a confirmation on the services you opt-in for:</b><br>
<b>- Resume Writing – ${escapeHtml(input.resumePriceDisplay)} – (${escapeHtml(input.resumePriceNote)})</b><br>
<b>- LinkedIn Optimisation – ${escapeHtml(input.linkedinPriceDisplay)} – (${escapeHtml(input.linkedinPriceNote)})</b></p>
${internationalBanner}
<p><b>To proceed, I've reviewed your resume and noticed areas for improvement that can significantly enhance its impact:</b></p>
<div>${DIVIDER}<br><b>RESUME CRITIQUE</b><br>${DIVIDER}</div>
<div>${critiqueHtml}</div>
<div>${DIVIDER}</div>
<p><b>Next Steps</b></p>
<p><b>To proceed, kindly:<br>
1. Confirm which services you would like to avail<br>
${paymentStepHtml}<br>
3. Fill out and return the attached LinkedIn Glossary Sheet</b></p>
<p><b>Excited to support your career journey and help you unlock high-level opportunities!</b></p>
<p><b>Let's get started!</b></p>
<br><span class="gmail_signature_prefix">-- </span><br>
<div><b>To your success,</b><br><b>${escapeHtml(identity.person)}<br>${escapeHtml(identity.role)}</b><br><b>___________________________________________</b><br><br>${contactLines}</div>
</div>`;
}

function formatCritiqueAsHtml(critique: string): string {
  const lines = critique.split(/\r?\n/);
  const htmlChunks: string[] = [];
  let inList = false;

  const closeList = (): void => {
    if (inList) {
      htmlChunks.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      closeList();
      htmlChunks.push(`<h3>${escapeHtml(line)}</h3>`);
      continue;
    }
    if (/^[•*-]\s+/.test(line)) {
      if (!inList) {
        htmlChunks.push('<ul>');
        inList = true;
      }
      htmlChunks.push(`<li>${escapeHtml(line.replace(/^[•*-]\s+/, ''))}</li>`);
      continue;
    }
    closeList();
    htmlChunks.push(`<p>${escapeHtml(line)}</p>`);
  }

  closeList();
  return htmlChunks.join('');
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
