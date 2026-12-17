import type { ExtractedCandidateProfile } from '@bluechip-automations/shared';
import { Output, generateText } from 'ai';
import { z } from 'zod';
import { CANDIDATE_EXTRACTION_SYSTEM_PROMPT } from '../prompts/resume-prompts.js';
import { createLanguageModel, hasUsableAiCredentials } from '../providers/model-factory.js';
import type { AiProviderConfig } from '../types.js';

export interface ExtractionFallbacks {
  candidateName: string;
  phone: string | null;
  email: string | null;
  yearsExperience: number;
}

const candidateSchema = z.object({
  name: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  yearsExperience: z.number().min(0).max(50)
});

export async function extractCandidateProfileWithAi(
  config: AiProviderConfig | null,
  resumeText: string,
  fallbacks: ExtractionFallbacks
): Promise<ExtractedCandidateProfile> {
  if (!hasUsableAiCredentials(config)) {
    return buildFallbackProfile(fallbacks);
  }

  const truncatedText = resumeText.slice(0, 12_000);
  const model = createLanguageModel(config);

  try {
    const result = await generateText({
      model,
      output: Output.object({ schema: candidateSchema }),
      system: CANDIDATE_EXTRACTION_SYSTEM_PROMPT,
      prompt: `Extract candidate profile fields from this resume:\n\n${truncatedText}`,
      temperature: 0.1
    });

    const parsed = result.output;
    return {
      name: cleanString(parsed.name) ?? fallbacks.candidateName,
      phone: cleanString(parsed.phone) ?? fallbacks.phone,
      email: cleanString(parsed.email) ?? fallbacks.email,
      yearsExperience:
        Number.isFinite(parsed.yearsExperience) && parsed.yearsExperience >= 0
          ? Math.round(parsed.yearsExperience)
          : fallbacks.yearsExperience
    };
  } catch {
    return buildFallbackProfile(fallbacks);
  }
}

function buildFallbackProfile(fallbacks: ExtractionFallbacks): ExtractedCandidateProfile {
  return {
    name: fallbacks.candidateName,
    phone: fallbacks.phone,
    email: fallbacks.email,
    yearsExperience: fallbacks.yearsExperience
  };
}

function cleanString(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed.length > 0 ? trimmed : null;
}
