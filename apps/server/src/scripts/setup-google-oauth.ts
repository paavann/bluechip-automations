import http from 'node:http';
import { URL } from 'node:url';
import {
  DEFAULT_GOOGLE_OAUTH_SCOPES,
  exchangeGoogleAuthCode,
  generateGoogleAuthUrl
} from '@bluechip-automations/google';
import open from 'open';
import { loadAppConfig } from '../config/env.js';

async function main(): Promise<void> {
  const config = loadAppConfig();
  const { googleOAuth } = config;

  if (!googleOAuth.clientId || !googleOAuth.clientSecret) {
    console.error('Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET in .env');
    process.exit(1);
  }

  const redirect = new URL(googleOAuth.redirectUri);
  const listenPort = Number(redirect.port) || 3000;
  const authUrl = generateGoogleAuthUrl(googleOAuth, DEFAULT_GOOGLE_OAUTH_SCOPES);

  console.log('\nGoogle OAuth Setup');
  console.log(`Token output: ${googleOAuth.tokenFilePath}`);
  console.log(`Opening browser for authorization...\n${authUrl}\n`);

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? '/', googleOAuth.redirectUri);
      if (reqUrl.pathname !== redirect.pathname) {
        res.writeHead(404).end('Not found');
        return;
      }

      const code = reqUrl.searchParams.get('code');
      const errParam = reqUrl.searchParams.get('error');

      if (errParam || !code) {
        res.writeHead(400).end(`Authorization failed: ${errParam ?? 'missing code'}`);
        server.close();
        process.exit(1);
      }

      await exchangeGoogleAuthCode(googleOAuth, code);
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<h2>Google OAuth authorized! You can close this window.</h2>');
      console.log(`Saved Google OAuth token to ${googleOAuth.tokenFilePath}`);
      server.close(() => process.exit(0));
    } catch (err) {
      res.writeHead(500).end('OAuth token exchange failed');
      console.error(err);
      server.close(() => process.exit(1));
    }
  });

  server.listen(listenPort, () => {
    void open(authUrl).catch(() => {
      console.log('Could not auto-open browser; please open the URL printed above manually.');
    });
  });
}

void main();
