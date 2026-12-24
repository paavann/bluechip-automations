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
  listJobs(): Promise<LinkedInNotificationJob[]>;
  listJobsByStatus(status: CandidateWorkflowStatus): Promise<LinkedInNotificationJob[]>;
  updateJobStatus(
    id: string,
    status: CandidateWorkflowStatus,
    patch?: Partial<Pick<LinkedInNotificationJob, 'sentDetectedAt' | 'notifiedAt' | 'error'>>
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
    patch?: Partial<Pick<LinkedInNotificationJob, 'sentDetectedAt' | 'notifiedAt' | 'error'>>
  ): Promise<boolean> {
    const state = this.readSnapshot();
    const job = state.jobs.find((item) => item.id === id);
    if (!job) return false;

    job.status = status;
    if (patch?.sentDetectedAt) job.sentDetectedAt = patch.sentDetectedAt;
    if (patch?.notifiedAt) job.notifiedAt = patch.notifiedAt;
    if (patch?.error !== undefined) job.error = patch.error;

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
    if (patch?.startedAt !== undefined) job.startedAt = patch.startedAt;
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

  private readSnapshot(): WorkflowStateSnapshot {
    if (!fs.existsSync(this.filePath)) {
      return {
        processedDedupKeys: [],
        processedResumes: [],
        jobs: [],
        backfillJobs: [],
        proposalLeads: []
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
        proposalLeads: Array.isArray(parsed.proposalLeads) ? parsed.proposalLeads : []
      };
    } catch {
      return {
        processedDedupKeys: [],
        processedResumes: [],
        jobs: [],
        backfillJobs: [],
        proposalLeads: []
      };
    }
  }

  private writeSnapshot(snapshot: WorkflowStateSnapshot): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(snapshot, null, 2), 'utf8');
  }
}
