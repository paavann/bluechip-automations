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
  draftLink?: string;
  error?: string;
}

export interface SentDetectionResult {
  wasSent: boolean;
  detectedBy?: 'draft_deleted' | 'sent_folder_header' | 'sent_folder_body_scan';
  messageId?: string;
  error?: string;
}

export const DEFAULT_GOOGLE_OAUTH_SCOPES: readonly string[] = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.modify'
];
