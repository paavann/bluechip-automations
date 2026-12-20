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
import { cleanMarkdownForPlainEmail, renderProposalEmail } from './proposal-renderer.js';

export { cleanMarkdownForPlainEmail };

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
    const rendered = renderProposalEmail(input, this.emailConfig, Boolean(recipient));

    const raw = buildMimeMessage({
      to: recipient,
      subject: rendered.subject,
      plainText: rendered.plainText,
      html: rendered.html,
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

function buildMimeMessage(params: {
  to: string;
  subject: string;
  plainText: string;
  html: string;
  attachmentPath?: string;
}): string {
  const stamp = Date.now();
  const mixedBoundary = `----=_Mixed_${stamp}`;
  const altBoundary = `----=_Alt_${stamp}`;

  const parts: string[] = [];
  if (params.to) {
    parts.push(`To: ${params.to}`);
  }
  parts.push(
    `Subject: ${encodeMimeHeader(params.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`,
    '',
    `--${mixedBoundary}`,
    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
    '',
    `--${altBoundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(Buffer.from(params.plainText, 'utf8').toString('base64')),
    '',
    `--${altBoundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(Buffer.from(params.html, 'utf8').toString('base64')),
    '',
    `--${altBoundary}--`,
    ''
  );

  if (params.attachmentPath && fs.existsSync(params.attachmentPath)) {
    const fileBuffer = fs.readFileSync(params.attachmentPath);
    const fileName = path.basename(params.attachmentPath);
    parts.push(
      `--${mixedBoundary}`,
      `Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document; name="${fileName}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${fileName}"`,
      '',
      wrapBase64(fileBuffer.toString('base64')),
      ''
    );
  }

  parts.push(`--${mixedBoundary}--`);
  const rawMessage = parts.join('\r\n');

  return Buffer.from(rawMessage, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

function encodeMimeHeader(value: string): string {
  if (/^[\x20-\x7E]*$/.test(value)) return value;
  return `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

function wrapBase64(b64: string): string {
  return b64.match(/.{1,76}/g)?.join('\r\n') ?? '';
}
