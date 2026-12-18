import type { GmailSentWatcherAdapter } from '@bluechip-automations/google';
import type { Logger } from 'pino';
import type { StateRepository } from '../repositories/state.repository.js';

export class SentWatcherService {
  private readonly sentWatcher: GmailSentWatcherAdapter;
  private readonly stateRepository: StateRepository;
  private readonly logger: Logger;
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(
    sentWatcher: GmailSentWatcherAdapter,
    stateRepository: StateRepository,
    logger: Logger
  ) {
    this.sentWatcher = sentWatcher;
    this.stateRepository = stateRepository;
    this.logger = logger;
  }

  start(intervalMs: number): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.checkPendingDrafts();
    }, intervalMs);
    this.logger.info({ intervalMs }, 'Gmail sent-draft watcher started');
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async checkPendingDrafts(): Promise<number> {
    if (this.isRunning) return 0;
    this.isRunning = true;

    try {
      const pendingJobs = await this.stateRepository.listJobsByStatus('draft_pending');
      if (pendingJobs.length === 0) return 0;

      let detectedCount = 0;
      for (const job of pendingJobs) {
        const result = await this.sentWatcher.checkIfDraftWasSent(
          job.draftId,
          job.candidateName,
          job.candidateEmail
        );
        if (!result.wasSent) continue;

        await this.stateRepository.updateJobStatus(job.id, 'email_sent', {
          sentDetectedAt: new Date().toISOString()
        });
        detectedCount++;
        this.logger.info(
          { candidateName: job.candidateName, draftId: job.draftId, detectedBy: result.detectedBy },
          'Detected sent Gmail draft; queued LinkedIn notification'
        );
      }

      return detectedCount;
    } catch (err) {
      this.logger.error({ err }, 'Sent-draft watcher cycle failed');
      return 0;
    } finally {
      this.isRunning = false;
    }
  }
}
