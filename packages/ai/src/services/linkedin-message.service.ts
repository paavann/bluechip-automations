import {
  buildLinkedInFollowupMessage,
  extractFirstName,
  type ExtractedCandidateProfile
} from '@bluechip-automations/shared';
import { generateText } from 'ai';
import { LINKEDIN_INTRO_SYSTEM_PROMPT } from '../prompts/resume-prompts.js';
import { createLanguageModel, hasUsableAiCredentials } from '../providers/model-factory.js';
import type { AiProviderConfig } from '../types.js';

export async function generatePersonalizedLinkedInMessageWithAi(
  config: AiProviderConfig | null,
  resumeText: string,
  profile: ExtractedCandidateProfile
): Promise<string> {
  const firstName = extractFirstName(profile.name);

  if (!hasUsableAiCredentials(config)) {
    return buildLinkedInFollowupMessage({
      firstName,
      candidateName: profile.name,
      yearsExperience: profile.yearsExperience,
      coreAim: profile.coreAim
    });
  }

  try {
    const model = createLanguageModel(config);
    const candidateSummary = [
      `First Name: ${firstName}`,
      `Years of Experience: ${profile.yearsExperience}`,
      `Core Aim: ${profile.coreAim ?? 'Inferred from resume'}`,
      `Location: ${profile.location ?? 'Not specified'}`,
      `International: ${profile.isInternational ? 'Yes' : 'No'}`
    ].join('\n');

    const result = await generateText({
      model,
      system: LINKEDIN_INTRO_SYSTEM_PROMPT,
      prompt: `Write ONLY the 2 short personalized opening paragraphs for this candidate.\n\nCANDIDATE PROFILE:\n${candidateSummary}\n\nRESUME EXCERPT:\n${resumeText.slice(0, 6000)}`,
      temperature: 0.6,
      maxOutputTokens: 280
    });

    const sanitizedIntro = sanitizeAiIntro(result.text);
    return buildLinkedInFollowupMessage({
      firstName,
      candidateName: profile.name,
      yearsExperience: profile.yearsExperience,
      coreAim: profile.coreAim,
      personalizedIntro: sanitizedIntro || null
    });
  } catch {
    return buildLinkedInFollowupMessage({
      firstName,
      candidateName: profile.name,
      yearsExperience: profile.yearsExperience,
      coreAim: profile.coreAim
    });
  }
}

function sanitizeAiIntro(raw: string): string {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .trim()
    .split('\n')
    .map((line) => line.trim());

  // Strip accidental greeting or sign-off if a model ignores negative instructions.
  const filtered = lines.filter(
    (line, idx) =>
      !(idx === 0 && /^hi\b/i.test(line)) &&
      !/^(best\s+)?regards,?$/i.test(line) &&
      !/^deepa rajan$/i.test(line) &&
      !/bluechipcircle\.net|chat\.whatsapp\.com/i.test(line)
  );

  const joined = filtered.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const paragraphs = joined
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 2);

  return paragraphs.join('\n\n');
}
