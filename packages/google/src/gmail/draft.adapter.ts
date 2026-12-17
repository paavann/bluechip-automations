import fs from 'node:fs';
import path from 'node:path';
import { google } from 'googleapis';
import { createGoogleOAuthClient } from '../auth/oauth.client.js';
import type {
  CreateDraftInput,
  CreateDraftResult,
  EmailDraftConfig,
  GoogleOAuthConfig
} from '../types.js';

export class GmailDraftAdapter {
  private readonly oauthConfig: GoogleOAuthConfig;
  private readonly emailConfig: EmailDraftConfig;

  constructor(oauthConfig: GoogleOAuthConfig, emailConfig: EmailDraftConfig) {
    this.oauthConfig = oauthConfig;
    this.emailConfig = emailConfig;
  }

  async createDraft(input: CreateDraftInput): Promise<CreateDraftResult> {
    const auth = createGoogleOAuthClient(this.oauthConfig);
    if (!auth) {
      return { success: false, error: 'Google OAuth token not configured or missing' };
    }

    const gmail = google.gmail({ version: 'v1', auth });
    const recipient = input.candidateEmail || this.emailConfig.fallbackRecipientEmail || '';
    const cleanedCritique = cleanMarkdownForPlainEmail(input.critique);
    const body = renderProposalEmailBody({
      candidateName: input.candidateName,
      resumePriceInr: input.resumePriceInr,
      linkedinPriceInr: input.linkedinPriceInr,
      critique: cleanedCritique,
      config: this.emailConfig
    });

    const subjectPrefix = recipient ? '' : '[ADD EMAIL] ';
    const subject = `${subjectPrefix}Resume & LinkedIn Profile Enhancement Proposal for ${input.candidateName}`;

    const raw = buildMimeMessage({
      to: recipient,
      subject,
      body,
      attachmentPath: this.emailConfig.glossaryAttachmentPath
    });

    try {
      const res = await gmail.users.drafts.create({
        userId: 'me',
        requestBody: {
          message: { raw }
        }
      });

      const draftId = res.data.id ?? undefined;
      return {
        success: Boolean(draftId),
        draftId,
        draftLink: draftId ? `https://mail.google.com/mail/u/0/#drafts/${draftId}` : undefined
      };
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Failed to create Gmail draft'
      };
    }
  }
}

export function cleanMarkdownForPlainEmail(text: string): string {
  return text
    .replace(/^#{1,3}\s+(.+)$/gm, (_, heading: string) => heading.toUpperCase())
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/_(.+?)_/g, '$1')
    .replace(/`(.+?)`/g, '$1')
    .replace(/^[*-]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function renderProposalEmailBody(params: {
  candidateName: string;
  resumePriceInr: number;
  linkedinPriceInr: number;
  critique: string;
  config: EmailDraftConfig;
}): string {
  const { candidateName, resumePriceInr, linkedinPriceInr, critique, config } = params;
  const paymentLine = config.upiId
    ? `2. Make an 80% advance payment to: UPI: ${config.upiId}`
    : '2. Complete the advance payment per the attached details';

  const footerLines = [config.senderName, config.senderPhone, config.senderEmail].filter(Boolean);

  return [
    `Dear ${candidateName},`,
    '',
    'Greetings!!!',
    '',
    'Please find below the resume review and details needed to proceed further with our services.',
    '',
    'Please share confirmation on the services you would like to opt in for:',
    `- Resume Writing - Rs ${resumePriceInr}/- INR (Customised, result-oriented resume aligned to your target roles)`,
    `- LinkedIn Optimisation - Rs ${linkedinPriceInr}/- INR (Position yourself and stand out to recruiters)`,
    '',
    "To proceed, I've reviewed your resume and noticed key areas for improvement:",
    '------------------------------------------------------------------------',
    'RESUME CRITIQUE',
    '------------------------------------------------------------------------',
    '',
    critique,
    '',
    '------------------------------------------------------------------------',
    '',
    'Next Steps',
    '',
    'To proceed, kindly:',
    '1. Confirm which services you would like to avail',
    paymentLine,
    '3. Fill out and return the service glossary sheet (if attached)',
    '',
    'Excited to support your career journey and help you unlock strong opportunities!',
    '',
    'To Your Success,',
    ...footerLines
  ].join('\n');
}

function buildMimeMessage(params: {
  to: string;
  subject: string;
  body: string;
  attachmentPath?: string;
}): string {
  const boundary = `----=_Part_${Date.now()}`;
  const parts: string[] = [];

  if (params.to) {
    parts.push(`To: ${params.to}`);
  }
  parts.push(
    `Subject: ${params.subject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    params.body,
    ''
  );

  if (params.attachmentPath && fs.existsSync(params.attachmentPath)) {
    const fileBuffer = fs.readFileSync(params.attachmentPath);
    const fileName = path.basename(params.attachmentPath);
    parts.push(
      `--${boundary}`,
      'Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${fileName}"`,
      '',
      fileBuffer.toString('base64'),
      ''
    );
  }

  parts.push(`--${boundary}--`);
  const rawMessage = parts.join('\r\n');

  return Buffer.from(rawMessage)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}
