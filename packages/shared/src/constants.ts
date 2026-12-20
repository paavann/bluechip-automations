export const DEFAULT_SERVER_URL = 'http://localhost:3000';

export const API_ROUTES = {
  PROCESS_RESUME: '/api/resumes/process',
  NOTIFICATIONS_PENDING: '/api/notifications/pending',
  NOTIFICATIONS_ACK: '/api/notifications/ack',
  DEV_BACKFILL: '/api/dev/backfill',
  DEV_BACKFILL_PENDING: '/api/dev/backfill/pending',
  DEV_BACKFILL_ACK: '/api/dev/backfill/ack',
  HEALTH: '/health'
} as const;

export const LINKEDIN_URLS = {
  MESSAGING: 'https://www.linkedin.com/messaging/',
  MESSAGING_MATCH: 'https://www.linkedin.com/messaging/*',
  LOGIN_OR_CHECKPOINT: /\/(login|checkpoint|uas\/login|authwall)/i
} as const;

export const SUPPORTED_RESUME_EXTENSIONS = ['.pdf', '.docx'] as const;

export const SUPPORTED_RESUME_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
] as const;

export const DEFAULT_POLL_INTERVAL_MINUTES = 10;
export const MIN_POLL_INTERVAL_MINUTES = 2;
export const MAX_POLL_INTERVAL_MINUTES = 60;
export const MAX_THREAD_AGE_DAYS = 30;
export const MAX_BACKFILL_MONTHS = 3;

export const BLUECHIP_LAUNCHPAD_URL = 'https://bluechipcircle.net/';
export const BLUECHIP_WHATSAPP_URL = 'https://chat.whatsapp.com/HvHFa1EIOAxDU0zL80P3BV';
