import crypto from 'node:crypto';
import {
  extractCandidateWithIntroAi,
  generateResumeCritiqueWithAi,
  type AiProviderConfig
} from '@bluechip-automations/ai';
import type {
  DriveCsvAdapter,
  GmailDraftAdapter,
  GmailSentWatcherAdapter
} from '@bluechip-automations/google';
import { extractContactFallback, parseResumeBuffer } from '@bluechip-automations/resume-parser';
import {
  calculatePricing,
  extractFirstName,
  isTimestampOnLocalDate,
  type ResumeProcessRequest,
  type ResumeProcessResponse,
  type ResumeStatsResponse
} from '@bluechip-automations/shared';
import type { Logger } from 'pino';
import type { StateRepository } from '../repositories/state.repository.js';

export interface ResumePipelineDeps {
  aiConfig: AiProviderConfig | null;
  driveCsvAdapter: DriveCsvAdapter;
  gmailDraftAdapter: GmailDraftAdapter;
  gmailSentWatcherAdapter?: GmailSentWatcherAdapter;
  stateRepository: StateRepository;
  logger: Logger;
  asyncConcurrency?: number;
}

interface QueuedResumeTask {
  request: ResumeProcessRequest;
  parsedText: string;
}

export class ResumePipelineService {
  private readonly deps: ResumePipelineDeps;
  private readonly asyncConcurrency: number;
  private readonly inFlightDedupKeys = new Set<string>();
  private readonly asyncQueue: QueuedResumeTask[] = [];
  private activeWorkers = 0;
  private csvWriteQueue: Promise<unknown> = Promise.resolve();

  constructor(deps: ResumePipelineDeps) {
    this.deps = deps;
    this.asyncConcurrency = Math.max(1, Math.min(10, deps.asyncConcurrency ?? 3));
  }

  async processResume(request: ResumeProcessRequest): Promise<ResumeProcessResponse> {
    const { stateRepository, logger } = this.deps;

    const dedupKeys = [request.dedupKey, ...(request.alternateDedupKeys ?? [])];
    const alreadyInFlight = dedupKeys.some((key) => this.inFlightDedupKeys.has(key));
    const alreadyProcessed = (
      await Promise.all(dedupKeys.map((key) => stateRepository.hasProcessedDedupKey(key)))
    ).some(Boolean);

    if (alreadyInFlight || alreadyProcessed) {
      logger.info({ dedupKey: request.dedupKey }, 'Duplicate resume skipped');
      return {
        success: true,
        status: 'duplicate',
        message: 'Resume already processed or queued'
      };
    }

    // Decode into an in-memory Buffer only; drop PDF bytes immediately after extracting text.
    const buffer = Buffer.from(request.fileBase64, 'base64');
    if (buffer.byteLength === 0) {
      return {
        success: false,
        status: 'error',
        message: 'Uploaded resume file was empty',
        error: 'Empty file buffer'
      };
    }

    const parsed = await parseResumeBuffer(buffer, request.fileName, request.mimeType);
    if (!parsed.success || !parsed.readable) {
      logger.warn(
        { candidateName: request.candidateName, fileName: request.fileName, error: parsed.error },
        'Resume unreadable'
      );
      await stateRepository.markDedupKeyProcessed(request.dedupKey);
      return {
        success: false,
        status: 'unreadable',
        message: parsed.error ?? 'Resume text could not be extracted'
      };
    }

    this.inFlightDedupKeys.add(request.dedupKey);

    if (request.async) {
      this.asyncQueue.push({
        request: { ...request, fileBase64: '' },
        parsedText: parsed.text
      });
      this.pumpAsyncQueue();
      logger.info(
        {
          candidateName: request.candidateName,
          queuedCount: this.asyncQueue.length,
          activeWorkers: this.activeWorkers
        },
        'Queued resume for async background processing'
      );
      return {
        success: true,
        status: 'queued',
        message: 'Resume accepted and queued for background processing'
      };
    }

    try {
      return await this.executeParsedResume(request, parsed.text);
    } finally {
      this.inFlightDedupKeys.delete(request.dedupKey);
    }
  }

  async drain(timeoutMs = 15_000): Promise<void> {
    const startedAt = Date.now();
    while (
      (this.activeWorkers > 0 || this.asyncQueue.length > 0) &&
      Date.now() - startedAt < timeoutMs
    ) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  private pumpAsyncQueue(): void {
    while (this.activeWorkers < this.asyncConcurrency && this.asyncQueue.length > 0) {
      const task = this.asyncQueue.shift();
      if (!task) return;

      this.activeWorkers++;
      void this.executeParsedResume(task.request, task.parsedText)
        .catch((err) => {
          this.deps.logger.error(
            { candidateName: task.request.candidateName, err },
            'Queued background resume processing failed'
          );
        })
        .finally(() => {
          this.inFlightDedupKeys.delete(task.request.dedupKey);
          this.activeWorkers--;
          this.pumpAsyncQueue();
        });
    }
  }

  private async executeParsedResume(
    request: ResumeProcessRequest,
    parsedText: string
  ): Promise<ResumeProcessResponse> {
    const { stateRepository, logger } = this.deps;
    const fallbackContact = extractContactFallback(parsedText);

    const { profile, personalizedMessage } = await extractCandidateWithIntroAi(
      this.deps.aiConfig,
      parsedText,
      {
        candidateName: request.candidateName,
        phone: fallbackContact.phone,
        email: fallbackContact.email,
        location: fallbackContact.location,
        isInternational: fallbackContact.isInternational,
        yearsExperience: fallbackContact.yearsExperience
      }
    );

    const priorEmail = this.deps.gmailSentWatcherAdapter
      ? await this.deps.gmailSentWatcherAdapter.hasAlreadyEmailedCandidate(
          profile.email,
          profile.name
        )
      : { alreadyEmailed: false };

    if (priorEmail.alreadyEmailed) {
      const csvOnlyOutcome = await this.enqueueCsvWrite(async () => {
        return await this.deps.driveCsvAdapter.appendCandidateRow({
          name: profile.name,
          phone: profile.phone,
          email: profile.email,
          location: profile.location,
          yearsExperience: profile.yearsExperience,
          capturedAt: request.capturedAt
        });
      });

      if (!csvOnlyOutcome.success) {
        logger.warn({ error: csvOnlyOutcome.error }, 'Drive CSV update failed');
      } else {
        await stateRepository.markDedupKeyProcessed(request.dedupKey);
        await stateRepository.recordProcessedResume({
          dedupKey: request.dedupKey,
          candidateName: profile.name || request.candidateName,
          processedAt: new Date().toISOString()
        });
      }

      logger.info(
        {
          candidateName: profile.name,
          email: profile.email,
          matchedQuery: priorEmail.matchedQuery,
          csvUpdated: csvOnlyOutcome.success
        },
        'Skipped Gmail draft and LinkedIn notification because candidate was already emailed previously'
      );

      return {
        success: csvOnlyOutcome.success,
        status: csvOnlyOutcome.success ? 'processed' : 'error',
        message: csvOnlyOutcome.success
          ? 'Already emailed previously; CSV updated and draft/LinkedIn notification skipped'
          : 'Already emailed previously, but Drive CSV update failed',
        profile,
        csvUpdated: csvOnlyOutcome.success,
        draftId: null,
        draftLink: null,
        ...(csvOnlyOutcome.success
          ? {}
          : { error: csvOnlyOutcome.error || 'Google Drive CSV update failed' })
      };
    }

    const critiqueResult = await generateResumeCritiqueWithAi(this.deps.aiConfig, parsedText, {
      profile,
      fileName: request.fileName
    });

    if (critiqueResult.isFallback) {
      logger.warn(
        {
          candidateName: profile.name,
          reason: critiqueResult.error ?? 'Unknown fallback reason'
        },
        'Used structured template fallback for resume critique'
      );
    }

    const pricing = calculatePricing(profile.yearsExperience, {
      isInternational: profile.isInternational,
      location: profile.location
    });

    // Serialize Drive CSV read-modify-write calls so concurrent workers never clobber rows.
    const csvOutcome = await this.enqueueCsvWrite(async () => {
      return await this.deps.driveCsvAdapter.appendCandidateRow({
        name: profile.name,
        phone: profile.phone,
        email: profile.email,
        location: profile.location,
        yearsExperience: profile.yearsExperience,
        capturedAt: request.capturedAt
      });
    });

    if (!csvOutcome.success) {
      logger.warn({ error: csvOutcome.error }, 'Drive CSV update failed');
    }

    const draftOutcome = await this.deps.gmailDraftAdapter.createDraft({
      candidateName: profile.name,
      candidateEmail: profile.email,
      location: profile.location,
      isInternational: profile.isInternational,
      yearsExperience: profile.yearsExperience,
      resumePriceDisplay: pricing.resumePriceDisplay,
      resumePriceNote: pricing.resumePriceNote,
      linkedinPriceDisplay: pricing.linkedinPriceDisplay,
      linkedinPriceNote: pricing.linkedinPriceNote,
      critique: critiqueResult.critique
    });

    if (!draftOutcome.success) {
      logger.warn({ error: draftOutcome.error }, 'Gmail draft creation failed');
    }

    const bothSucceeded = csvOutcome.success && draftOutcome.success;
    const completedAt = new Date().toISOString();
    if (bothSucceeded) {
      await stateRepository.markDedupKeyProcessed(request.dedupKey);
      await stateRepository.recordProcessedResume({
        dedupKey: request.dedupKey,
        candidateName: profile.name || request.candidateName,
        processedAt: completedAt
      });
    }

    if (!request.skipNotify && draftOutcome.success && draftOutcome.draftId) {
      await stateRepository.upsertJob({
        id: crypto.randomUUID(),
        candidateName: request.candidateName,
        firstName: extractFirstName(profile.name || request.candidateName),
        threadId: request.threadId,
        ...(request.profileUrl ? { profileUrl: request.profileUrl } : {}),
        draftId: draftOutcome.draftId,
        ...(draftOutcome.draftMessageId ? { draftMessageId: draftOutcome.draftMessageId } : {}),
        ...(draftOutcome.draftThreadId ? { draftThreadId: draftOutcome.draftThreadId } : {}),
        ...(draftOutcome.draftSubject ? { draftSubject: draftOutcome.draftSubject } : {}),
        candidateEmail: profile.email,
        status: 'draft_pending',
        createdAt: completedAt,
        personalizedMessage
      });
    }

    logger.info(
      {
        candidateName: profile.name,
        email: profile.email,
        phone: profile.phone,
        location: profile.location,
        isInternational: profile.isInternational,
        yearsExperience: profile.yearsExperience,
        coreAim: profile.coreAim,
        csvUpdated: csvOutcome.success,
        draftId: draftOutcome.draftId,
        aiProvider: critiqueResult.providerUsed
      },
      'Resume pipeline completed'
    );

    const statusMessage = bothSucceeded
      ? 'Resume analyzed, CSV updated, and Gmail draft created'
      : `Resume analyzed, but Google steps incomplete (csvUpdated=${csvOutcome.success}, draftCreated=${draftOutcome.success})`;

    return {
      success: bothSucceeded,
      status: bothSucceeded ? 'processed' : 'error',
      message: statusMessage,
      profile,
      csvUpdated: csvOutcome.success,
      draftId: draftOutcome.draftId ?? null,
      draftLink: draftOutcome.draftLink ?? null,
      ...(bothSucceeded
        ? {}
        : { error: csvOutcome.error || draftOutcome.error || 'Google Drive/Gmail step failed' })
    };
  }

  async getResumeStats(now = new Date()): Promise<ResumeStatsResponse> {
    const [trackedResumes, jobs] = await Promise.all([
      this.deps.stateRepository.listProcessedResumes(),
      this.deps.stateRepository.listJobs()
    ]);

    // Include historical jobs created before `processedResumes` tracking existed without double-counting.
    const earliestTrackedMs = trackedResumes.reduce((min, item) => {
      const ts = Date.parse(item.processedAt);
      return Number.isNaN(ts) ? min : Math.min(min, ts);
    }, Infinity);

    const legacyJobs = jobs.filter((job) => {
      const ts = Date.parse(job.createdAt);
      return !Number.isNaN(ts) && ts < earliestTrackedMs;
    });

    const todayTrackedCount = trackedResumes.filter((item) =>
      isTimestampOnLocalDate(item.processedAt, now)
    ).length;
    const todayLegacyCount = legacyJobs.filter((job) =>
      isTimestampOnLocalDate(job.createdAt, now)
    ).length;

    return {
      processedTodayCount: todayTrackedCount + todayLegacyCount,
      totalProcessedCount: legacyJobs.length + trackedResumes.length
    };
  }

  private async enqueueCsvWrite<T>(task: () => Promise<T>): Promise<T> {
    const next = this.csvWriteQueue.then(task, task);
    this.csvWriteQueue = next.catch(() => undefined);
    return await next;
  }
}
