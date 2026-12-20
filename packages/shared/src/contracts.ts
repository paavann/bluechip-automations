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

export type BackfillJobStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface BackfillDateRangeJob {
  id: string;
  startDate: string;
  endDate: string;
  unreadOnly: boolean;
  status: BackfillJobStatus;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  scannedThreads?: number;
  capturedCount?: number;
  skippedCount?: number;
  failedCount?: number;
  error?: string;
}

export interface CreateBackfillRequest {
  startDate: string;
  endDate: string;
}

export interface CreateBackfillResponse {
  success: boolean;
  job?: BackfillDateRangeJob;
  error?: string;
}

export interface PendingBackfillResponse {
  job: BackfillDateRangeJob | null;
}

export interface BackfillAckRequest {
  id: string;
  status: 'running' | 'completed' | 'failed';
  scannedThreads?: number;
  capturedCount?: number;
  skippedCount?: number;
  failedCount?: number;
  error?: string;
}

export interface BackfillAckResponse {
  success: boolean;
}
