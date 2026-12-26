/**
 * Payload sent by the LinkedIn Chrome Extension when a resume attachment is captured.
 */
export interface ResumeProcessRequest {
  candidateName: string;
  threadId: string;
  dedupKey: string;
  alternateDedupKeys?: string[];
  profileUrl?: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileBase64: string;
  source: 'linkedin-extension';
  capturedAt: string;
  skipNotify?: boolean;
  async?: boolean;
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

export type ResumeProcessStatus = 'processed' | 'queued' | 'duplicate' | 'unreadable' | 'error';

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

export interface ProcessedResumeRecord {
  dedupKey: string;
  candidateName: string;
  processedAt: string;
}

export interface ResumeStatsResponse {
  processedTodayCount: number;
  totalProcessedCount: number;
}

export interface HealthResponse {
  status: 'OK';
  service: string;
  timestamp: string;
  extensionVersion?: string;
  resumeResetAt?: string | null;
}

export interface CapturedResumeCandidate {
  candidateName: string;
  threadId: string;
  dedupKey: string;
  alternateDedupKeys?: string[];
  profileUrl?: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  fileBase64: string;
  capturedAt: string;
  skipNotify?: boolean;
  async?: boolean;
}

export type CandidateWorkflowStatus =
  | 'draft_pending'
  | 'draft_discarded'
  | 'email_sent'
  | 'linkedin_notified'
  | 'notification_failed';

export interface LinkedInNotificationJob {
  id: string;
  candidateName: string;
  firstName: string;
  threadId: string;
  profileUrl?: string;
  draftId: string;
  draftMessageId?: string;
  draftThreadId?: string;
  draftSubject?: string;
  draftMissingSince?: string;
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
  skipNotify?: boolean;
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
  noNotify?: boolean;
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

export interface ProposalRuntimeConfig {
  dailyLimit: number;
  batchMax: number;
  checkIntervalMinutes: number;
  followupDelayHours: number;
  followupBatchMax: number;
  actionDelayMinMs: number;
  actionDelayMaxMs: number;
  dryRun: boolean;
  followupMessage: string;
  senderName: string;
  senderPhone: string;
  senderEmail: string;
}

export type ProposalLeadStatus =
  | 'proposal_sent'
  | 'followup_sent'
  | 'skipped_has_resume'
  | 'skipped_no_proposal'
  | 'followup_failed';

export interface ProposalLeadRecord {
  id: string;
  cardId: string;
  clientName: string;
  firstName: string;
  threadId?: string;
  status: ProposalLeadStatus;
  submittedAt: string;
  followupDueAt: string;
  followupSentAt?: string;
  error?: string;
}

export interface ProposalStateResponse {
  config: ProposalRuntimeConfig;
  processedCardIds: string[];
  submittedNames: string[];
  submittedTodayCount: number;
  totalSubmittedCount: number;
  remainingTodayCount: number;
}

export interface ProposalSubmittedRequest {
  cardId: string;
  clientName: string;
  threadId?: string;
  submittedAt?: string;
}

export interface ProposalSubmittedResponse {
  success: boolean;
  duplicate?: boolean;
  lead?: ProposalLeadRecord;
  submittedTodayCount: number;
  totalSubmittedCount?: number;
  remainingTodayCount: number;
  error?: string;
}

export interface PendingFollowupJob {
  id: string;
  cardId: string;
  clientName: string;
  firstName: string;
  threadId?: string;
  submittedAt: string;
  followupDueAt: string;
  followupMessage: string;
}

export interface PendingFollowupsResponse {
  followups: PendingFollowupJob[];
}

export type FollowupAckStatus =
  | 'sent'
  | 'skipped_has_resume'
  | 'skipped_no_proposal'
  | 'failed';

export interface FollowupAckRequest {
  id: string;
  status: FollowupAckStatus;
  threadId?: string;
  error?: string;
}

export interface FollowupAckResponse {
  success: boolean;
}
