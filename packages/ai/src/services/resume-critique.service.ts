import type { ExtractedCandidateProfile } from '@bluechip-automations/shared';
import { generateText } from 'ai';
import { RESUME_CRITIQUE_SYSTEM_PROMPT } from '../prompts/resume-prompts.js';
import { createLanguageModel, hasUsableAiCredentials } from '../providers/model-factory.js';
import type { AiCritiqueResult, AiProviderConfig } from '../types.js';

export interface ResumeCritiqueContext {
  profile: ExtractedCandidateProfile;
  fileName?: string;
}

export async function generateResumeCritiqueWithAi(
  config: AiProviderConfig | null,
  resumeText: string,
  context: ResumeCritiqueContext
): Promise<AiCritiqueResult> {
  const { profile, fileName } = context;

  if (!hasUsableAiCredentials(config)) {
    return {
      critique: generateTemplateCritique(resumeText, profile),
      modelUsed: 'template-fallback',
      providerUsed: 'local',
      isFallback: true
    };
  }

  try {
    const model = createLanguageModel(config);
    const metaLines = [
      `Candidate Name: ${profile.name}`,
      `Experience: ${profile.yearsExperience} year(s)`,
      `Location: ${profile.location ?? 'Not specified'}`,
      `International Profile: ${profile.isInternational ? 'Yes (tailor to international/regional standards)' : 'No'}`,
      `Core Aim: ${profile.coreAim ?? 'Inferred from resume'}`,
      ...(fileName ? [`Resume File: ${fileName}`] : [])
    ].join('\n');

    const result = await generateText({
      model,
      system: RESUME_CRITIQUE_SYSTEM_PROMPT,
      prompt: `Review this resume and write the structured numbered critique.\n\nCANDIDATE CONTEXT:\n${metaLines}\n\nRESUME:\n${resumeText.slice(0, 15_000)}`,
      temperature: 0.55,
      maxOutputTokens: 3200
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
      critique: generateTemplateCritique(resumeText, profile),
      modelUsed: 'template-fallback',
      providerUsed: 'local',
      isFallback: true
    };
  }
}

export function generateTemplateCritique(
  resumeText: string,
  profile: ExtractedCandidateProfile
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
  const hasPersonalClutter = /(?:father'?s name|marital status|date of birth|declaration|hobbies)/i.test(
    lower
  );

  const sections: string[] = [];

  sections.push(
    [
      `${sections.length + 1}. Establish one clear professional identity`,
      profile.coreAim
        ? `The resume should lead with a sharper headline and summary aligned directly to ${profile.coreAim}, rather than letting recruiters piece together the target direction.`
        : 'The opening profile should establish one clear target role, core specialization, and key competencies within the first few seconds of scanning.'
    ].join('\n')
  );

  if (!hasMetrics) {
    sections.push(
      [
        `${sections.length + 1}. Quantify measurable outcomes and impact`,
        'The current descriptions list responsibilities without verified business results.',
        'Add verified figures for:',
        '- Process improvements, cost savings, or revenue impact',
        '- Volume, scale, SLA adherence, or turnaround-time gains',
        '- Team, project, or stakeholder scope'
      ].join('\n')
    );
  }

  if (hasVaguePhrases) {
    sections.push(
      [
        `${sections.length + 1}. Replace passive responsibility wording with ownership`,
        'Phrases such as "assisted", "supported", or "involved in" dilute accountability. Lead bullets with strong action verbs showing what you owned and delivered.'
      ].join('\n')
    );
  }

  if (!hasLeadership && profile.yearsExperience >= 3) {
    sections.push(
      [
        `${sections.length + 1}. Highlight leadership scope and cross-functional coordination`,
        `With ${profile.yearsExperience}+ years of experience, clarify team supervision, mentoring, client/stakeholder management, and decision ownership.`
      ].join('\n')
    );
  }

  if (profile.isInternational) {
    sections.push(
      [
        `${sections.length + 1}. Align formatting and keywords to international ATS standards`,
        `Since the profile targets opportunities in ${profile.location ?? 'an international market'}, ensure concise achievement storytelling, globally understood metrics, and region-appropriate resume conventions.`
      ].join('\n')
    );
  }

  if (hasPersonalClutter) {
    sections.push(
      [
        `${sections.length + 1}. Remove unnecessary personal information and declaration`,
        'Modern ATS resumes should retain only name, phone, professional email, city, and LinkedIn profile URL — remove date of birth, father’s name, marital status, hobbies, and declarations.'
      ].join('\n')
    );
  }

  return sections.join('\n\n');
}
