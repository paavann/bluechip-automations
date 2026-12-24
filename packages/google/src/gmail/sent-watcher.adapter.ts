import { google } from 'googleapis';
import { createGoogleOAuthClient } from '../auth/oauth.client.js';
import type {
  CheckDraftSentInput,
  GoogleOAuthConfig,
  PriorEmailCheckResult,
  SentDetectionResult
} from '../types.js';

const PROPOSAL_SUBJECT_PHRASE = 'Resume & LinkedIn Profile Enhancement Proposal';
const CLOCK_SKEW_BUFFER_SECONDS = 120;

export class GmailSentWatcherAdapter {
  private readonly oauthConfig: GoogleOAuthConfig;

  constructor(oauthConfig: GoogleOAuthConfig) {
    this.oauthConfig = oauthConfig;
  }

  /**
   * Checks Gmail Sent history to avoid creating duplicate drafts for candidates already emailed.
   */
  async hasAlreadyEmailedCandidate(
    candidateEmail: string | null,
    candidateName: string
  ): Promise<PriorEmailCheckResult> {
    const auth = createGoogleOAuthClient(this.oauthConfig);
    if (!auth) {
      return { alreadyEmailed: false };
    }

    const gmail = google.gmail({ version: 'v1', auth });
    const cleanEmail = (candidateEmail ?? '').trim();
    const cleanName = sanitizeSearchText(candidateName);

    const queries: string[] = [];
    if (cleanEmail) {
      queries.push(`in:sent from:me to:${cleanEmail}`);
    } else if (cleanName.length >= 3) {
      queries.push(
        `in:sent from:me subject:"${PROPOSAL_SUBJECT_PHRASE}" subject:"${cleanName}"`,
        `in:sent from:me to:"${cleanName}"`
      );
    }

    if (queries.length === 0) {
      return { alreadyEmailed: false };
    }

    try {
      for (const query of queries) {
        const res = await gmail.users.messages.list({
          userId: 'me',
          q: query,
          maxResults: 1
        });

        if ((res.data.messages?.length ?? 0) > 0) {
          return { alreadyEmailed: true, matchedQuery: query };
        }
      }

      return { alreadyEmailed: false };
    } catch (err) {
      return {
        alreadyEmailed: false,
        error: err instanceof Error ? err.message : 'Prior sent-email check failed'
      };
    }
  }

  /**
   * Verifies that THIS specific proposal draft was actually sent (never triggered by unrelated emails or discarded drafts).
   */
  async checkIfDraftWasSent(input: CheckDraftSentInput): Promise<SentDetectionResult> {
    const auth = createGoogleOAuthClient(this.oauthConfig);
    if (!auth) {
      return { wasSent: false, error: 'Google OAuth token not configured or missing' };
    }

    const gmail = google.gmail({ version: 'v1', auth });

    // 1. If we recorded the draft's Gmail threadId, check whether THIS thread now holds a SENT message.
    if (input.draftThreadId) {
      const threadMatch = await this.findSentMessageInThread(gmail, input.draftThreadId);
      if (threadMatch.wasSent) {
        return threadMatch;
      }
      if (threadMatch.error) {
        return threadMatch;
      }
    }

    // 2. Check if the specific draft still exists in Drafts.
    try {
      await gmail.users.drafts.get({ userId: 'me', id: input.draftId });
      // Draft still sits unsent in Gmail: do NOT match unrelated emails sent to the same candidate.
      return { wasSent: false, draftMissing: false };
    } catch (err) {
      if (!isHttp404(err)) {
        return {
          wasSent: false,
          error: err instanceof Error ? err.message : 'Draft check error'
        };
      }
    }

    // 3. Draft returned 404 (sent OR discarded): require a SENT match after `createdAt` with proposal subject.
    const subjectResult = await this.findProposalSentAfterCreation(gmail, input);
    if (subjectResult.wasSent || subjectResult.error) {
      return subjectResult;
    }

    return { wasSent: false, draftMissing: true };
  }

  private async findSentMessageInThread(
    gmail: ReturnType<typeof google.gmail>,
    threadId: string
  ): Promise<SentDetectionResult> {
    try {
      const res = await gmail.users.threads.get({
        userId: 'me',
        id: threadId,
        format: 'minimal'
      });

      const sentMsg = (res.data.messages ?? []).find((m) => m.labelIds?.includes('SENT'));
      if (sentMsg?.id) {
        return {
          wasSent: true,
          detectedBy: 'draft_thread_sent',
          messageId: sentMsg.id
        };
      }

      return { wasSent: false };
    } catch (err) {
      if (isHttp404(err)) {
        return { wasSent: false };
      }
      return {
        wasSent: false,
        error: err instanceof Error ? err.message : 'Thread lookup failed'
      };
    }
  }

  private async findProposalSentAfterCreation(
    gmail: ReturnType<typeof google.gmail>,
    input: CheckDraftSentInput
  ): Promise<SentDetectionResult> {
    const cleanEmail = (input.candidateEmail ?? '').trim();
    const cleanName = sanitizeSearchText(input.candidateName);
    const createdEpochSec = toAfterEpochSeconds(input.createdAt);
    const subjectPhrase = sanitizeSearchText(input.draftSubject || PROPOSAL_SUBJECT_PHRASE);

    const queries: string[] = [];
    if (cleanEmail) {
      queries.push(
        `in:sent from:me to:${cleanEmail} subject:"${subjectPhrase}" after:${createdEpochSec}`,
        `in:sent from:me to:${cleanEmail} subject:"${PROPOSAL_SUBJECT_PHRASE}" after:${createdEpochSec}`
      );
    } else if (cleanName.length >= 2) {
      queries.push(
        `in:sent from:me subject:"${subjectPhrase}" after:${createdEpochSec}`,
        `in:sent from:me subject:"${PROPOSAL_SUBJECT_PHRASE}" subject:"${cleanName}" after:${createdEpochSec}`
      );
    }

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
            detectedBy: 'sent_folder_subject',
            messageId: match.id
          };
        }
      }

      return { wasSent: false };
    } catch (err) {
      return {
        wasSent: false,
        error: err instanceof Error ? err.message : 'Sent folder verification failed'
      };
    }
  }
}

function toAfterEpochSeconds(createdAtIso: string): number {
  const parsedMs = Date.parse(createdAtIso);
  const baseSeconds = Number.isNaN(parsedMs)
    ? Math.floor(Date.now() / 1000) - 3600
    : Math.floor(parsedMs / 1000);
  return Math.max(0, baseSeconds - CLOCK_SKEW_BUFFER_SECONDS);
}

function sanitizeSearchText(value: string): string {
  return value.replace(/["\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function isHttp404(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { status?: number; code?: number; response?: { status?: number } };
  return record.status === 404 || record.code === 404 || record.response?.status === 404;
}
