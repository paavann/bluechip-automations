export type ParserMethod = 'pdf-parse' | 'pdf2json' | 'mammoth' | 'unsupported' | 'error';

export interface ParsedResumeResult {
  success: boolean;
  text: string;
  readable: boolean;
  method: ParserMethod;
  error?: string;
}

export interface FallbackContactExtraction {
  email: string | null;
  phone: string | null;
  location: string | null;
  isInternational: boolean;
  yearsExperience: number;
}
