import type {
  NotificationAckResponse,
  PendingNotificationsResponse
} from '@bluechip-automations/shared';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { StateRepository } from '../repositories/state.repository.js';
import type { SentWatcherService } from '../services/sent-watcher.service.js';

const ackBodySchema = z.object({
  id: z.string().min(1),
  status: z.enum(['sent', 'failed']),
  error: z.string().optional()
});

export class NotificationController {
  private readonly stateRepository: StateRepository;
  private readonly sentWatcher: SentWatcherService;
  private readonly logger: Logger;

  constructor(
    stateRepository: StateRepository,
    sentWatcher: SentWatcherService,
    logger: Logger
  ) {
    this.stateRepository = stateRepository;
    this.sentWatcher = sentWatcher;
    this.logger = logger;
  }

  listPending = async (_req: Request, res: Response): Promise<void> => {
    await this.sentWatcher.checkPendingDrafts();
    const notifications = await this.stateRepository.listJobsByStatus('email_sent');
    const payload: PendingNotificationsResponse = { notifications };
    res.json(payload);
  };

  acknowledge = async (req: Request, res: Response): Promise<void> => {
    const parsed = ackBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: 'Invalid acknowledgment payload' });
      return;
    }

    const { id, status, error } = parsed.data;
    const nextStatus = status === 'sent' ? 'linkedin_notified' : 'notification_failed';
    const previousJob = await this.stateRepository.getJobById(id);
    if (!previousJob) {
      res.status(404).json({ success: false, error: 'Notification job not found' });
      return;
    }

    const updated = await this.stateRepository.updateJobStatus(id, nextStatus, {
      ...(status === 'sent' ? { notifiedAt: new Date().toISOString(), error: null } : {}),
      ...(status === 'failed' && error ? { error } : {})
    });

    if (!updated) {
      res.status(404).json({ success: false, error: 'Notification job not found' });
      return;
    }

    const isRedundantAck =
      previousJob.status === nextStatus &&
      (nextStatus !== 'notification_failed' || previousJob.error === error);

    if (!isRedundantAck) {
      if (status === 'sent') {
        this.logger.info(
          {
            jobId: id,
            candidateName: previousJob.candidateName,
            threadId: previousJob.threadId,
            status: nextStatus
          },
          'LinkedIn reminder notification sent'
        );
      } else {
        this.logger.warn(
          {
            jobId: id,
            candidateName: previousJob.candidateName,
            threadId: previousJob.threadId,
            status: nextStatus,
            ...(error ? { error } : {})
          },
          'LinkedIn reminder notification failed'
        );
      }
    }

    const payload: NotificationAckResponse = { success: true };
    res.json(payload);
  };
}
