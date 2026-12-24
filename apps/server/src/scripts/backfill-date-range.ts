import {
  API_ROUTES,
  validateBackfillDateRange,
  type BackfillDateRangeJob,
  type CreateBackfillResponse
} from '@bluechip-automations/shared';
import { loadAppConfig } from '../config/env.js';

interface ParsedCliArgs {
  startDate?: string;
  endDate?: string;
  serverUrl?: string;
  statusOnly: boolean;
  noNotify: boolean;
}

function parseArgs(argv: string[]): ParsedCliArgs {
  const positionals: string[] = [];
  let startDate: string | undefined;
  let endDate: string | undefined;
  let serverUrl: string | undefined;
  let statusOnly = false;
  let noNotify = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (arg === '--from' || arg === '--start') {
      startDate = argv[++i];
    } else if (arg === '--to' || arg === '--end') {
      endDate = argv[++i];
    } else if (arg === '--server') {
      serverUrl = argv[++i];
    } else if (arg === '--status') {
      statusOnly = true;
    } else if (arg === '--no-notify') {
      noNotify = true;
    } else if (!arg.startsWith('-')) {
      positionals.push(arg);
    }
  }

  return {
    startDate: startDate ?? positionals[0],
    endDate: endDate ?? positionals[1],
    serverUrl,
    statusOnly,
    noNotify
  };
}

function printUsage(): void {
  console.error(
    [
      'Usage:',
      '  pnpm backfill --from YYYY-MM-DD --to YYYY-MM-DD [--no-notify] [--server http://localhost:3000]',
      '  pnpm backfill --status',
      '',
      'Rules:',
      '  - Dev-only option (not exposed in the Chrome extension UI).',
      '  - Maximum 3 calendar months between startDate and endDate.',
      '  - --no-notify skips queuing post-draft LinkedIn DMs for this backfill batch.',
      '  - Scans both read and unread LinkedIn threads in range; already-processed attachments are skipped.'
    ].join('\n')
  );
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const config = loadAppConfig();
  const baseUrl = (args.serverUrl || `http://localhost:${config.port}`).replace(/\/+$/, '');

  if (args.statusOnly) {
    const res = await fetch(`${baseUrl}${API_ROUTES.DEV_BACKFILL}`);
    if (!res.ok) {
      throw new Error(`Failed to fetch backfill jobs (HTTP ${res.status})`);
    }
    const data = (await res.json()) as { jobs: BackfillDateRangeJob[] };
    if (data.jobs.length === 0) {
      console.log('No backfill jobs recorded.');
      return;
    }
    for (const job of data.jobs.slice(-10)) {
      console.log(
        `${job.id} | ${job.startDate}..${job.endDate} | ${job.status} | scanned=${job.scannedThreads ?? 0} captured=${job.capturedCount ?? 0} skipped=${job.skippedCount ?? 0} failed=${job.failedCount ?? 0}`
      );
    }
    return;
  }

  if (!args.startDate || !args.endDate) {
    printUsage();
    process.exit(1);
  }

  const check = validateBackfillDateRange(args.startDate, args.endDate);
  if (!check.valid) {
    console.error(`Validation error: ${check.error}`);
    process.exit(1);
  }

  const res = await fetch(`${baseUrl}${API_ROUTES.DEV_BACKFILL}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      startDate: check.startIso,
      endDate: check.endIso,
      ...(args.noNotify ? { noNotify: true } : {})
    })
  });

  const payload = (await res.json().catch(() => null)) as CreateBackfillResponse | null;
  if (!res.ok || !payload?.success || !payload.job) {
    console.error(
      `Failed to enqueue backfill job: ${payload?.error ?? `HTTP ${res.status}`}`
    );
    process.exit(1);
  }

  console.log(
    `Queued dev backfill job ${payload.job.id}: ${payload.job.startDate} -> ${payload.job.endDate} (read + unread threads).`
  );
  console.log(
    'The Chrome Extension will pick it up on its next poll cycle (or immediately when you click Scan Now).'
  );
  console.log(`Check progress anytime with: pnpm backfill --status`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
