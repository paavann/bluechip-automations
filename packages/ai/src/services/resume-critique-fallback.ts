import { extractFirstName, type ExtractedCandidateProfile } from '@bluechip-automations/shared';

interface CvSignals {
  hasMetrics: boolean;
  hasLeadership: boolean;
  hasVaguePhrases: boolean;
  hasPersonalClutter: boolean;
}

export function detectResumeSignals(resumeText: string): CvSignals {
  const lower = resumeText.toLowerCase();
  return {
    hasMetrics: /\$[\d,]+|₹[\d,]+|\d+\s*(%|percent|percentage)/i.test(lower),
    hasLeadership:
      /(?:managed|led|headed|directed|supervised|mentored|coordinated).{0,50}(?:team|people|staff|members|resources)/i.test(
        lower
      ),
    hasVaguePhrases: /(?:assisted|supported|helped|participated|involved|gained|learned)/i.test(lower),
    hasPersonalClutter: /(?:father'?s name|marital status|date of birth|declaration|hobbies)/i.test(lower)
  };
}

export function buildStructuredFallbackCritique(
  resumeText: string,
  profile: ExtractedCandidateProfile
): string {
  const firstName = extractFirstName(profile.name);
  const signals = detectResumeSignals(resumeText);
  const aim = profile.coreAim?.trim() || 'your target specialist & growth roles';
  const expText =
    profile.yearsExperience > 0 ? `${profile.yearsExperience}+ years of experience` : 'your academic and project foundation';

  const marketRow = profile.isInternational
    ? `| ${profile.location ?? 'International'} market positioning | Needs tailoring to regional expectations |\n`
    : '';

  const issue2Impact = signals.hasMetrics
    ? 'Some figures appear in your CV, but key outcomes still need stronger business context (baseline, scale, architecture/role ownership, and measurable effect).'
    : 'Your current descriptions focus on duties rather than verified results — quantified metrics (scale, SLA gains, cost/time saved) are missing.';

  const issue3Ownership = signals.hasVaguePhrases
    ? 'Passive phrasing such as "assisted", "supported", or "involved in" dilutes your direct accountability.'
    : signals.hasLeadership
      ? 'Leadership signals exist, yet strategic decision-making, cross-functional scope, and end-to-end ownership need stronger prominence.'
      : 'Your work and project entries need stronger ownership framing — showing what decisions you drove and how deliverables impacted stakeholders.';

  return [
    `Target Positioning: ${aim}`,
    `You have built a solid base across ${expText}, with real skills and hands-on execution visible in your resume.`,
    '',
    'However, your resume currently reads more like an activity record than a sharp, recruiter-ready case showing the exact level and business value you deliver.',
    '',
    'Your challenge is not a lack of capability. It is how effectively your strengths are positioned, evidenced and communicated.',
    '',
    'Here is my assessment of your resume and the changes I recommend.',
    '',
    '1. Overall Resume Assessment',
    '| Evaluation area | Assessment |',
    '| --- | --- |',
    `| Professional experience | ${profile.yearsExperience > 0 ? `Solid foundation — ${profile.yearsExperience}+ yrs` : 'Developing — project & skill base'} |`,
    `| Quantified achievements | ${signals.hasMetrics ? 'Present; needs stronger business context' : 'Missing clear measurable outcomes'} |`,
    `| Leadership & ownership | ${signals.hasLeadership ? 'Visible; scope needs sharper emphasis' : 'Needs clearer ownership framing'} |`,
    '| Technical / domain credibility | Good breadth; requires applied outcome evidence |',
    '| Career progression | Needs sharper narrative & role focus |',
    '| ATS keyword alignment | Needs tighter alignment to target job descriptions |',
    `${marketRow}| Overall impact | Strong potential for shortlist improvement |`,
    '',
    'This is a qualitative review of the CV, not a live ATS score or a prediction of interview success.',
    '',
    '2. The Five Biggest Issues Holding Your Resume Back',
    'Issue 1: Your opening does not clearly anchor one target identity',
    `Your headline and summary should immediately signal alignment to ${aim} rather than leaving recruiters to piece together your direction.`,
    '',
    'Recommended direction:',
    `- Open with a clear target role title and 2-line value proposition tailored directly to ${aim}.`,
    '',
    'Issue 2: Achievements need stronger measurable context',
    issue2Impact,
    'Do not invent metrics where records are unavailable. Use only figures that you can substantiate.',
    '',
    'Issue 3: Experience bullets lean toward duties instead of ownership',
    issue3Ownership,
    '',
    'Issue 4: Technical and domain skills lack problem-solving proof',
    'Listing tools or skills alone does not show hiring managers how you applied them to solve real problems. Link your core stack directly to deliverables inside experience and projects.',
    '',
    `Issue 5: Formatting and ${profile.isInternational ? 'international market' : 'ATS'} storytelling need tightening`,
    signals.hasPersonalClutter
      ? 'Outdated personal fields (such as date of birth, marital status, or declarations) occupy valuable space and should be removed for modern ATS standards.'
      : 'Tightening visual hierarchy, section order, and keyword placement will help both ATS parsers and hiring managers scan your profile in under 10 seconds.',
    '',
    '3. Additional Improvements That Can Increase Resume Impact',
    'A. Strengthen the professional summary',
    '- Pair your core identity, top technical/domain strengths, and strongest verified results upfront.',
    '',
    'B. Improve projects and key deliverables',
    '- Clarify project context, your personal role, technical choices, and tangible results.',
    '',
    'C. Refine certifications and education',
    '- Keep current, role-relevant credentials visible while trimming clutter.',
    '',
    'D. Keep the resume focused and consistent',
    '- Prioritize verified, role-specific impact over dense, repetitive text.',
    '',
    '4. What I Would Prioritize in the Next Revision',
    `- Reposition the headline and summary for ${aim}.`,
    '- Rewrite experience and project bullets around verified outcomes and personal ownership.',
    '- Connect listed technical/domain skills directly to concrete work deliverables.',
    '- Align keywords cleanly to 2–3 target job descriptions and verify ATS readability.',
    '',
    '5. My Final Recommendation',
    `${firstName}, your background provides a genuine foundation for stronger interview shortlists. The opportunity now is to convert your CV from a chronological list of tasks into a clear, compelling case answering why you, what impact you deliver, and why this target role.`,
    '',
    'Your next step: Select 2–3 target job descriptions you plan to apply for next and align your top summary, achievements, and skills directly to their core requirements.',
    '',
    'Your experience is the foundation. Your positioning is what helps employers recognize its value.'
  ].join('\n');
}
