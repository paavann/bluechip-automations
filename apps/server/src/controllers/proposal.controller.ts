import type {
  FollowupAckResponse,
  PendingFollowupsResponse
} from '@bluechip-automations/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { ProposalService } from '../services/proposal.service.js';

const submittedBodySchema = z.object({
  cardId: z.string().min(1),
  clientName: z.string().min(1),
  threadId: z.string().optional(),
  submittedAt: z.string().optional()
});

const followupAckBodySchema = z.object({
  id: z.string().min(1),
  status: z.enum(['sent', 'skipped_has_resume', 'skipped_no_proposal', 'failed']),
  threadId: z.string().optional(),
  error: z.string().optional()
});

export class ProposalController {
  private readonly proposalService: ProposalService;

  constructor(proposalService: ProposalService) {
    this.proposalService = proposalService;
  }

  getState = async (_req: Request, res: Response): Promise<void> => {
    const state = await this.proposalService.getState();
    res.json(state);
  };

  recordSubmitted = async (req: Request, res: Response): Promise<void> => {
    const parsed = submittedBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        submittedTodayCount: 0,
        remainingTodayCount: 0,
        error: 'Invalid proposal submission payload'
      });
      return;
    }

    const result = await this.proposalService.recordSubmitted(parsed.data);
    res.status(result.success ? 200 : 400).json(result);
  };

  listPendingFollowups = async (_req: Request, res: Response): Promise<void> => {
    const followups = await this.proposalService.listDueFollowups();
    const payload: PendingFollowupsResponse = { followups };
    res.json(payload);
  };

  acknowledgeFollowup = async (req: Request, res: Response): Promise<void> => {
    const parsed = followupAckBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: 'Invalid follow-up acknowledgment payload' });
      return;
    }

    const updated = await this.proposalService.acknowledgeFollowup(parsed.data);
    if (!updated) {
      res.status(404).json({ success: false, error: 'Proposal lead not found' });
      return;
    }

    const payload: FollowupAckResponse = { success: true };
    res.json(payload);
  };
}
