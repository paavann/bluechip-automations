import crypto from 'node:crypto';
import {
  validateBackfillDateRange,
  type BackfillAckResponse,
  type BackfillDateRangeJob,
  type CreateBackfillResponse,
  type PendingBackfillResponse
} from '@bluechip-automations/shared';
import type { Request, Response } from 'express';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { StateRepository } from '../repositories/state.repository.js';

const createBackfillSchema = z.object({
  startDate: z.string().min(1),
  endDate: z.string().min(1),
  noNotify: z.boolean().optional()
});

const ackBackfillSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['running', 'completed', 'failed']),
  scannedThreads: z.number().int().nonnegative().optional(),
  capturedCount: z.number().int().nonnegative().optional(),
  skippedCount: z.number().int().nonnegative().optional(),
  failedCount: z.number().int().nonnegative().optional(),
  error: z.string().optional()
});

export class BackfillController {
  private readonly stateRepository: StateRepository;
  private readonly logger: Logger;

  constructor(stateRepository: StateRepository, logger: Logger) {
    this.stateRepository = stateRepository;
    this.logger = logger;
  }

  create = async (req: Request, res: Response): Promise<void> => {
    const parsed = createBackfillSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        error: 'Expected { startDate: "YYYY-MM-DD", endDate: "YYYY-MM-DD" }'
      } satisfies CreateBackfillResponse);
      return;
    }

    const validation = validateBackfillDateRange(parsed.data.startDate, parsed.data.endDate);
    if (!validation.valid) {
      res.status(400).json({
        success: false,
        error: validation.error
      } satisfies CreateBackfillResponse);
      return;
    }

    const existingActive = await this.stateRepository.getActiveBackfillJob();
    if (existingActive) {
      res.status(409).json({
        success: false,
        job: existingActive,
        error: `A backfill job (${existingActive.id}: ${existingActive.startDate} to ${existingActive.endDate}, status=${existingActive.status}) is already active.`
      } satisfies CreateBackfillResponse);
      return;
    }

    const job: BackfillDateRangeJob = {
      id: crypto.randomUUID(),
      startDate: validation.startIso,
      endDate: validation.endIso,
      unreadOnly: false,
      ...(parsed.data.noNotify ? { skipNotify: true } : {}),
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    await this.stateRepository.enqueueBackfillJob(job);
    this.logger.info(
      { id: job.id, startDate: job.startDate, endDate: job.endDate },
      'Dev backfill date-range job queued'
    );

    res.status(201).json({ success: true, job } satisfies CreateBackfillResponse);
  };

  list = async (_req: Request, res: Response): Promise<void> => {
    const jobs = await this.stateRepository.listBackfillJobs();
    res.json({ jobs });
  };

  getPending = async (_req: Request, res: Response): Promise<void> => {
    const job = await this.stateRepository.getNextPendingBackfillJob();
    res.json({ job } satisfies PendingBackfillResponse);
  };

  acknowledge = async (req: Request, res: Response): Promise<void> => {
    const parsed = ackBackfillSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: 'Invalid backfill ack payload' });
      return;
    }

    const { id, status, scannedThreads, capturedCount, skippedCount, failedCount, error } =
      parsed.data;
    const nowIso = new Date().toISOString();

    const updated = await this.stateRepository.updateBackfillJobStatus(id, status, {
      ...(status === 'running' ? { startedAt: nowIso } : { completedAt: nowIso }),
      ...(scannedThreads !== undefined ? { scannedThreads } : {}),
      ...(capturedCount !== undefined ? { capturedCount } : {}),
      ...(skippedCount !== undefined ? { skippedCount } : {}),
      ...(failedCount !== undefined ? { failedCount } : {}),
      ...(error !== undefined ? { error } : {})
    });

    if (!updated) {
      res.status(404).json({ success: false, error: 'Backfill job not found' });
      return;
    }

    this.logger.info(
      { id, status, scannedThreads, capturedCount, skippedCount, failedCount, error },
      'Dev backfill job status updated'
    );

    res.json({ success: true } satisfies BackfillAckResponse);
  };
}
