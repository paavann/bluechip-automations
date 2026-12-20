import type {
  CapturedResumeCandidate,
  LinkedInNotificationJob,
  NotificationAckRequest,
  ResumeProcessRequest
} from '@bluechip-automations/shared';

export interface ExtensionSettings {
  enabled: boolean;
  unreadOnly: boolean;
  autoNotifyOnEmailSent: boolean;
  pollIntervalMinutes: number;
  serverUrl: string;
}

export interface ExtensionRuntimeState {
  pausedReason: string | null;
  lastScanAt: string | null;
  lastResult: string;
  processedCount: number;
  processedKeys: string[];
  pendingQueue: ResumeProcessRequest[];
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
  pausedReason?: string | null;
}

export interface BackfillDateRangeSpec {
  startDate: string;
  endDate: string;
}

export type ExtensionMessage =
  | { type: 'CONTENT_READY' }
  | { type: 'CONVERSATION_LIST_ACTIVITY' }
  | { type: 'SCAN_NOW' }
  | { type: 'RETRY_QUEUE' }
  | { type: 'RESUME_WATCHER' }
  | { type: 'GET_POPUP_STATE' }
  | { type: 'UPDATE_SETTINGS'; settings: Partial<ExtensionSettings> }
  | { type: 'CHECK_ALREADY_PROCESSED'; dedupKeys: string[] }
  | { type: 'ARM_DOWNLOAD_CAPTURE'; capture: Omit<PendingDownloadCapture, 'armedAt' | 'tabId'> }
  | { type: 'CANCEL_DOWNLOAD_CAPTURE' }
  | { type: 'SUBMIT_RESUME'; candidate: CapturedResumeCandidate }
  | { type: 'REPORT_AUTH_WALL'; reason: string }
  | {
      type: 'SCAN_MESSAGES';
      unreadOnly: boolean;
      processedKeys: string[];
      dateRange?: BackfillDateRangeSpec;
    }
  | { type: 'SEND_LINKEDIN_NOTIFICATIONS'; jobs: LinkedInNotificationJob[] }
  | { type: 'FETCH_BLOB_URL'; url: string }
  | { type: 'WAIT_CAPTURED_DOWNLOAD'; timeoutMs?: number };
