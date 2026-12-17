import fs from 'node:fs';
import path from 'node:path';
import type { CandidateWorkflowStatus, LinkedInNotificationJob } from '@bluechip-automations/shared';

export interface WorkflowStateSnapshot {
  processedDedupKeys: string[];
  jobs: LinkedInNotificationJob[];
}

export interface StateRepository {
  hasProcessedDedupKey(dedupKey: string): Promise<boolean>;
  markDedupKeyProcessed(dedupKey: string): Promise<void>;
  upsertJob(job: LinkedInNotificationJob): Promise<void>;
  listJobsByStatus(status: CandidateWorkflowStatus): Promise<LinkedInNotificationJob[]>;
  updateJobStatus(
    id: string,
    status: CandidateWorkflowStatus,
    patch?: Partial<Pick<LinkedInNotificationJob, 'sentDetectedAt' | 'notifiedAt' | 'error'>>
  ): Promise<boolean>;
}

const DEFAULT_SNAPSHOT: WorkflowStateSnapshot = {
  processedDedupKeys: [],
  jobs: []
};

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

  private readSnapshot(): WorkflowStateSnapshot {
    if (!fs.existsSync(this.filePath)) {
      return { processedDedupKeys: [], jobs: [] };
    }

    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<WorkflowStateSnapshot>;
      return {
        processedDedupKeys: Array.isArray(parsed.processedDedupKeys)
          ? parsed.processedDedupKeys
          : [],
        jobs: Array.isArray(parsed.jobs) ? parsed.jobs : []
      };
    } catch {
      return { ...DEFAULT_SNAPSHOT, processedDedupKeys: [], jobs: [] };
    }
  }

  private writeSnapshot(snapshot: WorkflowStateSnapshot): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(snapshot, null, 2), 'utf8');
  }
}
