import fs from 'node:fs';
import path from 'node:path';
import type {
  BackfillDateRangeJob,
  BackfillJobStatus,
  CandidateWorkflowStatus,
  LinkedInNotificationJob,
  ProcessedResumeRecord,
  ProposalLeadRecord,
  ProposalLeadStatus
} from '@bluechip-automations/shared';

export interface WorkflowStateSnapshot {
  processedDedupKeys: string[];
  processedResumes: ProcessedResumeRecord[];
  jobs: LinkedInNotificationJob[];
  backfillJobs: BackfillDateRangeJob[];
  proposalLeads: ProposalLeadRecord[];
  resumeResetAt?: string | null;
}

export interface ResetResumeStateResult {
  clearedDedupKeys: number;
  clearedResumes: number;
  clearedJobs: number;
  clearedBackfillJobs: number;
  clearedProposalLeads: number;
  resetAt: string;
}

export type BackfillJobPatch = Partial<
  Pick<
    BackfillDateRangeJob,
    | 'startedAt'
    | 'completedAt'
    | 'scannedThreads'
    | 'capturedCount'
    | 'skippedCount'
    | 'failedCount'
    | 'error'
  >
>;

export type ProposalLeadPatch = Partial<
  Pick<ProposalLeadRecord, 'threadId' | 'followupSentAt' | 'error'>
>;

export interface StateRepository {
  hasProcessedDedupKey(dedupKey: string): Promise<boolean>;
  markDedupKeyProcessed(dedupKey: string): Promise<void>;
  recordProcessedResume(entry: ProcessedResumeRecord): Promise<void>;
  listProcessedResumes(): Promise<ProcessedResumeRecord[]>;
  upsertJob(job: LinkedInNotificationJob): Promise<void>;
  getJobById(id: string): Promise<LinkedInNotificationJob | null>;
  listJobs(): Promise<LinkedInNotificationJob[]>;
  listJobsByStatus(status: CandidateWorkflowStatus): Promise<LinkedInNotificationJob[]>;
  updateJobStatus(
    id: string,
    status: CandidateWorkflowStatus,
    patch?: Partial<
      Pick<LinkedInNotificationJob, 'sentDetectedAt' | 'notifiedAt'> & {
        error: string | null;
        draftMissingSince: string | null;
      }
    >
  ): Promise<boolean>;
  enqueueBackfillJob(job: BackfillDateRangeJob): Promise<void>;
  listBackfillJobs(): Promise<BackfillDateRangeJob[]>;
  getActiveBackfillJob(): Promise<BackfillDateRangeJob | null>;
  getNextPendingBackfillJob(): Promise<BackfillDateRangeJob | null>;
  updateBackfillJobStatus(
    id: string,
    status: BackfillJobStatus,
    patch?: BackfillJobPatch
  ): Promise<boolean>;
  listProposalLeads(): Promise<ProposalLeadRecord[]>;
  upsertProposalLead(lead: ProposalLeadRecord): Promise<void>;
  updateProposalLeadStatus(
    id: string,
    status: ProposalLeadStatus,
    patch?: ProposalLeadPatch
  ): Promise<boolean>;
  getResumeResetAt(): Promise<string | null>;
  resetResumeState(options?: { includeProposals?: boolean }): Promise<ResetResumeStateResult>;
}

const MAX_BACKFILL_HISTORY = 25;

export class JsonStateRepository implements StateRepository {
  private readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async hasProcessedDedupKey(dedupKey: string): Promise<boolean> {
    const state = this.readSnapshot();
    return state.processedDedupKeys.includes(dedupKey);
  }

  async markDedupKeyProcessed(dedupKey: string): Promise<void> {
    const state = this.readSnapshot();
    if (!state.processedDedupKeys.includes(dedupKey)) {
      state.processedDedupKeys.push(dedupKey);
      this.writeSnapshot(state);
    }
  }

  async recordProcessedResume(entry: ProcessedResumeRecord): Promise<void> {
    const state = this.readSnapshot();
    if (!state.processedResumes.some((item) => item.dedupKey === entry.dedupKey)) {
      state.processedResumes.push(entry);
      this.writeSnapshot(state);
    }
  }

  async listProcessedResumes(): Promise<ProcessedResumeRecord[]> {
    const state = this.readSnapshot();
    return state.processedResumes;
  }

  async upsertJob(job: LinkedInNotificationJob): Promise<void> {
    const state = this.readSnapshot();
    const index = state.jobs.findIndex((existing) => existing.id === job.id);
    if (index >= 0) {
      state.jobs[index] = job;
    } else {
      state.jobs.push(job);
    }
    this.writeSnapshot(state);
  }

  async getJobById(id: string): Promise<LinkedInNotificationJob | null> {
    const state = this.readSnapshot();
    return state.jobs.find((item) => item.id === id) ?? null;
  }

  async listJobs(): Promise<LinkedInNotificationJob[]> {
    const state = this.readSnapshot();
    return state.jobs;
  }

  async listJobsByStatus(status: CandidateWorkflowStatus): Promise<LinkedInNotificationJob[]> {
    const state = this.readSnapshot();
    return state.jobs.filter((job) => job.status === status);
  }

  async updateJobStatus(
    id: string,
    status: CandidateWorkflowStatus,
    patch?: Partial<
      Pick<LinkedInNotificationJob, 'sentDetectedAt' | 'notifiedAt'> & {
        error: string | null;
        draftMissingSince: string | null;
      }
    >
  ): Promise<boolean> {
    const state = this.readSnapshot();
    const job = state.jobs.find((item) => item.id === id);
    if (!job) return false;

    job.status = status;
    if (patch?.sentDetectedAt && !job.sentDetectedAt) job.sentDetectedAt = patch.sentDetectedAt;
    if (patch?.notifiedAt && !job.notifiedAt) job.notifiedAt = patch.notifiedAt;
    if (patch?.error !== undefined) {
      if (patch.error === null) {
        delete job.error;
      } else {
        job.error = patch.error;
      }
    }
    if (patch?.draftMissingSince !== undefined) {
      if (patch.draftMissingSince === null) {
        delete job.draftMissingSince;
      } else {
        job.draftMissingSince = patch.draftMissingSince;
      }
    }

    this.writeSnapshot(state);
    return true;
  }

  async enqueueBackfillJob(job: BackfillDateRangeJob): Promise<void> {
    const state = this.readSnapshot();
    state.backfillJobs.push(job);
    if (state.backfillJobs.length > MAX_BACKFILL_HISTORY) {
      state.backfillJobs = state.backfillJobs.slice(-MAX_BACKFILL_HISTORY);
    }
    this.writeSnapshot(state);
  }

  async listBackfillJobs(): Promise<BackfillDateRangeJob[]> {
    const state = this.readSnapshot();
    return state.backfillJobs;
  }

  async getActiveBackfillJob(): Promise<BackfillDateRangeJob | null> {
    const state = this.readSnapshot();
    return (
      state.backfillJobs.find((job) => job.status === 'pending' || job.status === 'running') ??
      null
    );
  }

  async getNextPendingBackfillJob(): Promise<BackfillDateRangeJob | null> {
    const state = this.readSnapshot();
    return state.backfillJobs.find((job) => job.status === 'pending') ?? null;
  }

  async updateBackfillJobStatus(
    id: string,
    status: BackfillJobStatus,
    patch?: BackfillJobPatch
  ): Promise<boolean> {
    const state = this.readSnapshot();
    const job = state.backfillJobs.find((item) => item.id === id);
    if (!job) return false;

    job.status = status;
    if (patch?.startedAt !== undefined && !job.startedAt) job.startedAt = patch.startedAt;
    if (patch?.completedAt !== undefined) job.completedAt = patch.completedAt;
    if (patch?.scannedThreads !== undefined) job.scannedThreads = patch.scannedThreads;
    if (patch?.capturedCount !== undefined) job.capturedCount = patch.capturedCount;
    if (patch?.skippedCount !== undefined) job.skippedCount = patch.skippedCount;
    if (patch?.failedCount !== undefined) job.failedCount = patch.failedCount;
    if (patch?.error !== undefined) job.error = patch.error;

    this.writeSnapshot(state);
    return true;
  }

  async listProposalLeads(): Promise<ProposalLeadRecord[]> {
    const state = this.readSnapshot();
    return state.proposalLeads;
  }

  async upsertProposalLead(lead: ProposalLeadRecord): Promise<void> {
    const state = this.readSnapshot();
    const index = state.proposalLeads.findIndex(
      (existing) => existing.id === lead.id || existing.cardId === lead.cardId
    );
    if (index >= 0) {
      state.proposalLeads[index] = lead;
    } else {
      state.proposalLeads.push(lead);
    }
    this.writeSnapshot(state);
  }

  async updateProposalLeadStatus(
    id: string,
    status: ProposalLeadStatus,
    patch?: ProposalLeadPatch
  ): Promise<boolean> {
    const state = this.readSnapshot();
    const lead = state.proposalLeads.find((item) => item.id === id);
    if (!lead) return false;

    lead.status = status;
    if (patch?.threadId !== undefined) lead.threadId = patch.threadId;
    if (patch?.followupSentAt !== undefined) lead.followupSentAt = patch.followupSentAt;
    if (patch?.error !== undefined) lead.error = patch.error;

    this.writeSnapshot(state);
    return true;
  }

  async getResumeResetAt(): Promise<string | null> {
    const state = this.readSnapshot();
    return state.resumeResetAt ?? null;
  }

  async resetResumeState(
    options: { includeProposals?: boolean } = {}
  ): Promise<ResetResumeStateResult> {
    const state = this.readSnapshot();
    const resetAt = new Date().toISOString();

    const result: ResetResumeStateResult = {
      clearedDedupKeys: state.processedDedupKeys.length,
      clearedResumes: state.processedResumes.length,
      clearedJobs: state.jobs.length,
      clearedBackfillJobs: state.backfillJobs.length,
      clearedProposalLeads: options.includeProposals ? state.proposalLeads.length : 0,
      resetAt
    };

    const nextSnapshot: WorkflowStateSnapshot = {
      processedDedupKeys: [],
      processedResumes: [],
      jobs: [],
      backfillJobs: [],
      proposalLeads: options.includeProposals ? [] : state.proposalLeads,
      resumeResetAt: resetAt
    };

    this.writeSnapshot(nextSnapshot);
    return result;
  }

  private readSnapshot(): WorkflowStateSnapshot {
    if (!fs.existsSync(this.filePath)) {
      return {
        processedDedupKeys: [],
        processedResumes: [],
        jobs: [],
        backfillJobs: [],
        proposalLeads: [],
        resumeResetAt: null
      };
    }

    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<WorkflowStateSnapshot>;
      return {
        processedDedupKeys: Array.isArray(parsed.processedDedupKeys)
          ? parsed.processedDedupKeys
          : [],
        processedResumes: Array.isArray(parsed.processedResumes)
          ? parsed.processedResumes
          : [],
        jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
        backfillJobs: Array.isArray(parsed.backfillJobs) ? parsed.backfillJobs : [],
        proposalLeads: Array.isArray(parsed.proposalLeads) ? parsed.proposalLeads : [],
        resumeResetAt: typeof parsed.resumeResetAt === 'string' ? parsed.resumeResetAt : null
      };
    } catch {
      return {
        processedDedupKeys: [],
        processedResumes: [],
        jobs: [],
        backfillJobs: [],
        proposalLeads: [],
        resumeResetAt: null
      };
    }
  }

  private writeSnapshot(snapshot: WorkflowStateSnapshot): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(snapshot, null, 2), 'utf8');
  }
}
