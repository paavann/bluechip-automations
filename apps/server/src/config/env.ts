import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AiProviderConfig, AiProviderName } from '@bluechip-automations/ai';
import type { DriveCsvConfig, EmailDraftConfig, GoogleOAuthConfig } from '@bluechip-automations/google';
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

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  SENT_WATCHER_INTERVAL_MS: z.coerce.number().int().min(15_000).default(90_000),
  DATA_DIR: z.string().default('./data'),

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
  DEFAULT_RECIPIENT_EMAIL: z.string().optional()
});

export interface AppConfig {
  monorepoRoot: string;
  extensionVersion: string | null;
  port: number;
  sentWatcherIntervalMs: number;
  stateFilePath: string;
  ai: AiProviderConfig | null;
  googleOAuth: GoogleOAuthConfig;
  driveCsv: DriveCsvConfig;
  emailDraft: EmailDraftConfig;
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
