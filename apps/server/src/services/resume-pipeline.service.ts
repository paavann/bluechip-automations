import crypto from 'node:crypto';
import {
  extractCandidateProfileWithAi,
  generatePersonalizedLinkedInMessageWithAi,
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
}

export class ResumePipelineService {
  private readonly deps: ResumePipelineDeps;
  private csvWriteQueue: Promise<unknown> = Promise.resolve();

  constructor(deps: ResumePipelineDeps) {
    this.deps = deps;
  }

  async processResume(request: ResumeProcessRequest): Promise<ResumeProcessResponse> {
    const { stateRepository, logger } = this.deps;

    if (await stateRepository.hasProcessedDedupKey(request.dedupKey)) {
      logger.info({ dedupKey: request.dedupKey }, 'Duplicate resume skipped');
      return {
        success: true,
        status: 'duplicate',
        message: 'Resume already processed'
      };
    }

    // Decode into an in-memory Buffer only; never persist raw PDFs to disk or Drive.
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

    const fallbackContact = extractContactFallback(parsed.text);
    const profile = await extractCandidateProfileWithAi(this.deps.aiConfig, parsed.text, {
      candidateName: request.candidateName,
      phone: fallbackContact.phone,
      email: fallbackContact.email,
      location: fallbackContact.location,
      isInternational: fallbackContact.isInternational,
      yearsExperience: fallbackContact.yearsExperience
    });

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

    // Run AI critique and LinkedIn message sequentially so rate-limited providers avoid 429 bursts.
    const critiqueResult = await generateResumeCritiqueWithAi(this.deps.aiConfig, parsed.text, {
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

    const personalizedMessage = await generatePersonalizedLinkedInMessageWithAi(
      this.deps.aiConfig,
      parsed.text,
      profile
    );

    const pricing = calculatePricing(profile.yearsExperience, {
      isInternational: profile.isInternational,
      location: profile.location
    });

    // Serialize Drive CSV read-modify-write calls so concurrent uploads never clobber rows.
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
