import type {
  NotificationAckResponse,
  PendingNotificationsResponse
} from '@bluechip-automations/shared';
import type { Request, Response } from 'express';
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

  constructor(stateRepository: StateRepository, sentWatcher: SentWatcherService) {
    this.stateRepository = stateRepository;
    this.sentWatcher = sentWatcher;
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
    const updated = await this.stateRepository.updateJobStatus(id, nextStatus, {
      ...(status === 'sent' ? { notifiedAt: new Date().toISOString(), error: null } : {}),
      ...(status === 'failed' && error ? { error } : {})
    });

    if (!updated) {
      res.status(404).json({ success: false, error: 'Notification job not found' });
      return;
    }

    const payload: NotificationAckResponse = { success: true };
    res.json(payload);
  };
}
