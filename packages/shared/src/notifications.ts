export function extractFirstName(fullName: string | null | undefined): string {
  const trimmed = (fullName ?? '').trim();
  if (!trimmed) return 'there';
  const first = trimmed.split(/\s+/)[0];
  return first && first.length > 0 ? first : 'there';
}

export function buildLinkedInFollowupMessage(
  firstName: string | null | undefined,
  candidateName?: string | null
): string {
  const name = (firstName ?? '').trim() || extractFirstName(candidateName);
  return `Hi ${name}, I have shared a detailed mail, pls review and revert back to me to proceed further.`;
}
