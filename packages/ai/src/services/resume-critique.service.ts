import type { ExtractedCandidateProfile } from '@bluechip-automations/shared';
import { generateText } from 'ai';
import { RESUME_CRITIQUE_SYSTEM_PROMPT } from '../prompts/resume-prompts.js';
import { createLanguageModel, hasUsableAiCredentials } from '../providers/model-factory.js';
import type { AiCritiqueResult, AiProviderConfig } from '../types.js';
import { buildStructuredFallbackCritique } from './resume-critique-fallback.js';

export interface ResumeCritiqueContext {
  profile: ExtractedCandidateProfile;
  fileName?: string;
}

const RETRY_BACKOFF_MS = 1200;
const CRITIQUE_TIMEOUT_MS = 90_000;
const CRITIQUE_MAX_OUTPUT_TOKENS = 2600;

export async function generateResumeCritiqueWithAi(
  config: AiProviderConfig | null,
  resumeText: string,
  context: ResumeCritiqueContext
): Promise<AiCritiqueResult> {
  const { profile, fileName } = context;

  if (!hasUsableAiCredentials(config)) {
    return {
      critique: buildStructuredFallbackCritique(resumeText, profile),
      modelUsed: 'template-fallback',
      providerUsed: 'local',
      isFallback: true,
      error: 'AI credentials not configured'
    };
  }

  const metaLines = [
    `Candidate Name: ${profile.name}`,
    `Experience: ${profile.yearsExperience} year(s)`,
    `Location: ${profile.location ?? 'Not specified'}`,
    `International Profile: ${profile.isInternational ? 'Yes (tailor to international/regional standards)' : 'No'}`,
    `Core Aim: ${profile.coreAim ?? 'Inferred from resume'}`,
    ...(fileName ? [`Resume File: ${fileName}`] : [])
  ].join('\n');

  const prompt = `Review this resume and write the complete structured assessment.\n\nCANDIDATE CONTEXT:\n${metaLines}\n\nRESUME:\n${resumeText.slice(0, 15_000)}`;
  const model = createLanguageModel(config);

  let lastError = 'Unknown AI critique error';
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const result = await generateText({
        model,
        system: RESUME_CRITIQUE_SYSTEM_PROMPT,
        prompt,
        temperature: 0.45,
        maxOutputTokens: CRITIQUE_MAX_OUTPUT_TOKENS,
        abortSignal: AbortSignal.timeout(CRITIQUE_TIMEOUT_MS)
      });

      const cleaned = sanitizeCritiqueOutput(result.text);
      if (cleaned.length < 150) {
        throw new Error(`AI returned unexpectedly short critique (${cleaned.length} chars)`);
      }

      return {
        critique: cleaned,
        modelUsed: config.model,
        providerUsed: config.provider,
        isFallback: false
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      if (attempt === 1) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_BACKOFF_MS));
      }
    }
  }

  return {
    critique: buildStructuredFallbackCritique(resumeText, profile),
    modelUsed: 'template-fallback',
    providerUsed: 'local',
    isFallback: true,
    error: lastError
  };
}

export function generateTemplateCritique(
  resumeText: string,
  profile: ExtractedCandidateProfile
): string {
  return buildStructuredFallbackCritique(resumeText, profile);
}

function sanitizeCritiqueOutput(raw: string): string {
  const withoutThinking = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const normalizedHeadings = withoutThinking.replace(
    /^\*{1,2}(Target Positioning:)\*{1,2}/gim,
    '$1'
  );
  const targetIdx = normalizedHeadings.search(/^Target Positioning:/im);
  const sliced = targetIdx > 0 ? normalizedHeadings.slice(targetIdx).trim() : normalizedHeadings;
  // Strip accidental salutations right after Target Positioning if a model ignores negative instructions.
  return sliced.replace(/\n+\*{0,2}Dear [^,\n]+,?\*{0,2}\s*\n+/i, '\n').trim();
}
