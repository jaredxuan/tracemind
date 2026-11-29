export {
  ANALYSIS_MODE_META,
  ANALYSIS_MODE_ORDER,
  AiClientError,
  DEFAULT_AI_PROVIDER,
  DEFAULT_DEEPSEEK_ENDPOINT,
  DEFAULT_DEEPSEEK_MODEL,
  DEFAULT_GEMINI_MODEL,
  GeminiApiError,
  OPENAI_COMPATIBLE_PRESETS,
  type AiErrorCode,
  type AiProtocol,
  type AiProviderDescriptor,
  type AiProviderId,
  type AiScanResult,
  type AnalysisMode,
  type BuiltinProviderId,
  type GeminiErrorCode,
  type GeminiScanResult,
  type GuidanceMode,
  type OpenAiCompatiblePreset,
  type SocraticTier,
  type TraceLabelItem,
  type TracePathStep,
} from './types.ts';

export {
  BUILTIN_PROVIDERS,
  createCustomProviderDescriptor,
  getBuiltinProvider,
  inferModelSupportsVision,
  isLocalhostUrl,
} from './providers.ts';

export {
  AI_CUSTOM_PROVIDERS_STORAGE_KEY,
  AI_PROVIDER_PROFILES_STORAGE_KEY,
  AI_PROVIDER_STORAGE_KEY,
  DEEPSEEK_API_KEY_STORAGE_KEY,
  DEEPSEEK_ENDPOINT_STORAGE_KEY,
  DEEPSEEK_MODEL_STORAGE_KEY,
  DEEPSEEK_VISION_STORAGE_KEY,
  GEMINI_API_KEY_STORAGE_KEY,
  GEMINI_MODEL_STORAGE_KEY,
  clearStoredApiKey,
  deleteCustomProvider,
  isOfficialDeepSeekEndpoint,
  isOfficialGeminiEndpoint,
  isOfficialProviderEndpoint,
  listAllProviders,
  loadActiveProvider,
  loadCustomProviders,
  loadProviderConfig,
  loadStoredApiKey,
  loadStoredDeepSeekEndpoint,
  loadStoredDeepSeekVision,
  loadStoredModel,
  maskApiKey,
  normalizeChatCompletionsEndpoint,
  resolveProviderDescriptor,
  saveActiveProvider,
  saveCustomProviders,
  saveProviderFullConfig,
  saveStoredApiKey,
  saveStoredDeepSeekEndpoint,
  saveStoredDeepSeekVision,
  saveStoredModel,
  upsertCustomProvider,
  validateApiKeyForProvider,
  validateEndpointUrl,
  validateGeminiApiKey,
  validateOpenAiCompatibleKey,
  type ApiKeyValidationResult,
  type EndpointValidationResult,
  type ProviderConfigSnapshot,
  type StoredProviderProfile,
} from './settings.ts';

export {
  computeBalancedTier,
  computeTotalTraceSteps,
  isValidSvgPathData,
  mapHttpFailureToAiError,
  parseStructuredScanJson,
  stripJsonCodeFence,
} from './responseParser.ts';

export { buildUnifiedScanInstruction, type UnifiedPromptParams } from './prompts.ts';

export {
  GEMINI_API_BASE_URL,
  analyzeCanvasWithGemini,
  buildAnalysisPrompt,
  buildGeminiRequestBody,
  parseAndValidateGeminiResponse,
  type AnalyzeCanvasOptions,
} from './geminiClient.ts';

export {
  analyzeCanvasWithOpenAiCompatible,
  buildDeepSeekPrompts,
  buildOpenAiCompatibleRequestBody,
  type AnalyzeCanvasWithOpenAiOptions,
} from './openAiCompatibleClient.ts';

export {
  clampTraceLabelCoordinates,
  convertTraceToCanvasStrokes,
  estimateTextLabelHalfExtents,
  type ClampedLabelPosition,
  type ConvertTraceToStrokesOptions,
} from './commitToCanvas.ts';

export {
  testAiProviderConnection,
  type TestAiConnectionOptions,
  type TestAiConnectionResult,
} from './connectivity.ts';
