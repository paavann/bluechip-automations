import { generateText } from 'ai';
import { RESUME_CRITIQUE_SYSTEM_PROMPT } from '../prompts/resume-prompts.js';
import { createLanguageModel, hasUsableAiCredentials } from '../providers/model-factory.js';
import type { AiCritiqueResult, AiProviderConfig } from '../types.js';

export async function generateResumeCritiqueWithAi(
  config: AiProviderConfig | null,
  resumeText: string,
  candidateName: string,
  yearsExperience: number
): Promise<AiCritiqueResult> {
  if (!hasUsableAiCredentials(config)) {
    return {
      critique: generateTemplateCritique(resumeText, yearsExperience),
      modelUsed: 'template-fallback',
      providerUsed: 'local',
      isFallback: true
    };
  }

  try {
    const model = createLanguageModel(config);
    const result = await generateText({
      model,
      system: RESUME_CRITIQUE_SYSTEM_PROMPT,
      prompt: `Analyze this resume for ${candidateName} and write the critique:\n\nRESUME:\n${resumeText.slice(0, 15_000)}`,
      temperature: 0.7,
      maxOutputTokens: 3000
    });

    const text = result.text.trim();
    if (!text) {
      throw new Error('Empty AI critique returned');
    }

    return {
      critique: text,
      modelUsed: config.model,
      providerUsed: config.provider,
      isFallback: false
    };
  } catch {
    return {
      critique: generateTemplateCritique(resumeText, yearsExperience),
      modelUsed: 'template-fallback',
      providerUsed: 'local',
      isFallback: true
    };
  }
}

export function generateTemplateCritique(
  resumeText: string,
  yearsExperience: number
): string {
  const lower = resumeText.toLowerCase();
  const hasMetrics = /\$[\d,]+|₹[\d,]+|\d+\s*(%|percent|percentage)/i.test(lower);
  const hasLeadership =
    /(?:managed|led|headed|directed|supervised|mentored|coordinated).{0,50}(?:team|people|staff|members|resources)/i.test(
      lower
    );
  const hasVaguePhrases = /(?:assisted|supported|helped|participated|involved|gained|learned)/i.test(
    lower
  );

  const points: string[] = [];
  if (hasVaguePhrases) {
    points.push(
      `${points.length + 1}. Generic Responsibility Language\nPhrases like "assisted", "supported", or "involved in" obscure ownership and make achievements sound passive.`
    );
  }
  if (!hasMetrics) {
    points.push(
      `${points.length + 1}. Missing Quantified Impact\nThe resume lacks measurable business outcomes (percentages, revenue, cost savings, or scale), weakening recruiter signal.`
    );
  }
  if (!hasLeadership && yearsExperience >= 3) {
    points.push(
      `${points.length + 1}. Understated Leadership Signal\nSeniority and initiative are not clearly articulated through scope, mentoring, or cross-functional ownership.`
    );
  }
  if (points.length === 0) {
    points.push(
      '1. Positioning & ATS Alignment\nThe opening positioning and keyword density can be sharpened to pass automated screening and highlight top career outcomes faster.'
    );
  }

  return [
    'RESUME CRITIQUE',
    '------------------------------------------------------------',
    '',
    'This CV demonstrates relevant background, but positioning and measurable impact need sharper focus to convert recruiter views into interviews.',
    '',
    ...points.flatMap((p) => [p, '']),
    '------------------------------------------------------------'
  ].join('\n');
}
