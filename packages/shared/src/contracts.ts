/**
 * Payload sent by the LinkedIn Chrome Extension when a resume attachment is captured.
 */
export interface ResumeProcessRequest {
  candidateName: string;
  threadId: string;
  dedupKey: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileBase64: string;
  source: 'linkedin-extension';
  capturedAt: string;
}

export interface ExtractedCandidateProfile {
  name: string;
  phone: string | null;
  email: string | null;
  location: string | null;
  isInternational: boolean;
  yearsExperience: number;
  coreAim: string | null;
}

export type ResumeProcessStatus = 'processed' | 'duplicate' | 'unreadable' | 'error';

export interface ResumeProcessResponse {
  success: boolean;
  status: ResumeProcessStatus;
  message: string;
  profile?: ExtractedCandidateProfile;
  csvUpdated?: boolean;
  draftId?: string | null;
  draftLink?: string | null;
  error?: string;
}

export interface HealthResponse {
  status: 'OK';
  service: string;
  timestamp: string;
  extensionVersion?: string;
}

export interface CapturedResumeCandidate {
  candidateName: string;
  threadId: string;
  dedupKey: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileBase64: string;
  capturedAt: string;
}

export type CandidateWorkflowStatus =
  | 'draft_pending'
  | 'email_sent'
  | 'linkedin_notified'
  | 'notification_failed';

export interface LinkedInNotificationJob {
  id: string;
  candidateName: string;
  firstName: string;
  threadId: string;
  draftId: string;
  candidateEmail: string | null;
  status: CandidateWorkflowStatus;
  createdAt: string;
  personalizedMessage?: string;
  sentDetectedAt?: string;
  notifiedAt?: string;
  error?: string;
}

export interface PendingNotificationsResponse {
  notifications: LinkedInNotificationJob[];
}

export interface NotificationAckRequest {
  id: string;
  status: 'sent' | 'failed';
  error?: string;
}

export interface NotificationAckResponse {
  success: boolean;
}
