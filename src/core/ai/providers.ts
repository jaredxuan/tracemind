import type { AiProtocol, AiProviderDescriptor, AiProviderId } from './types.ts';

export const BUILTIN_PROVIDERS: readonly AiProviderDescriptor[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    shortName: 'Gemini',
    protocol: 'gemini-native',
    defaultEndpoint: 'https://generativelanguage.googleapis.com/v1beta/models',
    defaultModel: 'gemini-2.5-flash',
    defaultSupportsVision: true,
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    keyPrefixHint: '以 "AIza" 开头',
    requiresApiKey: true,
    description: 'Google 原生多模态识图模型，支持 JSON Schema 强约束与识图标注。',
  },
  {
    id: 'siliconflow',
    name: '硅基流动 SiliconFlow',
    shortName: '硅基流动',
    protocol: 'openai-compatible',
    defaultEndpoint: 'https://api.siliconflow.cn/v1/chat/completions',
    defaultModel: 'Qwen/Qwen2.5-VL-72B-Instruct',
    defaultSupportsVision: true,
    suggestedModels: [
      'Qwen/Qwen2.5-VL-72B-Instruct',
      'Qwen/Qwen2-VL-72B-Instruct',
      'Pro/Qwen/Qwen2.5-VL-7B-Instruct',
      'deepseek-ai/DeepSeek-V3',
    ],
    keyPrefixHint: '以 "sk-" 开头',
    requiresApiKey: true,
    description: '国内高速聚合平台，支持 Qwen2.5-VL 视觉模型及 DeepSeek 等开源模型。',
  },
  {
    id: 'zhipu',
    name: '智谱清言 Zhipu GLM',
    shortName: '智谱GLM',
    protocol: 'openai-compatible',
    defaultEndpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    defaultModel: 'glm-4v-flash',
    defaultSupportsVision: true,
    suggestedModels: ['glm-4v-flash', 'glm-4v-plus', 'glm-4-plus'],
    keyPrefixHint: '智谱 API Key（通常含 "." 分隔）',
    requiresApiKey: true,
    description: '智谱开放平台，glm-4v-flash / glm-4v-plus 原生支持图像理解。',
  },
  {
    id: 'qwen',
    name: '通义千问 Qwen (百炼)',
    shortName: '通义千问',
    protocol: 'openai-compatible',
    defaultEndpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    defaultModel: 'qwen-vl-max',
    defaultSupportsVision: true,
    suggestedModels: ['qwen-vl-max', 'qwen-vl-plus', 'qwen2.5-vl-72b-instruct', 'qwen-max'],
    keyPrefixHint: '以 "sk-" 开头',
    requiresApiKey: true,
    description: '阿里云百炼 OpenAI 兼容接口，Qwen-VL 系列视觉理解能力强。',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    shortName: 'DeepSeek',
    protocol: 'openai-compatible',
    defaultEndpoint: 'https://api.deepseek.com/chat/completions',
    defaultModel: 'deepseek-chat',
    defaultSupportsVision: false,
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    keyPrefixHint: '以 "sk-" 开头',
    requiresApiKey: true,
    description: '纯文本推理模型（不支持看图，发送笔画坐标与几何特征摘要）。',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    shortName: 'OpenAI',
    protocol: 'openai-compatible',
    defaultEndpoint: 'https://api.openai.com/v1/chat/completions',
    defaultModel: 'gpt-4o',
    defaultSupportsVision: true,
    suggestedModels: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1'],
    keyPrefixHint: '以 "sk-" 开头',
    requiresApiKey: true,
    description: 'OpenAI 官方接口，GPT-4o / GPT-4.1 支持多模态识图推理。',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    shortName: 'OpenRouter',
    protocol: 'openai-compatible',
    defaultEndpoint: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModel: 'google/gemini-2.5-flash',
    defaultSupportsVision: true,
    suggestedModels: [
      'google/gemini-2.5-flash',
      'openai/gpt-4o',
      'anthropic/claude-3.7-sonnet',
    ],
    keyPrefixHint: '以 "sk-or-" 或 "sk-" 开头',
    requiresApiKey: true,
    description: '多模型统一聚合网关，支持切换 Gemini / GPT-4o / Claude 视觉模型。',
  },
  {
    id: 'moonshot',
    name: 'Moonshot (Kimi)',
    shortName: 'Kimi',
    protocol: 'openai-compatible',
    defaultEndpoint: 'https://api.moonshot.cn/v1/chat/completions',
    defaultModel: 'moonshot-v1-8k-vision-preview',
    defaultSupportsVision: true,
    suggestedModels: [
      'moonshot-v1-8k-vision-preview',
      'moonshot-v1-32k-vision-preview',
      'moonshot-v1-8k',
    ],
    keyPrefixHint: '以 "sk-" 开头',
    requiresApiKey: true,
    description: '月之暗面 Kimi 接口，vision-preview 模型支持看图分析。',
  },
  {
    id: 'ollama',
    name: 'Ollama (本地模型)',
    shortName: 'Ollama',
    protocol: 'openai-compatible',
    defaultEndpoint: 'http://localhost:11434/v1/chat/completions',
    defaultModel: 'qwen2.5vl:7b',
    defaultSupportsVision: true,
    suggestedModels: ['qwen2.5vl:7b', 'llava:13b', 'gemma3:12b'],
    keyPrefixHint: '本地运行可留空',
    requiresApiKey: false,
    description: '本地私有部署（Ollama / LM Studio / vLLM），无需 Key 即可调用。',
  },
];

const TEXT_ONLY_MODEL_HINTS = [
  'deepseek-chat',
  'deepseek-reasoner',
  'deepseek-ai/deepseek-v',
  'deepseek-ai/deepseek-r',
  'qwen-max',
  'qwen-plus',
  'qwen-turbo',
  'glm-4-plus',
  'glm-4-flash',
  'moonshot-v1-8k',
  'moonshot-v1-32k',
];

const VISION_MODEL_HINTS = ['vl', '4v', 'vision', 'gemini', 'gpt-4o', 'gpt-4.1', 'claude-3', 'llava', 'gemma3'];

export function inferModelSupportsVision(modelId: string, fallback = true): boolean {
  const lower = modelId.trim().toLowerCase();
  if (!lower) return fallback;
  if (VISION_MODEL_HINTS.some((hint) => lower.includes(hint))) {
    return true;
  }
  if (TEXT_ONLY_MODEL_HINTS.some((hint) => lower.includes(hint))) {
    return false;
  }
  return fallback;
}

export function getBuiltinProvider(providerId: AiProviderId): AiProviderDescriptor | undefined {
  return BUILTIN_PROVIDERS.find((p) => p.id === providerId);
}

export function createCustomProviderDescriptor(params: {
  readonly id?: string;
  readonly name: string;
  readonly protocol: AiProtocol;
  readonly defaultEndpoint: string;
  readonly defaultModel: string;
  readonly defaultSupportsVision: boolean;
}): AiProviderDescriptor {
  const cleanName = params.name.trim() || '自定义接口';
  return {
    id: params.id ?? `custom-${crypto.randomUUID().slice(0, 8)}`,
    name: cleanName,
    shortName: cleanName.slice(0, 8),
    protocol: params.protocol,
    defaultEndpoint: params.defaultEndpoint.trim(),
    defaultModel: params.defaultModel.trim(),
    defaultSupportsVision: params.defaultSupportsVision,
    suggestedModels: params.defaultModel.trim() ? [params.defaultModel.trim()] : [],
    keyPrefixHint: params.protocol === 'gemini-native' ? '以 "AIza" 开头' : '填写接口 Token（本地地址可留空）',
    requiresApiKey: !isLocalhostUrl(params.defaultEndpoint),
    description: '用户自定义的模型服务商端点。',
    isCustom: true,
  };
}

function isValidIpv4Octets(address: string): boolean {
  const parts = address.split('.');
  if (parts.length !== 4) return false;
  return parts.every((part) => {
    const n = Number(part);
    return Number.isInteger(n) && n >= 0 && n <= 255;
  });
}

export function isPrivateOrLocalHost(hostname: string): boolean {
  const bare = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!bare) return false;
  if (
    bare === 'localhost' ||
    bare === '127.0.0.1' ||
    bare === '::1' ||
    bare === '0.0.0.0' ||
    bare.endsWith('.local')
  ) {
    return true;
  }
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(bare) && isValidIpv4Octets(bare)) {
    return true;
  }
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(bare) && isValidIpv4Octets(bare)) {
    return true;
  }
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(bare) && isValidIpv4Octets(bare)) {
    return true;
  }
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(bare);
  if (
    m172 &&
    Number(m172[1]) >= 16 &&
    Number(m172[1]) <= 31 &&
    isValidIpv4Octets(bare)
  ) {
    return true;
  }
  return false;
}

export function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname;
    return isPrivateOrLocalHost(host);
  } catch {
    return false;
  }
}
