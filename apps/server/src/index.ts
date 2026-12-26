import {
  DriveCsvAdapter,
  GmailDraftAdapter,
  GmailSentWatcherAdapter
} from '@bluechip-automations/google';
import cors from 'cors';
import express from 'express';
import { loadAppConfig } from './config/env.js';
import { logger } from './config/logger.js';
import { BackfillController } from './controllers/backfill.controller.js';
import { createHealthHandler } from './controllers/health.controller.js';
import { NotificationController } from './controllers/notification.controller.js';
import { ProposalController } from './controllers/proposal.controller.js';
import { ResumeController } from './controllers/resume.controller.js';
import { JsonStateRepository } from './repositories/state.repository.js';
import { createApiRouter } from './routes/index.js';
import { ProposalService } from './services/proposal.service.js';
import { ResumePipelineService } from './services/resume-pipeline.service.js';
import { SentWatcherService } from './services/sent-watcher.service.js';

function bootstrap(): void {
  const config = loadAppConfig();

  const stateRepository = new JsonStateRepository(config.stateFilePath);
  const driveCsvAdapter = new DriveCsvAdapter(config.googleOAuth, config.driveCsv);
  const gmailDraftAdapter = new GmailDraftAdapter(config.googleOAuth, config.emailDraft);
  const sentWatcherAdapter = new GmailSentWatcherAdapter(config.googleOAuth);

  const resumePipeline = new ResumePipelineService({
    aiConfig: config.ai,
    driveCsvAdapter,
    gmailDraftAdapter,
    gmailSentWatcherAdapter: sentWatcherAdapter,
    stateRepository,
    logger,
    asyncConcurrency: config.asyncConcurrency
  });

  const sentWatcher = new SentWatcherService(sentWatcherAdapter, stateRepository, logger);
  const proposalService = new ProposalService(config.proposals, stateRepository, logger);
  const healthHandler = createHealthHandler(config.extensionVersion, stateRepository);
  const resumeController = new ResumeController(resumePipeline);
  const notificationController = new NotificationController(stateRepository, sentWatcher, logger);
  const backfillController = new BackfillController(stateRepository, logger);
  const proposalController = new ProposalController(proposalService);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '25mb' }));
  app.use(
    createApiRouter({
      healthHandler,
      resumeController,
      notificationController,
      backfillController,
      proposalController
    })
  );

  const server = app.listen(config.port, () => {
    logger.info(
      {
        port: config.port,
        aiConfigured: Boolean(config.ai),
        aiProvider: config.ai?.provider ?? 'template-fallback',
        asyncConcurrency: config.asyncConcurrency,
        driveCsv: `${config.driveCsv.folderName}/${config.driveCsv.fileName}`,
        proposalDailyLimit: config.proposals.dailyLimit,
        proposalCheckIntervalMinutes: config.proposals.checkIntervalMinutes,
        followupDelayHours: config.proposals.followupDelayHours,
        proposalDryRun: config.proposals.dryRun
      },
      'Bluechip automations server listening'
    );
    sentWatcher.start(config.sentWatcherIntervalMs);
  });

  const shutdown = async (): Promise<void> => {
    logger.info('Shutting down server (draining queued resume tasks)');
    sentWatcher.stop();
    await resumePipeline.drain();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });
}

bootstrap();
