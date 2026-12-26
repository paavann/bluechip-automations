import type {
  CapturedResumeCandidate,
  FollowupAckRequest,
  LinkedInNotificationJob,
  NotificationAckRequest,
  PendingFollowupJob,
  ProposalRuntimeConfig,
  ProposalSubmittedRequest,
  ResumeProcessRequest
} from '@bluechip-automations/shared';

export interface ExtensionSettings {
  enabled: boolean;
  unreadOnly: boolean;
  autoNotifyOnEmailSent: boolean;
  autoSubmitProposals: boolean;
  autoFollowupProposals: boolean;
  pollIntervalMinutes: number;
  serverUrl: string;
}

export interface ExtensionRuntimeState {
  pausedReason: string | null;
  lastScanAt: string | null;
  lastProposalScanAt: string | null;
  lastResult: string;
  processedCount: number;
  resumesTodayCount: number;
  resumesTodayDate: string | null;
  proposalsSubmittedToday: number;
  proposalsTotalCount: number;
  proposalDailyLimit: number;
  proposalDryRun: boolean;
  processedKeys: string[];
  pendingQueue: ResumeProcessRequest[];
  lastAppliedResumeResetAt: string | null;
}

export interface PendingDownloadCapture {
  tabId: number;
  candidateName: string;
  threadId: string;
  fileName: string;
  armedAt: number;
}

export interface ScanSummary {
  scannedThreads: number;
  capturedCount: number;
  skippedCount: number;
  failedCount?: number;
  lastError?: string | null;
  pausedReason?: string | null;
  busy?: boolean;
}

export interface CapturedDownloadResult {
  success: boolean;
  fileBase64?: string;
  mimeType?: string;
  sizeBytes?: number;
  error?: string;
}

export interface PopupStateResponse {
  settings: ExtensionSettings;
  state: ExtensionRuntimeState;
  backendHealthy: boolean;
}

export interface NotificationDispatchSummary {
  results: NotificationAckRequest[];
  directFallbackJobs?: LinkedInNotificationJob[];
  pausedReason?: string | null;
  busy?: boolean;
}

export interface FollowupDispatchSummary {
  results: FollowupAckRequest[];
  pausedReason?: string | null;
  busy?: boolean;
}

export interface BackfillDateRangeSpec {
  jobId?: string;
  startDate: string;
  endDate: string;
  skipNotify?: boolean;
}

export interface ProposalBatchSummary {
  attemptedCards: number;
  submittedCount: number;
  dryRunCount: number;
  skippedCount: number;
  failedCount: number;
  redirectedAfterSubmit?: boolean;
  lastError?: string | null;
  pausedReason?: string | null;
  busy?: boolean;
}

export type ExtensionMessage =
  | { type: 'CONTENT_READY' }
  | { type: 'CONVERSATION_LIST_ACTIVITY' }
  | { type: 'SCAN_NOW' }
  | { type: 'RUN_PROPOSALS_NOW' }
  | { type: 'RETRY_QUEUE' }
  | { type: 'RESUME_WATCHER' }
  | { type: 'GET_POPUP_STATE' }
  | { type: 'UPDATE_SETTINGS'; settings: Partial<ExtensionSettings> }
  | { type: 'CHECK_ALREADY_PROCESSED'; dedupKeys: string[] }
  | { type: 'ARM_DOWNLOAD_CAPTURE'; capture: Omit<PendingDownloadCapture, 'armedAt' | 'tabId'> }
  | { type: 'CANCEL_DOWNLOAD_CAPTURE' }
  | {
      type: 'SUBMIT_RESUME';
      candidate: CapturedResumeCandidate;
      skipNotify?: boolean;
      async?: boolean;
    }
  | { type: 'RECORD_SUBMITTED_PROPOSAL'; proposal: ProposalSubmittedRequest }
  | { type: 'REPORT_AUTH_WALL'; reason: string }
  | {
      type: 'SCAN_MESSAGES';
      unreadOnly: boolean;
      processedKeys: string[];
      senderName?: string;
      dateRange?: BackfillDateRangeSpec;
    }
  | {
      type: 'RUN_PROPOSAL_BATCH';
      processedCardIds: string[];
      remainingTodayCount: number;
      config: ProposalRuntimeConfig;
    }
  | {
      type: 'SEND_LINKEDIN_NOTIFICATIONS';
      jobs: LinkedInNotificationJob[];
      senderName?: string;
      directOnly?: boolean;
    }
  | { type: 'SEND_PROPOSAL_FOLLOWUPS'; followups: PendingFollowupJob[]; senderName: string }
  | { type: 'FETCH_BLOB_URL'; url: string }
  | { type: 'WAIT_CAPTURED_DOWNLOAD'; timeoutMs?: number }
  | {
      type: 'BACKFILL_HEARTBEAT';
      jobId: string;
      scannedThreads: number;
      capturedCount: number;
      skippedCount: number;
      failedCount: number;
      currentCandidate?: string;
    }
  | {
      type: 'NOTIFICATION_JOB_PROGRESS';
      result: NotificationAckRequest;
    };
