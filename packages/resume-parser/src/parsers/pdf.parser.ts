import { PDFParse } from 'pdf-parse';
import PDFParser, { type Output } from 'pdf2json';

export async function parsePdfBuffer(
  buffer: Buffer
): Promise<{ success: boolean; text: string; method: 'pdf-parse' | 'pdf2json' | 'error'; error?: string }> {
  try {
    const text = await extractWithPdfParse(buffer);
    if (text.trim().length > 0) {
      return { success: true, text, method: 'pdf-parse' };
    }
  } catch {
    // Fall through to pdf2json.
  }

  try {
    const text = await extractWithPdf2Json(buffer);
    if (text.trim().length > 0) {
      return { success: true, text, method: 'pdf2json' };
    }
    return { success: false, text: '', method: 'error', error: 'No extractable text found in PDF' };
  } catch (err) {
    return {
      success: false,
      text: '',
      method: 'error',
      error: err instanceof Error ? err.message : 'PDF parsing failed'
    };
  }
}

async function extractWithPdfParse(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return result.text ?? '';
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

async function extractWithPdf2Json(buffer: Buffer): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const pdfParser = new PDFParser(null, true);

    pdfParser.on('pdfParser_dataError', (errData) => {
      const err = 'parserError' in errData ? errData.parserError : errData;
      reject(err instanceof Error ? err : new Error(String(err)));
    });

    pdfParser.on('pdfParser_dataReady', (pdfData: Output) => {
      try {
        const lines: string[] = [];
        for (const page of pdfData.Pages ?? []) {
          const pageTokens: string[] = [];
          for (const textItem of page.Texts ?? []) {
            const rawToken = textItem.R?.[0]?.T ?? '';
            pageTokens.push(safeDecodeUriComponent(rawToken));
          }
          lines.push(pageTokens.join(' '));
        }
        resolve(lines.join('\n').trim());
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to decode pdf2json output'));
      }
    });

    pdfParser.parseBuffer(buffer);
  });
}

function safeDecodeUriComponent(value: string): string {
  if (!value) return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
