export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  tokenFilePath: string;
}

export interface DriveCsvConfig {
  folderName: string;
  fileName: string;
}

export interface CandidateCsvRow {
  name: string;
  phone: string | null;
  email: string | null;
  location: string | null;
  yearsExperience: number;
  capturedAt: string;
}

export interface EmailDraftConfig {
  senderName: string;
  senderPhone: string;
  senderEmail: string;
  upiId: string;
  glossaryAttachmentPath?: string;
  fallbackRecipientEmail?: string;
}

export interface CreateDraftInput {
  candidateName: string;
  candidateEmail: string | null;
  location: string | null;
  isInternational: boolean;
  yearsExperience: number;
  resumePriceDisplay: string;
  resumePriceNote: string;
  linkedinPriceDisplay: string;
  linkedinPriceNote: string;
  critique: string;
}

export interface CreateDraftResult {
  success: boolean;
  draftId?: string;
  draftMessageId?: string;
  draftThreadId?: string;
  draftSubject?: string;
  draftLink?: string;
  error?: string;
}

export interface CheckDraftSentInput {
  draftId: string;
  draftThreadId?: string;
  draftSubject?: string;
  createdAt: string;
  candidateName: string;
  candidateEmail?: string | null;
}

export interface SentDetectionResult {
  wasSent: boolean;
  draftMissing?: boolean;
  detectedBy?: 'draft_thread_sent' | 'sent_folder_subject' | 'sent_folder_header';
  messageId?: string;
  error?: string;
}

export interface PriorEmailCheckResult {
  alreadyEmailed: boolean;
  matchedQuery?: string;
  error?: string;
}

export const DEFAULT_GOOGLE_OAUTH_SCOPES: readonly string[] = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.modify'
];
