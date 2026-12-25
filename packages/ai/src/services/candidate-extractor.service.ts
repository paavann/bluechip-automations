import {
  buildLinkedInFollowupMessage,
  extractFirstName,
  type ExtractedCandidateProfile
} from '@bluechip-automations/shared';
import { Output, generateText } from 'ai';
import { z } from 'zod';
import { CANDIDATE_EXTRACTION_SYSTEM_PROMPT } from '../prompts/resume-prompts.js';
import { createLanguageModel, hasUsableAiCredentials } from '../providers/model-factory.js';
import type { AiProviderConfig } from '../types.js';
import { sanitizeAiIntro } from './linkedin-message.service.js';

export interface ExtractionFallbacks {
  candidateName: string;
  phone: string | null;
  email: string | null;
  location: string | null;
  isInternational: boolean;
  yearsExperience: number;
}

export interface CandidateExtractionWithIntro {
  profile: ExtractedCandidateProfile;
  personalizedMessage: string;
}

const candidateSchema = z.object({
  name: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  location: z.string().nullable(),
  isInternational: z.boolean(),
  yearsExperience: z.number().min(0).max(50),
  coreAim: z.string().nullable(),
  linkedinIntro: z.string().nullable()
});

const EXTRACTION_TIMEOUT_MS = 30_000;

export async function extractCandidateWithIntroAi(
  config: AiProviderConfig | null,
  resumeText: string,
  fallbacks: ExtractionFallbacks
): Promise<CandidateExtractionWithIntro> {
  if (!hasUsableAiCredentials(config)) {
    const profile = buildFallbackProfile(fallbacks);
    return {
      profile,
      personalizedMessage: buildLinkedInMessage(profile, null)
    };
  }

  const truncatedText = resumeText.slice(0, 12_000);
  const model = createLanguageModel(config);

  try {
    const result = await generateText({
      model,
      output: Output.object({ schema: candidateSchema }),
      system: CANDIDATE_EXTRACTION_SYSTEM_PROMPT,
      prompt: `Extract candidate profile fields and a one-sentence LinkedIn intro from this resume:\n\n${truncatedText}`,
      temperature: 0.2,
      abortSignal: AbortSignal.timeout(EXTRACTION_TIMEOUT_MS)
    });

    const parsed = result.output;
    const resolvedLocation = cleanString(parsed.location) ?? fallbacks.location;
    const resolvedPhone = cleanString(parsed.phone) ?? fallbacks.phone;
    const resolvedYears =
      Number.isFinite(parsed.yearsExperience) && parsed.yearsExperience >= 0
        ? Math.round(parsed.yearsExperience)
        : fallbacks.yearsExperience;

    const resolvedIsInternational =
      cleanString(parsed.location) !== null
        ? Boolean(parsed.isInternational)
        : fallbacks.isInternational || Boolean(parsed.isInternational);

    const profile: ExtractedCandidateProfile = {
      name: cleanString(parsed.name) ?? fallbacks.candidateName,
      phone: resolvedPhone,
      email: cleanString(parsed.email) ?? fallbacks.email,
      location: resolvedLocation,
      isInternational: resolvedIsInternational,
      yearsExperience: resolvedYears,
      coreAim: cleanString(parsed.coreAim)
    };

    const sanitizedIntro = parsed.linkedinIntro ? sanitizeAiIntro(parsed.linkedinIntro) : '';
    return {
      profile,
      personalizedMessage: buildLinkedInMessage(profile, sanitizedIntro || null)
    };
  } catch {
    const profile = buildFallbackProfile(fallbacks);
    return {
      profile,
      personalizedMessage: buildLinkedInMessage(profile, null)
    };
  }
}

export async function extractCandidateProfileWithAi(
  config: AiProviderConfig | null,
  resumeText: string,
  fallbacks: ExtractionFallbacks
): Promise<ExtractedCandidateProfile> {
  const { profile } = await extractCandidateWithIntroAi(config, resumeText, fallbacks);
  return profile;
}

function buildLinkedInMessage(
  profile: ExtractedCandidateProfile,
  personalizedIntro: string | null
): string {
  return buildLinkedInFollowupMessage({
    firstName: extractFirstName(profile.name),
    candidateName: profile.name,
    yearsExperience: profile.yearsExperience,
    coreAim: profile.coreAim,
    personalizedIntro
  });
}

function buildFallbackProfile(fallbacks: ExtractionFallbacks): ExtractedCandidateProfile {
  return {
    name: fallbacks.candidateName,
    phone: fallbacks.phone,
    email: fallbacks.email,
    location: fallbacks.location,
    isInternational: fallbacks.isInternational,
    yearsExperience: fallbacks.yearsExperience,
    coreAim: null
  };
}

function cleanString(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed.length > 0 ? trimmed : null;
}
