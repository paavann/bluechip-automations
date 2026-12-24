import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';
import type { AiProviderConfig } from '../types.js';

const OPENROUTER_DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';
const LITELLM_DEFAULT_BASE_URL = 'http://localhost:4000/v1';
const NVIDIA_DEFAULT_BASE_URL = 'https://integrate.api.nvidia.com/v1';

export function hasUsableAiCredentials(config: AiProviderConfig | null): config is AiProviderConfig {
  if (!config) return false;
  if (config.provider === 'litellm' || config.provider === 'openai-compatible') {
    return Boolean(config.baseUrl || config.apiKey);
  }
  return Boolean(config.apiKey.trim());
}

export function createLanguageModel(config: AiProviderConfig): LanguageModel {
  switch (config.provider) {
    case 'openai': {
      const openai = createOpenAI({
        apiKey: config.apiKey,
        ...(config.baseUrl ? { baseURL: config.baseUrl } : {})
      });
      return openai(config.model);
    }

    case 'anthropic': {
      const anthropic = createAnthropic({
        apiKey: config.apiKey,
        ...(config.baseUrl ? { baseURL: config.baseUrl } : {})
      });
      return anthropic(config.model);
    }

    case 'google': {
      const google = createGoogleGenerativeAI({
        apiKey: config.apiKey,
        ...(config.baseUrl ? { baseURL: config.baseUrl } : {})
      });
      return google(config.model);
    }

    case 'groq': {
      const groq = createGroq({
        apiKey: config.apiKey,
        ...(config.baseUrl ? { baseURL: config.baseUrl } : {})
      });
      return groq(config.model);
    }

    case 'openrouter': {
      const openrouter = createOpenAICompatible({
        name: 'openrouter',
        apiKey: config.apiKey,
        baseURL: config.baseUrl || OPENROUTER_DEFAULT_BASE_URL
      });
      return openrouter(config.model);
    }

    case 'nvidia':
    case 'nvidia_nim': {
      const disableThinking = /nemotron/i.test(config.model);
      const nvidia = createOpenAICompatible({
        name: 'nvidia',
        apiKey: config.apiKey,
        baseURL: config.baseUrl || NVIDIA_DEFAULT_BASE_URL,
        supportsStructuredOutputs: true,
        ...(disableThinking
          ? {
              // Nemotron models burn entire token budgets inside `reasoning_content` unless thinking is disabled.
              transformRequestBody: (body) => ({
                ...body,
                ...(body['chat_template_kwargs'] === undefined
                  ? { chat_template_kwargs: { enable_thinking: false } }
                  : {})
              })
            }
          : {})
      });
      return nvidia(config.model);
    }

    case 'litellm':
    case 'openai-compatible': {
      const compatible = createOpenAICompatible({
        name: config.provider,
        apiKey: config.apiKey || 'not-required',
        baseURL: config.baseUrl || LITELLM_DEFAULT_BASE_URL
      });
      return compatible(config.model);
    }
  }
}
