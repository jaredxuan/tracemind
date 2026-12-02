export type AiProtocol = 'gemini-native' | 'openai-compatible';

export type BuiltinProviderId =
  | 'gemini'
  | 'siliconflow'
  | 'zhipu'
  | 'qwen'
  | 'deepseek'
  | 'openai'
  | 'openrouter'
  | 'moonshot'
  | 'ollama';

export type AiProviderId = BuiltinProviderId | (string & {});

export interface AiProviderDescriptor {
  readonly id: AiProviderId;
  readonly name: string;
  readonly shortName: string;
  readonly protocol: AiProtocol;
  readonly defaultEndpoint: string;
  readonly defaultModel: string;
  readonly defaultSupportsVision: boolean;
  readonly suggestedModels: readonly string[];
  readonly keyPrefixHint: string;
  readonly requiresApiKey: boolean;
  readonly description: string;
  readonly isCustom?: boolean;
}

export type AnalysisMode = 'qa-annotate' | 'stem-solver' | 'art-redline';

export const ANALYSIS_MODE_ORDER: readonly AnalysisMode[] = [
  'qa-annotate',
  'stem-solver',
  'art-redline',
];

export const DEFAULT_AI_PROVIDER: AiProviderId = 'gemini';
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const DEFAULT_DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';
export const DEFAULT_DEEPSEEK_MODEL = 'deepseek-chat';

export interface OpenAiCompatiblePreset {
  readonly id: string;
  readonly label: string;
  readonly endpoint: string;
  readonly model: string;
  readonly supportsVision: boolean;
}

export const OPENAI_COMPATIBLE_PRESETS: readonly OpenAiCompatiblePreset[] = [
  {
    id: 'deepseek-text',
    label: 'DeepSeek (纯文本)',
    endpoint: 'https://api.deepseek.com/chat/completions',
    model: 'deepseek-chat',
    supportsVision: false,
  },
  {
    id: 'zhipu-glm4v',
    label: '智谱 GLM-4V (视觉)',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    model: 'glm-4v-flash',
    supportsVision: true,
  },
  {
    id: 'qwen-vl',
    label: '通义 Qwen-VL (视觉)',
    endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    model: 'qwen-vl-max',
    supportsVision: true,
  },
];

export const ANALYSIS_MODE_META: Record<
  AnalysisMode,
  {
    readonly id: AnalysisMode;
    readonly shortLabel: string;
    readonly label: string;
    readonly description: string;
    readonly defaultStrokeColor: string;
    readonly quickPrompts: readonly string[];
  }
> = {
  'qa-annotate': {
    id: 'qa-annotate',
    shortLabel: '通用问答',
    label: '通用问答与标注模式',
    description: '看图直接解答画板问题、指出物体各部分结构并生成新增引线与文字标签。',
    defaultStrokeColor: '#10b981',
    quickPrompts: [
      '直接回答画板上的问题',
      '请帮我标注图画的各部分结构',
      '用箭头和简短文字在空白处批注要点',
    ],
  },
  'stem-solver': {
    id: 'stem-solver',
    shortLabel: '理科辅助线',
    label: '理科解题与辅助线模式',
    description: '识别几何、函数或物理草图，生成解题诊断与新增辅助线及关键符号标注。',
    defaultStrokeColor: '#06b6d4',
    quickPrompts: [
      '作辅助线求解并标出关键字母/数值',
      '检查步骤对错并在空白处写出结论',
      '补全受力分析箭头与物理量标签',
    ],
  },
  'art-redline': {
    id: 'art-redline',
    shortLabel: '红线改图',
    label: '绘画结构红线改图模式',
    description: '诊断透视、比例与结构重心问题，生成新增红线修正参考线与结构提示词。',
    defaultStrokeColor: '#f43f5e',
    quickPrompts: [
      '用红线标出透视中心轴与修正轮廓',
      '指出比例失调部位并加注文字说明',
      '给出构图与动态重心引导线',
    ],
  },
};

export type SocraticTier = 1 | 2 | 3;
export type GuidanceMode = 'standard' | 'socratic';

export interface TracePathStep {
  readonly id: string;
  readonly d: string;
  readonly stepLabel: string;
  readonly color?: string;
  readonly tier?: SocraticTier;
  readonly hint?: string;
}

export interface TraceLabelItem {
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly color: string;
  readonly fontSize: number;
  readonly stepIndex: number;
  readonly tier?: SocraticTier;
  readonly hint?: string;
}

export interface TraceAnchorItem {
  readonly id: string;
  readonly number: number;
  readonly x: number;
  readonly y: number;
  readonly radius?: number;
  readonly title: string;
  readonly detail: string;
  readonly color?: string;
  readonly stepIndex: number;
  readonly tier?: SocraticTier;
  readonly hint?: string;
}

export interface AiScanResult {
  readonly provider: AiProviderId;
  readonly providerLabel?: string;
  readonly mode: AnalysisMode;
  readonly model: string;
  readonly diagnosis: string;
  readonly traceAnchors?: readonly TraceAnchorItem[];
  readonly tracePaths: readonly TracePathStep[];
  readonly traceLabels: readonly TraceLabelItem[];
}

export interface TraceFollowUpTurn {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly text: string;
  readonly anchorNumber?: number;
  readonly stepTitle?: string;
  readonly createdAt: number;
}

export interface AiFollowUpContext {
  readonly previousDiagnosis: string;
  readonly anchorsSummary: string;
  readonly history: readonly TraceFollowUpTurn[];
  readonly question: string;
}

export type GeminiScanResult = AiScanResult;

export type AiErrorCode =
  | 'MISSING_API_KEY'
  | 'INVALID_API_KEY'
  | 'INVALID_ENDPOINT'
  | 'UNAUTHORIZED'
  | 'INSUFFICIENT_BALANCE'
  | 'MODEL_NOT_FOUND'
  | 'RATE_LIMITED'
  | 'BAD_REQUEST'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'INVALID_RESPONSE';

export type GeminiErrorCode = AiErrorCode;

export class AiClientError extends Error {
  readonly code: AiErrorCode;
  readonly provider: AiProviderId;
  readonly status?: number;

  constructor(
    code: AiErrorCode,
    message: string,
    provider: AiProviderId = 'gemini',
    status?: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'AiClientError';
    this.code = code;
    this.provider = provider;
    if (status !== undefined) {
      this.status = status;
    }
  }
}

export class GeminiApiError extends AiClientError {
  constructor(code: AiErrorCode, message: string, status?: number, options?: ErrorOptions) {
    super(code, message, 'gemini', status, options);
    this.name = 'GeminiApiError';
  }
}
