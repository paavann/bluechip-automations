import fs from 'node:fs';
import path from 'node:path';
import { google } from 'googleapis';
import type { GoogleOAuthConfig } from '../types.js';

type OAuth2Client = InstanceType<typeof google.auth.OAuth2>;

interface StoredTokenData {
  access_token?: string | null;
  refresh_token?: string | null;
  expiry_date?: number | null;
  token_type?: string | null;
  scope?: string;
}

export function createOAuth2Instance(config: GoogleOAuthConfig): OAuth2Client {
  return new google.auth.OAuth2(config.clientId, config.clientSecret, config.redirectUri);
}

export function createGoogleOAuthClient(config: GoogleOAuthConfig): OAuth2Client | null {
  if (!config.clientId || !config.clientSecret) {
    return null;
  }

  if (!fs.existsSync(config.tokenFilePath)) {
    return null;
  }

  const raw = fs.readFileSync(config.tokenFilePath, 'utf8');
  const parsed = JSON.parse(raw) as StoredTokenData & { scope?: string | null };
  const tokenData: StoredTokenData = {
    ...parsed,
    scope: parsed.scope ?? undefined
  };

  const client = createOAuth2Instance(config);
  client.setCredentials(tokenData);

  client.on('tokens', (tokens) => {
    const updated: StoredTokenData = {
      ...tokenData,
      ...(tokens.access_token ? { access_token: tokens.access_token } : {}),
      ...(tokens.refresh_token ? { refresh_token: tokens.refresh_token } : {}),
      ...(tokens.expiry_date ? { expiry_date: tokens.expiry_date } : {})
    };
    try {
      fs.mkdirSync(path.dirname(config.tokenFilePath), { recursive: true });
      fs.writeFileSync(config.tokenFilePath, JSON.stringify(updated, null, 2), 'utf8');
    } catch {
      // Non-fatal if token persistence temporarily fails.
    }
  });

  return client;
}

export function generateGoogleAuthUrl(
  config: GoogleOAuthConfig,
  scopes: readonly string[]
): string {
  const client = createOAuth2Instance(config);
  return client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [...scopes]
  });
}

export async function exchangeGoogleAuthCode(
  config: GoogleOAuthConfig,
  code: string
): Promise<void> {
  const client = createOAuth2Instance(config);
  const { tokens } = await client.getToken(code);
  fs.mkdirSync(path.dirname(config.tokenFilePath), { recursive: true });
  fs.writeFileSync(config.tokenFilePath, JSON.stringify(tokens, null, 2), 'utf8');
}
