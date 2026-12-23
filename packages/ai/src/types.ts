export type AiProviderName =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'groq'
  | 'openrouter'
  | 'litellm'
  | 'nvidia'
  | 'nvidia_nim'
  | 'openai-compatible';

export interface AiProviderConfig {
  provider: AiProviderName;
  model: string;
  apiKey: string;
  baseUrl?: string;
}

export interface AiCritiqueResult {
  critique: string;
  modelUsed: string;
  providerUsed: string;
  isFallback: boolean;
  error?: string;
}
