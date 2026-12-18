import { google } from 'googleapis';
import { createGoogleOAuthClient } from '../auth/oauth.client.js';
import type { GoogleOAuthConfig, SentDetectionResult } from '../types.js';

const SENT_LOOKBACK_HOURS = 72;

export class GmailSentWatcherAdapter {
  private readonly oauthConfig: GoogleOAuthConfig;

  constructor(oauthConfig: GoogleOAuthConfig) {
    this.oauthConfig = oauthConfig;
  }

  async checkIfDraftWasSent(
    draftId: string,
    candidateName: string,
    candidateEmail?: string | null
  ): Promise<SentDetectionResult> {
    const auth = createGoogleOAuthClient(this.oauthConfig);
    if (!auth) {
      return { wasSent: false, error: 'Google OAuth token not configured or missing' };
    }

    const gmail = google.gmail({ version: 'v1', auth });

    // Method 1: Draft ID deleted (returns 404 once Gmail sends the draft).
    try {
      await gmail.users.drafts.get({ userId: 'me', id: draftId });
    } catch (err) {
      if (isHttp404(err)) {
        return { wasSent: true, detectedBy: 'draft_deleted' };
      }
      return {
        wasSent: false,
        error: err instanceof Error ? err.message : 'Draft check error'
      };
    }

    // Method 2: Fallback Sent-folder check for Gmail web delay in deleting draft IDs.
    return await this.checkSentFolder(gmail, candidateName, candidateEmail);
  }

  private async checkSentFolder(
    gmail: ReturnType<typeof google.gmail>,
    candidateName: string,
    candidateEmail?: string | null
  ): Promise<SentDetectionResult> {
    const cleanName = candidateName.trim();
    const cleanEmail = (candidateEmail ?? '').trim();
    if (cleanName.length < 2 && !cleanEmail) return { wasSent: false };

    const parts = cleanName.split(/\s+/).filter((p) => p.length > 1);
    const firstName = parts[0] ?? '';
    const lastName = parts.length > 1 ? parts[parts.length - 1] : '';

    const pastDate = new Date(Date.now() - SENT_LOOKBACK_HOURS * 3_600_000);
    const afterDate = pastDate.toISOString().split('T')[0];

    const queries = [
      ...(cleanEmail ? [`in:sent from:me to:${cleanEmail} after:${afterDate}`] : []),
      ...(cleanName.length >= 2
        ? [
            `in:sent from:me subject:"${cleanName}" after:${afterDate}`,
            `in:sent from:me to:"${cleanName}" after:${afterDate}`
          ]
        : []),
      ...(lastName
        ? [`in:sent from:me subject:"${firstName} ${lastName}" after:${afterDate}`]
        : [])
    ];

    try {
      for (const query of queries) {
        const res = await gmail.users.messages.list({
          userId: 'me',
          q: query,
          maxResults: 3
        });

        const match = res.data.messages?.[0];
        if (match?.id) {
          return {
            wasSent: true,
            detectedBy: 'sent_folder_header',
            messageId: match.id
          };
        }
      }

      return { wasSent: false };
    } catch (err) {
      return {
        wasSent: false,
        error: err instanceof Error ? err.message : 'Sent folder search failed'
      };
    }
  }
}

function isHttp404(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { status?: number; code?: number; response?: { status?: number } };
  return record.status === 404 || record.code === 404 || record.response?.status === 404;
}
