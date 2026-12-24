import { DriveCsvAdapter, GmailDraftAdapter } from '@bluechip-automations/google';
import { loadAppConfig } from '../config/env.js';
import { JsonStateRepository } from '../repositories/state.repository.js';

interface ResetCliOptions {
  dryRun: boolean;
  includeProposals: boolean;
}

function parseArgs(argv: string[]): ResetCliOptions {
  let dryRun = false;
  let includeProposals = false;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--include-proposals' || arg === '--all') {
      includeProposals = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage:',
          '  pnpm reset:test [--dry-run] [--include-proposals]',
          '',
          'What it resets:',
          '  1. Deletes ONLY Gmail drafts created by this pipeline (from workflow_state.json).',
          '  2. Deletes ONLY the configured candidates CSV inside the Drive folder.',
          '  3. Clears resume dedup/job history in workflow_state.json.',
          '  4. Stamps a reset marker so the browser extension clears its local cache on next poll/open.'
        ].join('\n')
      );
      process.exit(0);
    }
  }

  return { dryRun, includeProposals };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const config = loadAppConfig();
  const stateRepository = new JsonStateRepository(config.stateFilePath);

  const [jobs, trackedResumes, proposalLeads] = await Promise.all([
    stateRepository.listJobs(),
    stateRepository.listProcessedResumes(),
    stateRepository.listProposalLeads()
  ]);

  const draftIds = Array.from(
    new Set(jobs.map((job) => job.draftId?.trim() ?? '').filter((id) => id.length > 0))
  );

  console.log(options.dryRun ? '\n[DRY RUN] Test Reset Preview' : '\nResetting Resume Test State');
  console.log(`State file: ${config.stateFilePath}`);
  console.log(`Drive target: ${config.driveCsv.folderName}/${config.driveCsv.fileName}`);
  console.log(`Tracked resume jobs: ${jobs.length} (draft IDs: ${draftIds.length})`);
  console.log(`Tracked resume records: ${trackedResumes.length}`);
  if (options.includeProposals) {
    console.log(`Tracked proposal leads to clear: ${proposalLeads.length}`);
  } else {
    console.log(`Proposal leads preserved: ${proposalLeads.length}`);
  }

  if (options.dryRun) {
    if (draftIds.length > 0) {
      console.log(`Would delete Gmail draft IDs: ${draftIds.join(', ')}`);
    }
    console.log('No changes written (re-run without --dry-run to execute).');
    return;
  }

  const gmailAdapter = new GmailDraftAdapter(config.googleOAuth, config.emailDraft);
  const driveAdapter = new DriveCsvAdapter(config.googleOAuth, config.driveCsv);

  const draftResult = await gmailAdapter.deleteDraftsByIds(draftIds);
  if (!draftResult.oauthConfigured) {
    console.warn('Warning: Google OAuth token missing/unconfigured; skipped Gmail draft cleanup.');
  } else {
    console.log(
      `Gmail drafts -> deleted: ${draftResult.deletedIds.length}, already gone: ${draftResult.missingIds.length}, failed: ${draftResult.failed.length}`
    );
    for (const item of draftResult.failed) {
      console.warn(`  Draft ${item.id} failed: ${item.error}`);
    }
  }

  const driveResult = await driveAdapter.deleteCsvFile();
  if (!driveResult.success) {
    console.warn(`Warning: Drive CSV delete skipped/failed: ${driveResult.error ?? 'unknown error'}`);
  } else if (driveResult.deletedFileIds.length === 0) {
    console.log(`Drive CSV -> none found (${config.driveCsv.folderName}/${config.driveCsv.fileName})`);
  } else {
    console.log(
      `Drive CSV -> deleted ${driveResult.deletedFileIds.length} file(s): ${driveResult.deletedFileIds.join(', ')}`
    );
  }

  const cleared = await stateRepository.resetResumeState({
    includeProposals: options.includeProposals
  });

  console.log(
    `Local state cleared -> dedupKeys=${cleared.clearedDedupKeys}, jobs=${cleared.clearedJobs}, resumes=${cleared.clearedResumes}, proposals=${cleared.clearedProposalLeads}`
  );
  console.log(`Extension auto-reset epoch stamped: ${cleared.resetAt}`);
  console.log(
    'Done. Open the extension popup or click "Scan Inbox Now" (or wait 1 min while server runs) so extension cache clears automatically.'
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
