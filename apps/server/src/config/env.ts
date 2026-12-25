import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AiProviderConfig, AiProviderName } from '@bluechip-automations/ai';
import type { DriveCsvConfig, EmailDraftConfig, GoogleOAuthConfig } from '@bluechip-automations/google';
import { PROPOSAL_DEFAULTS, type ProposalRuntimeConfig } from '@bluechip-automations/shared';
import dotenv from 'dotenv';
import { z } from 'zod';

const AI_PROVIDERS = [
  'openai',
  'anthropic',
  'google',
  'groq',
  'openrouter',
  'litellm',
  'nvidia',
  'nvidia_nim',
  'openai-compatible'
] as const satisfies readonly AiProviderName[];

const booleanEnv = (defaultValue: boolean) =>
  z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((val) => {
      if (typeof val === 'boolean') return val;
      if (typeof val !== 'string' || val.trim() === '') return defaultValue;
      const normalized = val.trim().toLowerCase();
      if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
      if (['false', '0', 'no', 'off'].includes(normalized)) return false;
      throw new Error(`Invalid boolean env value: ${val}`);
    });

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  SENT_WATCHER_INTERVAL_MS: z.coerce.number().int().min(15_000).default(90_000),
  DATA_DIR: z.string().default('./data'),
  RESUMES_ASYNC_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(3),

  AI_PROVIDER: z.enum(AI_PROVIDERS).default('openai'),
  AI_MODEL: z.string().default('gpt-4o-mini'),
  AI_API_KEY: z.string().default(''),
  AI_BASE_URL: z.string().optional(),

  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_REDIRECT_URI: z.string().default('http://localhost:3000/oauth2callback'),
  GOOGLE_TOKEN_PATH: z.string().default('./google_token.json'),

  GOOGLE_DRIVE_FOLDER_NAME: z.string().default('Bluechip_Automation'),
  GOOGLE_DRIVE_CSV_FILENAME: z.string().default('candidates.csv'),

  SENDER_NAME: z.string().default('Bluechip Career Coaching'),
  SENDER_PHONE: z.string().default(''),
  SENDER_EMAIL: z.string().default(''),
  SENDER_UPI_ID: z.string().default(''),
  GLOSSARY_ATTACHMENT_PATH: z.string().optional(),
  DEFAULT_RECIPIENT_EMAIL: z.string().optional(),

  DAILY_PROPOSAL_LIMIT: z.coerce.number().int().min(1).max(200).default(PROPOSAL_DEFAULTS.DAILY_LIMIT),
  PROPOSAL_BATCH_MAX: z.coerce.number().int().min(1).max(50).default(PROPOSAL_DEFAULTS.BATCH_MAX),
  PROPOSAL_CHECK_INTERVAL_MINUTES: z.coerce
    .number()
    .int()
    .min(5)
    .max(1440)
    .default(PROPOSAL_DEFAULTS.CHECK_INTERVAL_MINUTES),
  FOLLOWUP_DELAY_HOURS: z.coerce.number().min(0).max(168).default(PROPOSAL_DEFAULTS.FOLLOWUP_DELAY_HOURS),
  FOLLOWUP_BATCH_MAX: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(PROPOSAL_DEFAULTS.FOLLOWUP_BATCH_MAX),
  PROPOSAL_ACTION_DELAY_MIN_MS: z.coerce
    .number()
    .int()
    .min(500)
    .max(60_000)
    .default(PROPOSAL_DEFAULTS.ACTION_DELAY_MIN_MS),
  PROPOSAL_ACTION_DELAY_MAX_MS: z.coerce
    .number()
    .int()
    .min(500)
    .max(120_000)
    .default(PROPOSAL_DEFAULTS.ACTION_DELAY_MAX_MS),
  PROPOSAL_DRY_RUN: booleanEnv(PROPOSAL_DEFAULTS.DRY_RUN),
  PROPOSAL_FOLLOWUP_MESSAGE: z.string().default(PROPOSAL_DEFAULTS.FOLLOWUP_MESSAGE),
  PROPOSAL_SENDER_NAME: z.string().optional(),
  PROPOSAL_SENDER_PHONE: z.string().optional(),
  PROPOSAL_SENDER_EMAIL: z.string().optional()
});

export interface AppConfig {
  monorepoRoot: string;
  extensionVersion: string | null;
  port: number;
  sentWatcherIntervalMs: number;
  asyncConcurrency: number;
  stateFilePath: string;
  ai: AiProviderConfig | null;
  googleOAuth: GoogleOAuthConfig;
  driveCsv: DriveCsvConfig;
  emailDraft: EmailDraftConfig;
  proposals: ProposalRuntimeConfig;
}

export function resolveMonorepoRoot(): string {
  const startDir = path.dirname(fileURLToPath(import.meta.url));
  let current = startDir;

  while (current !== path.dirname(current)) {
    if (fs.existsSync(path.join(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    current = path.dirname(current);
  }

  return process.cwd();
}

export function loadAppConfig(): AppConfig {
  const monorepoRoot = resolveMonorepoRoot();
  const rootEnvPath = path.join(monorepoRoot, '.env');

  if (fs.existsSync(rootEnvPath)) {
    dotenv.config({ path: rootEnvPath });
  } else {
    dotenv.config();
  }

  const parsed = envSchema.parse(process.env);
  const dataDir = resolveFromRoot(monorepoRoot, parsed.DATA_DIR);
  const defaultGlossaryPath = path.join(
    monorepoRoot,
    'assets',
    'Linkedin Services_Glossary_2026.docx'
  );
  const glossaryAttachmentPath = parsed.GLOSSARY_ATTACHMENT_PATH?.trim()
    ? resolveFromRoot(monorepoRoot, parsed.GLOSSARY_ATTACHMENT_PATH)
    : fs.existsSync(defaultGlossaryPath)
      ? defaultGlossaryPath
      : undefined;

  const ai: AiProviderConfig | null =
    parsed.AI_API_KEY.trim() || parsed.AI_BASE_URL?.trim()
      ? {
          provider: parsed.AI_PROVIDER,
          model: parsed.AI_MODEL,
          apiKey: parsed.AI_API_KEY.trim(),
          ...(parsed.AI_BASE_URL?.trim() ? { baseUrl: parsed.AI_BASE_URL.trim() } : {})
        }
      : null;

  return {
    monorepoRoot,
    extensionVersion: readExtensionManifestVersion(monorepoRoot),
    port: parsed.PORT,
    sentWatcherIntervalMs: parsed.SENT_WATCHER_INTERVAL_MS,
    asyncConcurrency: parsed.RESUMES_ASYNC_CONCURRENCY,
    stateFilePath: path.join(dataDir, 'workflow_state.json'),
    ai,
    googleOAuth: {
      clientId: parsed.GOOGLE_CLIENT_ID.trim(),
      clientSecret: parsed.GOOGLE_CLIENT_SECRET.trim(),
      redirectUri: parsed.GOOGLE_REDIRECT_URI.trim(),
      tokenFilePath: resolveFromRoot(monorepoRoot, parsed.GOOGLE_TOKEN_PATH)
    },
    driveCsv: {
      folderName: parsed.GOOGLE_DRIVE_FOLDER_NAME.trim(),
      fileName: parsed.GOOGLE_DRIVE_CSV_FILENAME.trim()
    },
    emailDraft: {
      senderName: parsed.SENDER_NAME.trim(),
      senderPhone: parsed.SENDER_PHONE.trim(),
      senderEmail: parsed.SENDER_EMAIL.trim(),
      upiId: parsed.SENDER_UPI_ID.trim(),
      ...(glossaryAttachmentPath ? { glossaryAttachmentPath } : {}),
      ...(parsed.DEFAULT_RECIPIENT_EMAIL?.trim()
        ? { fallbackRecipientEmail: parsed.DEFAULT_RECIPIENT_EMAIL.trim() }
        : {})
    },
    proposals: {
      dailyLimit: parsed.DAILY_PROPOSAL_LIMIT,
      batchMax: parsed.PROPOSAL_BATCH_MAX,
      checkIntervalMinutes: parsed.PROPOSAL_CHECK_INTERVAL_MINUTES,
      followupDelayHours: parsed.FOLLOWUP_DELAY_HOURS,
      followupBatchMax: parsed.FOLLOWUP_BATCH_MAX,
      actionDelayMinMs: parsed.PROPOSAL_ACTION_DELAY_MIN_MS,
      actionDelayMaxMs: Math.max(
        parsed.PROPOSAL_ACTION_DELAY_MIN_MS,
        parsed.PROPOSAL_ACTION_DELAY_MAX_MS
      ),
      dryRun: parsed.PROPOSAL_DRY_RUN,
      followupMessage:
        parsed.PROPOSAL_FOLLOWUP_MESSAGE.trim() || PROPOSAL_DEFAULTS.FOLLOWUP_MESSAGE,
      senderName:
        parsed.PROPOSAL_SENDER_NAME?.trim() || PROPOSAL_DEFAULTS.SENDER_NAME,
      senderPhone:
        parsed.PROPOSAL_SENDER_PHONE?.trim() ||
        parsed.SENDER_PHONE.trim() ||
        PROPOSAL_DEFAULTS.SENDER_PHONE,
      senderEmail:
        parsed.PROPOSAL_SENDER_EMAIL?.trim() ||
        parsed.SENDER_EMAIL.trim() ||
        PROPOSAL_DEFAULTS.SENDER_EMAIL
    }
  };
}

function resolveFromRoot(root: string, targetPath: string): string {
  const trimmed = targetPath.trim();
  return path.isAbsolute(trimmed) ? trimmed : path.resolve(root, trimmed);
}

function readExtensionManifestVersion(monorepoRoot: string): string | null {
  const manifestPath = path.join(
    monorepoRoot,
    'apps',
    'linkedin-extension',
    'public',
    'manifest.json'
  );
  if (!fs.existsSync(manifestPath)) return null;

  try {
    const raw = fs.readFileSync(manifestPath, 'utf8');
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.trim()
      ? parsed.version.trim()
      : null;
  } catch {
    return null;
  }
}
