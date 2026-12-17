import mammoth from 'mammoth';

export async function parseDocxBuffer(
  buffer: Buffer
): Promise<{ success: boolean; text: string; method: 'mammoth' | 'error'; error?: string }> {
  try {
    const result = await mammoth.extractRawText({ buffer });
    const text = (result.value ?? '').trim();

    if (text.length === 0) {
      return {
        success: false,
        text: '',
        method: 'error',
        error: 'No text extracted from DOCX'
      };
    }

    return { success: true, text, method: 'mammoth' };
  } catch (err) {
    return {
      success: false,
      text: '',
      method: 'error',
      error: err instanceof Error ? err.message : 'DOCX parsing failed'
    };
  }
}
