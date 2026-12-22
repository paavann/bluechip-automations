import {
  buildProposalLeadId,
  extractFirstName,
  isValidProposalRecipientName,
  namesAreSimilar,
  type FollowupAckRequest,
  type FollowupAckStatus,
  type PendingFollowupJob,
  type ProposalLeadRecord,
  type ProposalLeadStatus,
  type ProposalRuntimeConfig,
  type ProposalStateResponse,
  type ProposalSubmittedRequest,
  type ProposalSubmittedResponse
} from '@bluechip-automations/shared';
import type { Logger } from 'pino';
import type { StateRepository } from '../repositories/state.repository.js';

const ACK_STATUS_MAP: Record<FollowupAckStatus, ProposalLeadStatus> = {
  sent: 'followup_sent',
  skipped_has_resume: 'skipped_has_resume',
  skipped_no_proposal: 'skipped_no_proposal',
  failed: 'followup_failed'
};

export class ProposalService {
  private readonly config: ProposalRuntimeConfig;
  private readonly stateRepository: StateRepository;
  private readonly logger: Logger;

  constructor(config: ProposalRuntimeConfig, stateRepository: StateRepository, logger: Logger) {
    this.config = config;
    this.stateRepository = stateRepository;
    this.logger = logger;
  }

  async getState(now = new Date()): Promise<ProposalStateResponse> {
    const leads = await this.stateRepository.listProposalLeads();
    const submittedTodayCount = countLeadsForLocalDay(leads, now);
    const remainingTodayCount = Math.max(0, this.config.dailyLimit - submittedTodayCount);

    return {
      config: this.config,
      processedCardIds: leads.map((lead) => lead.cardId),
      submittedNames: Array.from(new Set(leads.map((lead) => lead.clientName))),
      submittedTodayCount,
      remainingTodayCount
    };
  }

  async recordSubmitted(req: ProposalSubmittedRequest): Promise<ProposalSubmittedResponse> {
    const cleanName = req.clientName.trim().replace(/\s+/g, ' ');
    const cleanCardId = req.cardId.trim();

    if (
      !isValidProposalRecipientName(cleanName, {
        senderName: this.config.senderName
      })
    ) {
      return {
        success: false,
        submittedTodayCount: 0,
        remainingTodayCount: 0,
        error: `Rejected invalid proposal recipient name: "${cleanName}"`
      };
    }

    const now = new Date();
    const leads = await this.stateRepository.listProposalLeads();
    const todayKey = toLocalDateKey(now);

    const existing = leads.find(
      (lead) =>
        lead.cardId === cleanCardId ||
        (toLocalDateKey(new Date(lead.submittedAt)) === todayKey &&
          namesAreSimilar(lead.clientName, cleanName))
    );

    if (existing) {
      const submittedTodayCount = countLeadsForLocalDay(leads, now);
      return {
        success: true,
        duplicate: true,
        lead: existing,
        submittedTodayCount,
        remainingTodayCount: Math.max(0, this.config.dailyLimit - submittedTodayCount)
      };
    }

    const submittedAt =
      req.submittedAt && !Number.isNaN(Date.parse(req.submittedAt))
        ? new Date(req.submittedAt).toISOString()
        : now.toISOString();
    const followupDueAt = new Date(
      Date.parse(submittedAt) + this.config.followupDelayHours * 3_600_000
    ).toISOString();

    const lead: ProposalLeadRecord = {
      id: buildProposalLeadId(cleanCardId, cleanName, submittedAt),
      cardId: cleanCardId,
      clientName: cleanName,
      firstName: extractFirstName(cleanName),
      ...(req.threadId?.trim() ? { threadId: req.threadId.trim() } : {}),
      status: 'proposal_sent',
      submittedAt,
      followupDueAt
    };

    await this.stateRepository.upsertProposalLead(lead);

    const updatedLeads = [...leads, lead];
    const submittedTodayCount = countLeadsForLocalDay(updatedLeads, now);
    const remainingTodayCount = Math.max(0, this.config.dailyLimit - submittedTodayCount);

    this.logger.info(
      {
        leadId: lead.id,
        clientName: lead.clientName,
        followupDueAt: lead.followupDueAt,
        submittedTodayCount,
        dailyLimit: this.config.dailyLimit
      },
      'Recorded submitted LinkedIn service proposal'
    );

    return {
      success: true,
      lead,
      submittedTodayCount,
      remainingTodayCount
    };
  }

  async listDueFollowups(now = new Date()): Promise<PendingFollowupJob[]> {
    const [leads, resumeJobs] = await Promise.all([
      this.stateRepository.listProposalLeads(),
      this.stateRepository.listJobs()
    ]);

    const dueJobs: PendingFollowupJob[] = [];
    const nowMs = now.getTime();

    for (const lead of leads) {
      if (lead.status !== 'proposal_sent') continue;

      const alreadyHasResume = resumeJobs.some(
        (job) =>
          (lead.threadId && job.threadId && lead.threadId === job.threadId) ||
          namesAreSimilar(lead.clientName, job.candidateName)
      );

      if (alreadyHasResume) {
        await this.stateRepository.updateProposalLeadStatus(lead.id, 'skipped_has_resume');
        this.logger.info(
          { leadId: lead.id, clientName: lead.clientName },
          'Skipped Step 8 follow-up because resume was already processed'
        );
        continue;
      }

      const dueAtMs = Date.parse(lead.followupDueAt);
      if (Number.isNaN(dueAtMs) || dueAtMs > nowMs) continue;

      dueJobs.push({
        id: lead.id,
        cardId: lead.cardId,
        clientName: lead.clientName,
        firstName: lead.firstName,
        ...(lead.threadId ? { threadId: lead.threadId } : {}),
        submittedAt: lead.submittedAt,
        followupDueAt: lead.followupDueAt,
        followupMessage: this.config.followupMessage
      });

      if (dueJobs.length >= this.config.followupBatchMax) {
        break;
      }
    }

    return dueJobs;
  }

  async acknowledgeFollowup(req: FollowupAckRequest): Promise<boolean> {
    const nextStatus = ACK_STATUS_MAP[req.status];
    const updated = await this.stateRepository.updateProposalLeadStatus(req.id, nextStatus, {
      ...(req.threadId ? { threadId: req.threadId } : {}),
      ...(req.status === 'sent' ? { followupSentAt: new Date().toISOString() } : {}),
      ...(req.error ? { error: req.error } : {})
    });

    if (updated) {
      this.logger.info(
        { leadId: req.id, status: nextStatus, error: req.error },
        'Updated Step 8 follow-up lead status'
      );
    }

    return updated;
  }
}

function countLeadsForLocalDay(leads: ProposalLeadRecord[], reference: Date): number {
  const targetDay = toLocalDateKey(reference);
  let count = 0;

  for (const lead of leads) {
    const parsed = new Date(lead.submittedAt);
    if (!Number.isNaN(parsed.getTime()) && toLocalDateKey(parsed) === targetDay) {
      count++;
    }
  }

  return count;
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
