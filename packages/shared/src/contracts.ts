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

export type ResumeProcessStatus = 'processed' | 'duplicate' | 'unreadable' | 'error';

export interface ResumeProcessResponse {
  success: boolean;
  status: ResumeProcessStatus;
  message: string;
  candidateEmail?: string | null;
  yearsExperience?: number | null;
  driveLink?: string | null;
  draftId?: string | null;
  draftLink?: string | null;
  error?: string;
}

export interface HealthResponse {
  status: 'OK';
  service: string;
  timestamp: string;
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
