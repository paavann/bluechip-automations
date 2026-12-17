import { isResumeReadable } from './extractors/contact.extractor.js';
import { parseDocxBuffer } from './parsers/docx.parser.js';
import { parsePdfBuffer } from './parsers/pdf.parser.js';
import type { ParsedResumeResult } from './types.js';

export * from './extractors/contact.extractor.js';
export * from './types.js';

export async function parseResumeBuffer(
  buffer: Buffer,
  fileName: string,
  mimeType?: string
): Promise<ParsedResumeResult> {
  const lowerName = fileName.trim().toLowerCase();
  const normalizedMime = (mimeType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';

  const isPdf = lowerName.endsWith('.pdf') || normalizedMime === 'application/pdf';
  const isDocx =
    lowerName.endsWith('.docx') ||
    normalizedMime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  if (isPdf) {
    const parsed = await parsePdfBuffer(buffer);
    return {
      success: parsed.success,
      text: parsed.text,
      readable: parsed.success && isResumeReadable(parsed.text),
      method: parsed.method,
      error: parsed.error
    };
  }

  if (isDocx) {
    const parsed = await parseDocxBuffer(buffer);
    return {
      success: parsed.success,
      text: parsed.text,
      readable: parsed.success && isResumeReadable(parsed.text),
      method: parsed.method,
      error: parsed.error
    };
  }

  return {
    success: false,
    text: '',
    readable: false,
    method: 'unsupported',
    error: `Unsupported resume file format: ${fileName}`
  };
}
