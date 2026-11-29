import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Gauge,
  Globe,
  Grid,
  KeyRound,
  Loader2,
  Moon,
  PenTool,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import {
  AiClientError,
  DEFAULT_DEEPSEEK_ENDPOINT,
  DEFAULT_GEMINI_MODEL,
  GEMINI_API_BASE_URL,
  createCustomProviderDescriptor,
  inferModelSupportsVision,
  loadProviderConfig,
  resolveProviderDescriptor,
  testAiProviderConnection,
  validateApiKeyForProvider,
  validateEndpointUrl,
  type AiProtocol,
  type AiProviderId,
} from '../core/ai/index.ts';
import type { PaperBackground } from '../core/canvas/index.ts';
import type { NewPageBackgroundMode } from '../core/storage/index.ts';
import { useAiTraceStore, type TracePlaybackSpeed } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

const PAPER_BG_CHOICES: ReadonlyArray<{ readonly id: PaperBackground; readonly label: string }> = [
  { id: 'blank', label: '空白' },
  { id: 'dots', label: '点阵' },
  { id: 'grid', label: '方格' },
  { id: 'ruled', label: '横线' },
];

const NEW_PAGE_BG_OPTIONS: ReadonlyArray<{
  readonly id: NewPageBackgroundMode;
  readonly label: string;
}> = [
  { id: 'inherit', label: '跟随当前页样式' },
  { id: 'dots', label: '默认点阵纸' },
  { id: 'grid', label: '默认方格纸' },
  { id: 'ruled', label: '默认横线纸' },
  { id: 'blank', label: '默认空白纸' },
];

const PLAYBACK_SPEEDS: readonly TracePlaybackSpeed[] = [0.5, 1, 1.5, 2];

type ConnectivityTestState =
  | { readonly status: 'idle' }
  | { readonly status: 'testing' }
  | { readonly status: 'success'; readonly message: string }
  | { readonly status: 'error'; readonly message: string };

export function SettingsModal() {
  const isOpen = useAiTraceStore((s) => s.isSettingsOpen);
  const settingsTab = useAiTraceStore((s) => s.settingsTab);
  const setSettingsTab = useAiTraceStore((s) => s.setSettingsTab);
  const settingsTargetProvider = useAiTraceStore((s) => s.settingsTargetProvider);
  const activeProvider = useAiTraceStore((s) => s.activeProvider);
  const providersList = useAiTraceStore((s) => s.providersList);
  const providerConfigs = useAiTraceStore((s) => s.providerConfigs);
  const closeSettings = useAiTraceStore((s) => s.closeSettings);
  const saveProviderSettings = useAiTraceStore((s) => s.saveProviderSettings);
  const removeStoredApiKey = useAiTraceStore((s) => s.removeStoredApiKey);
  const removeCustomProvider = useAiTraceStore((s) => s.removeCustomProvider);
  const loadDemoTrace = useAiTraceStore((s) => s.loadDemoTrace);

  const traceOpacity = useAiTraceStore((s) => s.traceOpacity);
  const setTraceOpacity = useAiTraceStore((s) => s.setTraceOpacity);
  const tracePlaybackSpeed = useAiTraceStore((s) => s.tracePlaybackSpeed);
  const setTracePlaybackSpeed = useAiTraceStore((s) => s.setTracePlaybackSpeed);
  const deviationThresholdPx = useAiTraceStore((s) => s.deviationThresholdPx);
  const setDeviationThresholdPx = useAiTraceStore((s) => s.setDeviationThresholdPx);

  const activePageId = useCanvasStore((s) => s.activePageId);
  const pages = useCanvasStore((s) => s.pages);
  const folders = useCanvasStore((s) => s.folders);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const strokes = useCanvasStore((s) => s.strokes);

  const theme = useCanvasStore((s) => s.theme);
  const setTheme = useCanvasStore((s) => s.setTheme);
  const setPaperBackground = useCanvasStore((s) => s.setPaperBackground);
  const showReferenceGrid = useCanvasStore((s) => s.showReferenceGrid);
  const setShowReferenceGrid = useCanvasStore((s) => s.setShowReferenceGrid);
  const defaultNewPageBackground = useCanvasStore((s) => s.defaultNewPageBackground);
  const setDefaultNewPageBackground = useCanvasStore((s) => s.setDefaultNewPageBackground);

  const toolSizes = useCanvasStore((s) => s.toolSizes);
  const setToolSize = useCanvasStore((s) => s.setToolSize);
  const pressureSensitivity = useCanvasStore((s) => s.pressureSensitivity);
  const setPressureSensitivity = useCanvasStore((s) => s.setPressureSensitivity);
  const strokeSmoothing = useCanvasStore((s) => s.strokeSmoothing);
  const setStrokeSmoothing = useCanvasStore((s) => s.setStrokeSmoothing);
  const confirmBeforeClear = useCanvasStore((s) => s.confirmBeforeClear);
  const setConfirmBeforeClear = useCanvasStore((s) => s.setConfirmBeforeClear);
  const includeTelemetryDigest = useCanvasStore((s) => s.includeTelemetryDigest);
  const setIncludeTelemetryDigest = useCanvasStore((s) => s.setIncludeTelemetryDigest);
  const resetPreferencesToDefaults = useCanvasStore((s) => s.resetPreferencesToDefaults);

  // Tab A (AI Model & Endpoint) local form state
  const [selectedProvider, setSelectedProvider] = useState<AiProviderId>(activeProvider);
  const [isCreatingCustom, setIsCreatingCustom] = useState(false);
  const [customNameInput, setCustomNameInput] = useState('');
  const [customProtocolInput, setCustomProtocolInput] =
    useState<AiProtocol>('openai-compatible');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [modelInput, setModelInput] = useState('');
  const [endpointInput, setEndpointInput] = useState('');
  const [supportsVisionInput, setSupportsVisionInput] = useState(true);
  const [showKey, setShowKey] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [endpointError, setEndpointError] = useState<string | null>(null);
  const [connectivityTest, setConnectivityTest] = useState<ConnectivityTestState>({
    status: 'idle',
  });

  // Tab B (Canvas & Preferences) reset feedback
  const [resetDone, setResetDone] = useState(false);

  const hydrateFormForProvider = (provider: AiProviderId) => {
    const cfg = providerConfigs[provider] ?? loadProviderConfig(provider);
    setIsCreatingCustom(false);
    setSelectedProvider(provider);
    setCustomNameInput(cfg.descriptor.isCustom ? cfg.descriptor.name : '');
    setCustomProtocolInput(cfg.descriptor.protocol);
    setApiKeyInput(cfg.apiKey);
    setModelInput(cfg.model);
    setEndpointInput(cfg.endpoint || cfg.descriptor.defaultEndpoint);
    setSupportsVisionInput(cfg.supportsVision);
    setShowKey(false);
    setValidationError(null);
    setEndpointError(null);
    setConnectivityTest({ status: 'idle' });
  };

  const startCreatingCustom = () => {
    setIsCreatingCustom(true);
    setCustomNameInput('我的自定义接口');
    setCustomProtocolInput('openai-compatible');
    setApiKeyInput('');
    setEndpointInput('https://api.example.com/v1/chat/completions');
    setModelInput('gpt-4o');
    setSupportsVisionInput(true);
    setShowKey(false);
    setValidationError(null);
    setEndpointError(null);
    setConnectivityTest({ status: 'idle' });
  };

  useEffect(() => {
    if (!isOpen) return;
    hydrateFormForProvider(settingsTargetProvider ?? activeProvider);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProvider, isOpen, settingsTargetProvider]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeSettings();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeSettings, isOpen]);

  useEffect(() => {
    if (!resetDone) return;
    const timer = window.setTimeout(() => setResetDone(false), 1800);
    return () => window.clearTimeout(timer);
  }, [resetDone]);

  if (!isOpen) {
    return null;
  }

  const selectedDescriptor = resolveProviderDescriptor(selectedProvider);
  const isCustomMode = isCreatingCustom || Boolean(selectedDescriptor.isCustom);
  const effectiveProtocol: AiProtocol = isCustomMode
    ? customProtocolInput
    : selectedDescriptor.protocol;
  const customStarterEndpoint =
    effectiveProtocol === 'gemini-native'
      ? GEMINI_API_BASE_URL
      : 'https://api.example.com/v1/chat/completions';
  const customStarterModel =
    effectiveProtocol === 'gemini-native' ? DEFAULT_GEMINI_MODEL : 'gpt-4o';
  const descriptor = isCreatingCustom
    ? createCustomProviderDescriptor({
        id: 'custom-new',
        name: customNameInput,
        protocol: effectiveProtocol,
        defaultEndpoint: endpointInput.trim() || customStarterEndpoint,
        defaultModel: modelInput.trim() || customStarterModel,
        defaultSupportsVision: supportsVisionInput,
      })
    : selectedDescriptor;
  const effectiveShortName = isCustomMode
    ? customNameInput.trim() || '自定义'
    : descriptor.shortName;

  const activePage = pages.find((p) => p.id === activePageId);
  const currentBg: PaperBackground = activePage?.background ?? 'dots';

  const handleSaveAi = (event: React.FormEvent) => {
    event.preventDefault();

    const urlCheck = validateEndpointUrl(endpointInput, effectiveProtocol);
    if (!urlCheck.valid) {
      setEndpointError(urlCheck.error ?? '请求地址格式无效');
      return;
    }
    const resolvedEndpoint = urlCheck.normalizedEndpoint;
    const targetProviderId = isCreatingCustom ? 'custom-new' : selectedProvider;

    const keyCheck = validateApiKeyForProvider(
      targetProviderId,
      apiKeyInput,
      resolvedEndpoint,
      effectiveProtocol,
    );
    if (!keyCheck.valid) {
      setValidationError(keyCheck.error ?? 'API Key 格式无效');
      return;
    }

    try {
      saveProviderSettings({
        provider: targetProviderId,
        rawKey: keyCheck.normalizedKey,
        rawModel: modelInput,
        rawEndpoint: resolvedEndpoint,
        supportsVision: supportsVisionInput,
        ...(isCustomMode
          ? {
              customName: customNameInput,
              customProtocol: customProtocolInput,
              isNewCustom: isCreatingCustom,
            }
          : {}),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '保存设置失败';
      if (error instanceof AiClientError && error.code === 'INVALID_ENDPOINT') {
        setEndpointError(message);
      } else {
        setValidationError(message);
      }
    }
  };

  const handleTestConnectivity = async () => {
    setValidationError(null);
    setEndpointError(null);
    setConnectivityTest({ status: 'testing' });

    const resolvedEndpoint = isCreatingCustom
      ? endpointInput.trim()
      : endpointInput.trim() || descriptor.defaultEndpoint;
    const resolvedModel = isCreatingCustom
      ? modelInput.trim()
      : modelInput.trim() || descriptor.defaultModel;
    try {
      const result = await testAiProviderConnection({
        providerId: isCreatingCustom ? 'custom-new' : selectedProvider,
        protocol: effectiveProtocol,
        endpoint: resolvedEndpoint,
        apiKey: apiKeyInput,
        model: resolvedModel,
      });
      setConnectivityTest({
        status: 'success',
        message: result.message,
      });
    } catch (error) {
      setConnectivityTest({
        status: 'error',
        message: error instanceof Error ? error.message : '连通性测试失败',
      });
    }
  };

  const handleClearKey = () => {
    if (!isCreatingCustom) {
      removeStoredApiKey(selectedProvider);
    }
    setApiKeyInput('');
    setValidationError(null);
    setConnectivityTest({ status: 'idle' });
  };

  const handleDeleteCustom = () => {
    if (!descriptor.isCustom) return;
    removeCustomProvider(descriptor.id);
    hydrateFormForProvider('gemini');
  };

  return (
    <div
      data-testid="unified-settings-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unified-settings-title"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          closeSettings();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-3 sm:p-4"
    >
      <div className="w-full max-w-3xl rounded-2xl border border-zinc-200/90 bg-white text-zinc-800 shadow-2xl dark:border-zinc-700/80 dark:bg-zinc-900 dark:text-zinc-100 max-h-[92vh] flex flex-col overflow-hidden">
        {/* Unified Modal Header + Dual Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-zinc-200/80 dark:border-zinc-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/12 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Settings2 className="w-4 h-4" />
            </div>
            <div>
              <h2 id="unified-settings-title" className="text-sm font-semibold">
                设置中心
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                统一管理 AI 模型接口与画布书写偏好
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="tablist"
              aria-label="设置分类标签页"
              className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800"
            >
              <button
                type="button"
                role="tab"
                aria-selected={settingsTab === 'ai'}
                data-testid="settings-tab-ai"
                onClick={() => setSettingsTab('ai')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  settingsTab === 'ai'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-white'
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>AI 模型与接口</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={settingsTab === 'canvas'}
                data-testid="settings-tab-canvas"
                onClick={() => setSettingsTab('canvas')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  settingsTab === 'canvas'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-white'
                    : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
                <span>画布与偏好</span>
              </button>
            </div>

            <button
              type="button"
              data-testid="settings-modal-close"
              aria-label="关闭设置"
              onClick={closeSettings}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tab A: AI 模型与接口 */}
        {settingsTab === 'ai' ? (
          <div
            role="tabpanel"
            data-testid="settings-panel-ai"
            className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden"
          >
            {/* Left Provider Sidebar */}
            <aside className="sm:w-56 border-b sm:border-b-0 sm:border-r border-zinc-200/80 dark:border-zinc-800 p-3 flex flex-col gap-2 bg-zinc-50/70 dark:bg-zinc-950/35 shrink-0">
              <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 px-1">
                模型服务商 ({providersList.length})
              </div>

              <div
                role="radiogroup"
                aria-label="模型服务商选择"
                className="flex sm:flex-col gap-1 overflow-x-auto sm:overflow-y-auto sm:flex-1 pb-1 sm:pb-0"
              >
                {providersList.map((item) => {
                  const isSelected = !isCreatingCustom && selectedProvider === item.id;
                  const cfg = providerConfigs[item.id];
                  const configured = cfg?.isConfigured ?? !item.requiresApiKey;
                  const vision = cfg?.supportsVision ?? item.defaultSupportsVision;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      data-testid={`provider-option-${item.id}`}
                      onClick={() => hydrateFormForProvider(item.id)}
                      className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors shrink-0 ${
                        isSelected
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-zinc-700 hover:bg-zinc-200/70 dark:text-zinc-300 dark:hover:bg-zinc-800/80'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            configured
                              ? isSelected
                                ? 'bg-emerald-300'
                                : 'bg-emerald-500'
                              : isSelected
                                ? 'bg-white/40'
                                : 'bg-zinc-300 dark:bg-zinc-600'
                          }`}
                        />
                        <span className="font-medium truncate">{item.shortName}</span>
                      </div>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded-md whitespace-nowrap shrink-0 ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : vision
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                              : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {vision ? '识图' : '纯文本'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                data-testid="add-custom-provider-button"
                onClick={startCreatingCustom}
                className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl border border-dashed text-xs font-medium transition-colors shrink-0 ${
                  isCreatingCustom
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300'
                    : 'border-zinc-300 text-zinc-600 hover:border-zinc-400 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>自定义服务商</span>
              </button>
            </aside>

            {/* Right AI Form */}
            <form
              onSubmit={handleSaveAi}
              noValidate
              className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4"
            >
              {isCustomMode ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl border border-indigo-200/80 bg-indigo-50/50 dark:border-indigo-900/50 dark:bg-indigo-950/20">
                  <div>
                    <label
                      htmlFor="custom-provider-name"
                      className="block text-[11px] font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                    >
                      服务商名称
                    </label>
                    <input
                      id="custom-provider-name"
                      data-testid="custom-provider-name"
                      type="text"
                      value={customNameInput}
                      onChange={(e) => setCustomNameInput(e.target.value)}
                      placeholder="如：硅基流动 / 火山方舟 / 本地网关"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="custom-provider-protocol"
                      className="block text-[11px] font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                    >
                      接口协议
                    </label>
                    <select
                      id="custom-provider-protocol"
                      data-testid="custom-provider-protocol"
                      value={customProtocolInput}
                      onChange={(e) => {
                        const next = e.target.value as AiProtocol;
                        setCustomProtocolInput(next);
                        if (next === 'gemini-native') {
                          setSupportsVisionInput(true);
                        }
                        if (isCreatingCustom) {
                          const trimmedEndpoint = endpointInput.trim();
                          if (
                            !trimmedEndpoint ||
                            trimmedEndpoint === 'https://api.example.com/v1/chat/completions' ||
                            trimmedEndpoint === GEMINI_API_BASE_URL
                          ) {
                            setEndpointInput(
                              next === 'gemini-native'
                                ? GEMINI_API_BASE_URL
                                : 'https://api.example.com/v1/chat/completions',
                            );
                          }
                          const trimmedModel = modelInput.trim();
                          if (
                            !trimmedModel ||
                            trimmedModel === 'gpt-4o' ||
                            trimmedModel === DEFAULT_GEMINI_MODEL
                          ) {
                            setModelInput(
                              next === 'gemini-native' ? DEFAULT_GEMINI_MODEL : 'gpt-4o',
                            );
                          }
                        }
                        setEndpointError(null);
                        setValidationError(null);
                        setConnectivityTest({ status: 'idle' });
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
                    >
                      <option value="openai-compatible">OpenAI 兼容 (/chat/completions)</option>
                      <option value="gemini-native">Google Gemini 原生协议</option>
                    </select>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {descriptor.name}
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                    {descriptor.description}
                  </p>
                </div>
              )}

              {effectiveProtocol === 'openai-compatible' && (
                <div
                  data-testid="deepseek-vision-warning"
                  className={`flex items-start gap-2 rounded-xl border p-3 text-[11px] leading-relaxed ${
                    supportsVisionInput
                      ? 'border-emerald-200/80 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                      : 'border-amber-200/90 bg-amber-50/85 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-200'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                  <div>
                    {supportsVisionInput ? (
                      <span>
                        已开启 <strong>多模态识图模式</strong>：扫描时将直接发送 10×10 标尺图像给模型（如 <code className="font-mono">Qwen2.5-VL</code> / <code className="font-mono">glm-4v</code> / <code className="font-mono">gpt-4o</code>）。
                      </span>
                    ) : (
                      <span>
                        <strong>纯文本模型提醒：</strong>当前模型为纯文本推理（仅发送笔画坐标摘要）。如需直接看图解题或标注物体结构，请切换支持视觉的模型。
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Base URL / Endpoint */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="ai-endpoint-input"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    <Globe className="w-3.5 h-3.5 text-zinc-400" />
                    <span>Base URL / 请求端点</span>
                  </label>
                  {!isCreatingCustom && descriptor.defaultEndpoint && (
                    <button
                      type="button"
                      onClick={() => {
                        setEndpointInput(
                          descriptor.defaultEndpoint || DEFAULT_DEEPSEEK_ENDPOINT,
                        );
                        setEndpointError(null);
                        setConnectivityTest({ status: 'idle' });
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>恢复默认</span>
                    </button>
                  )}
                </div>
                <input
                  id="ai-endpoint-input"
                  data-testid="api-endpoint-input"
                  type="url"
                  spellCheck={false}
                  value={endpointInput}
                  onChange={(e) => {
                    setEndpointInput(e.target.value);
                    if (endpointError) setEndpointError(null);
                    if (connectivityTest.status !== 'idle') {
                      setConnectivityTest({ status: 'idle' });
                    }
                  }}
                  placeholder={descriptor.defaultEndpoint || DEFAULT_DEEPSEEK_ENDPOINT}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none transition-colors bg-zinc-50 dark:bg-zinc-950/60 ${
                    endpointError
                      ? 'border-rose-500 focus:ring-2 focus:ring-rose-500/20'
                      : 'border-zinc-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700'
                  }`}
                />
                {endpointError && (
                  <p
                    data-testid="api-endpoint-error"
                    role="alert"
                    className="mt-1.5 text-[11px] font-medium text-rose-600 dark:text-rose-400"
                  >
                    {endpointError}
                  </p>
                )}
              </div>

              {/* API Key */}
              <div>
                <label
                  htmlFor="ai-api-key-input"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
                >
                  {effectiveShortName} API Key
                  {!descriptor.requiresApiKey && (
                    <span className="ml-1.5 text-[11px] font-normal text-zinc-400">
                      (本地部署可留空)
                    </span>
                  )}
                </label>
                <div className="relative">
                  <input
                    id="ai-api-key-input"
                    data-testid="api-key-input"
                    type={showKey ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={
                      effectiveProtocol === 'gemini-native'
                        ? 'AIzaSy...'
                        : descriptor.requiresApiKey
                          ? 'sk-... / API Key'
                          : '可选（本地模型留空即可）'
                    }
                    value={apiKeyInput}
                    onChange={(e) => {
                      setApiKeyInput(e.target.value);
                      if (validationError) setValidationError(null);
                      if (connectivityTest.status !== 'idle') {
                        setConnectivityTest({ status: 'idle' });
                      }
                    }}
                    className={`w-full pr-10 pl-3 py-2 rounded-xl border text-xs font-mono outline-none transition-colors bg-zinc-50 dark:bg-zinc-950/60 ${
                      validationError
                        ? 'border-rose-500 focus:ring-2 focus:ring-rose-500/20'
                        : 'border-zinc-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700'
                    }`}
                  />
                  <button
                    type="button"
                    aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
                    onClick={() => setShowKey((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                  >
                    {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {validationError ? (
                  <p
                    data-testid="api-key-error"
                    role="alert"
                    className="mt-1.5 text-[11px] font-medium text-rose-600 dark:text-rose-400"
                  >
                    {validationError}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-500">
                    {descriptor.keyPrefixHint}
                  </p>
                )}
              </div>

              {/* Model ID */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="ai-model-input"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    <Cpu className="w-3.5 h-3.5 text-zinc-400" />
                    <span>自定义模型名称（Model ID）</span>
                  </label>
                  {!isCreatingCustom && descriptor.defaultModel && (
                    <button
                      type="button"
                      onClick={() => {
                        setModelInput(descriptor.defaultModel);
                        setSupportsVisionInput(descriptor.defaultSupportsVision);
                        setConnectivityTest({ status: 'idle' });
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>恢复默认</span>
                    </button>
                  )}
                </div>
                <input
                  id="ai-model-input"
                  data-testid="api-model-input"
                  type="text"
                  value={modelInput}
                  onChange={(e) => {
                    setModelInput(e.target.value);
                    if (connectivityTest.status !== 'idle') {
                      setConnectivityTest({ status: 'idle' });
                    }
                  }}
                  placeholder={descriptor.defaultModel || '输入模型名称'}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-mono outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-zinc-700 dark:bg-zinc-950/60"
                />

                {!isCreatingCustom && descriptor.suggestedModels.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {descriptor.suggestedModels.map((suggested) => {
                      const active = modelInput.trim() === suggested;
                      return (
                        <button
                          key={suggested}
                          type="button"
                          data-testid={`model-chip-${suggested}`}
                          onClick={() => {
                            setModelInput(suggested);
                            if (effectiveProtocol === 'openai-compatible') {
                              setSupportsVisionInput(
                                inferModelSupportsVision(
                                  suggested,
                                  descriptor.defaultSupportsVision,
                                ),
                              );
                            }
                            setConnectivityTest({ status: 'idle' });
                          }}
                          className={`px-2 py-1 rounded-lg text-[10px] font-mono border transition-colors ${
                            active
                              ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-300'
                              : 'border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800/70 dark:text-zinc-300 dark:hover:bg-zinc-800'
                          }`}
                        >
                          {suggested}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {effectiveProtocol === 'openai-compatible' && (
                <label className="flex items-center gap-2 cursor-pointer select-none text-xs text-zinc-700 dark:text-zinc-300">
                  <input
                    type="checkbox"
                    data-testid="api-vision-toggle"
                    checked={supportsVisionInput}
                    onChange={(e) => setSupportsVisionInput(e.target.checked)}
                    className="w-4 h-4 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>该模型支持图像输入（Vision / 多模态识图）</span>
                </label>
              )}

              {/* Connectivity Test Result Banner */}
              {connectivityTest.status !== 'idle' && (
                <div
                  data-testid="api-connection-test-result"
                  className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] font-medium ${
                    connectivityTest.status === 'testing'
                      ? 'border-indigo-200 bg-indigo-50/70 text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-300'
                      : connectivityTest.status === 'success'
                        ? 'border-emerald-200 bg-emerald-50/80 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-300'
                        : 'border-rose-200 bg-rose-50/80 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-300'
                  }`}
                >
                  {connectivityTest.status === 'testing' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 mt-0.5" />
                  ) : connectivityTest.status === 'success' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  )}
                  <span>
                    {connectivityTest.status === 'testing'
                      ? '正在探测端点连通性与鉴权状态...'
                      : connectivityTest.message}
                  </span>
                </div>
              )}

              {/* Local Storage Security & Offline Demo */}
              <div className="flex items-start gap-2 rounded-xl bg-zinc-100/80 dark:bg-zinc-800/60 p-3 text-[11px] text-zinc-600 dark:text-zinc-400">
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <div className="space-y-1.5">
                  <p className="leading-relaxed">
                    所有 Key 与端点配置仅存在本地浏览器 <code className="font-mono">localStorage</code> 中，直连服务商接口，不经过任何中转后台。
                  </p>
                  <button
                    type="button"
                    data-testid="load-demo-trace"
                    onClick={() =>
                      loadDemoTrace({
                        pageId: activePageId,
                        width: viewportSize.width,
                        height: viewportSize.height,
                        baselineStrokeIds: strokes.map((s) => s.id),
                      })
                    }
                    className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-500 dark:text-indigo-400 font-medium"
                  >
                    <Play className="w-3 h-3" />
                    <span>暂无 Key？预览离线标注与写入演示</span>
                  </button>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-200/80 dark:border-zinc-800">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="api-key-clear"
                    onClick={handleClearKey}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>清除 Key</span>
                  </button>

                  {!isCreatingCustom && descriptor.isCustom && (
                    <button
                      type="button"
                      data-testid="delete-custom-provider"
                      onClick={handleDeleteCustom}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium text-zinc-500 hover:bg-zinc-100 hover:text-rose-600 dark:text-zinc-400 dark:hover:bg-zinc-800 transition-colors"
                    >
                      <span>删除服务商</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="api-connection-test"
                    disabled={connectivityTest.status === 'testing'}
                    onClick={() => void handleTestConnectivity()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors"
                  >
                    {connectivityTest.status === 'testing' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Activity className="w-3.5 h-3.5 text-emerald-500" />
                    )}
                    <span>连通性测试</span>
                  </button>

                  <button
                    type="button"
                    onClick={closeSettings}
                    className="px-3 py-2 rounded-xl text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800 transition-colors"
                  >
                    取消
                  </button>

                  <button
                    type="submit"
                    data-testid="api-key-save"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-xs font-medium text-white hover:bg-indigo-500 shadow-sm transition-colors"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>保存并启用 {effectiveShortName}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        ) : (
          /* Tab B: 画布与偏好 */
          <div
            role="tabpanel"
            data-testid="settings-panel-canvas"
            className="flex-1 min-h-0 flex flex-col overflow-hidden"
          >
            <div className="flex-1 min-h-0 overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Card 1: 主题与纸张底纹 */}
              <section className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/35 p-4 space-y-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                  <Grid className="w-4 h-4 text-indigo-500" />
                  <span>外观主题与纸张底纹</span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-zinc-600 dark:text-zinc-300">界面主题</span>
                  <div className="flex items-center gap-1 p-0.5 rounded-xl bg-zinc-200/70 dark:bg-zinc-800">
                    <button
                      type="button"
                      data-testid="settings-theme-light"
                      onClick={() => setTheme('light')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                        theme === 'light'
                          ? 'bg-white text-zinc-900 shadow-xs'
                          : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" />
                      <span>浅色纸张</span>
                    </button>
                    <button
                      type="button"
                      data-testid="settings-theme-dark"
                      onClick={() => setTheme('dark')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                        theme === 'dark'
                          ? 'bg-zinc-700 text-white shadow-xs'
                          : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" />
                      <span>深色护眼</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs text-zinc-600 dark:text-zinc-300">
                    当前页纸张底纹
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {PAPER_BG_CHOICES.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`settings-paper-${opt.id}`}
                        onClick={() => setPaperBackground(opt.id)}
                        className={`py-1.5 rounded-xl text-[11px] font-medium transition-colors ${
                          currentBg === opt.id
                            ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                            : 'bg-white border border-zinc-200 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="settings-default-new-bg"
                    className="text-xs text-zinc-600 dark:text-zinc-300"
                  >
                    新建文件默认纸张
                  </label>
                  <select
                    id="settings-default-new-bg"
                    data-testid="settings-default-new-bg"
                    value={defaultNewPageBackground}
                    onChange={(e) =>
                      setDefaultNewPageBackground(e.target.value as NewPageBackgroundMode)
                    }
                    className="px-2.5 py-1.5 rounded-xl border border-zinc-200 bg-white text-[11px] outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
                  >
                    {NEW_PAGE_BG_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <SettingToggleRow
                  testId="settings-reference-grid-toggle"
                  label="显示 10×10 参考标尺网格 (A1–J10)"
                  description="辅助查看画布像素坐标，不影响导出内容"
                  checked={showReferenceGrid}
                  onChange={setShowReferenceGrid}
                />
              </section>

              {/* Card 2: 画笔粗细与压感 */}
              <section className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/35 p-4 space-y-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                  <PenTool className="w-4 h-4 text-indigo-500" />
                  <span>默认画笔粗细与压感灵敏度</span>
                </div>

                <SettingSliderRow
                  testId="settings-pen-size-slider"
                  label="钢笔默认粗细"
                  valueText={`${toolSizes.pen} px`}
                  min={1.5}
                  max={20}
                  step={0.5}
                  value={toolSizes.pen}
                  onChange={(val) => setToolSize('pen', val)}
                />

                <SettingSliderRow
                  testId="settings-highlighter-size-slider"
                  label="荧光笔默认宽度"
                  valueText={`${toolSizes.highlighter} px`}
                  min={10}
                  max={48}
                  step={2}
                  value={toolSizes.highlighter}
                  onChange={(val) => setToolSize('highlighter', val)}
                />

                <SettingSliderRow
                  testId="settings-eraser-size-slider"
                  label="橡皮擦默认直径"
                  valueText={`${toolSizes.eraser} px`}
                  min={8}
                  max={56}
                  step={2}
                  value={toolSizes.eraser}
                  onChange={(val) => setToolSize('eraser', val)}
                />

                <SettingToggleRow
                  testId="settings-pressure-toggle"
                  label="动态压感与速度笔锋"
                  description="关闭后钢笔保持等宽线条，适合绘框和结构标注"
                  checked={pressureSensitivity}
                  onChange={setPressureSensitivity}
                />

                <SettingSliderRow
                  testId="settings-smoothing-slider"
                  label="压感平滑度（防抖系数）"
                  valueText={`${Math.round(strokeSmoothing * 100)}%`}
                  min={15}
                  max={85}
                  step={5}
                  value={Math.round(strokeSmoothing * 100)}
                  onChange={(val) => setStrokeSmoothing(val / 100)}
                />
              </section>

              {/* Card 3: 临摹参数与安全交互 */}
              <section className="md:col-span-2 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/35 p-4 space-y-3.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100">
                  <Sparkles className="w-4 h-4 text-indigo-500" />
                  <span>临摹偏离阈值、播放速度与安全防护</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
                  <SettingSliderRow
                    testId="settings-deviation-threshold-slider"
                    label="临摹偏离阈值"
                    valueText={`${deviationThresholdPx} px`}
                    min={8}
                    max={40}
                    step={1}
                    value={deviationThresholdPx}
                    onChange={setDeviationThresholdPx}
                  />

                  <SettingSliderRow
                    testId="settings-trace-opacity-slider"
                    label="临摹层默认透明度"
                    valueText={`${traceOpacity}%`}
                    min={10}
                    max={100}
                    step={2}
                    value={traceOpacity}
                    onChange={setTraceOpacity}
                  />

                  <div className="space-y-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] text-zinc-600 dark:text-zinc-300">
                      <Gauge className="w-3.5 h-3.5 text-zinc-400" />
                      <span>逐笔播放倍速</span>
                    </span>
                    <div className="flex items-center gap-1 p-0.5 rounded-xl bg-zinc-200/70 dark:bg-zinc-800">
                      {PLAYBACK_SPEEDS.map((speed) => (
                        <button
                          key={speed}
                          type="button"
                          data-testid={`settings-speed-${speed}`}
                          onClick={() => setTracePlaybackSpeed(speed)}
                          className={`flex-1 py-1 rounded-lg text-[11px] font-mono font-medium transition-colors ${
                            tracePlaybackSpeed === speed
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400'
                          }`}
                        >
                          {speed}x
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-zinc-200/70 dark:border-zinc-800 space-y-3">
                  <SettingToggleRow
                    testId="settings-telemetry-digest-toggle"
                    label="AI 扫描附带过程遥测摘要"
                    description="自动汇总高频擦除热区、思考停顿与运笔抖动上下文给 AI，优先回应卡壳难点"
                    checked={includeTelemetryDigest}
                    onChange={setIncludeTelemetryDigest}
                    icon={<Activity className="w-3.5 h-3.5 text-orange-500 shrink-0" />}
                  />
                  <SettingToggleRow
                    testId="settings-confirm-clear-toggle"
                    label="清空当前页前二次点击确认"
                    description="防止误触垃圾桶按钮瞬间清空全部手写内容"
                    checked={confirmBeforeClear}
                    onChange={setConfirmBeforeClear}
                    icon={<ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />}
                  />
                </div>
              </section>
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/40 shrink-0">
              <button
                type="button"
                data-testid="settings-reset-defaults"
                onClick={() => {
                  resetPreferencesToDefaults();
                  setTracePlaybackSpeed(1);
                  setTraceOpacity(88);
                  setDeviationThresholdPx(18);
                  setResetDone(true);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200 transition-colors"
              >
                {resetDone ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span className="text-emerald-600 dark:text-emerald-400">
                      已恢复默认画布偏好
                    </span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>恢复画布默认偏好</span>
                  </>
                )}
              </button>

              <div className="flex items-center gap-3">
                <span className="text-[11px] text-zinc-400 tabular-nums">
                  {folders.length} 文件夹 · {pages.length} 页笔记
                </span>
                <button
                  type="button"
                  data-testid="settings-canvas-done"
                  onClick={closeSettings}
                  className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 text-xs font-semibold transition-colors"
                >
                  完成
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SettingToggleRow({
  testId,
  label,
  description,
  checked,
  onChange,
  icon,
}: {
  readonly testId: string;
  readonly label: string;
  readonly description?: string;
  readonly checked: boolean;
  readonly onChange: (next: boolean) => void;
  readonly icon?: React.ReactNode;
}) {
  return (
    <label className="flex items-start justify-between gap-2.5 cursor-pointer select-none">
      <div className="min-w-0">
        <div className="flex items-center gap-1 text-xs font-medium text-zinc-700 dark:text-zinc-200">
          {icon}
          <span>{label}</span>
        </div>
        {description && (
          <p className="text-[10px] leading-snug text-zinc-400 dark:text-zinc-500 mt-0.5">
            {description}
          </p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        data-testid={testId}
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`mt-0.5 w-8 h-4.5 rounded-full p-0.5 transition-colors shrink-0 ${
          checked ? 'bg-indigo-600' : 'bg-zinc-300 dark:bg-zinc-700'
        }`}
      >
        <span
          className={`block w-3.5 h-3.5 rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-3.5' : 'translate-x-0'
          }`}
        />
      </button>
    </label>
  );
}

function SettingSliderRow({
  testId,
  label,
  valueText,
  min,
  max,
  step,
  value,
  onChange,
}: {
  readonly testId: string;
  readonly label: string;
  readonly valueText: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  readonly onChange: (val: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-zinc-600 dark:text-zinc-300">{label}</span>
        <span className="font-mono tabular-nums font-semibold text-zinc-700 dark:text-zinc-200">
          {valueText}
        </span>
      </div>
      <input
        type="range"
        data-testid={testId}
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="tracemind-slider w-full bg-zinc-200 text-indigo-600 dark:bg-zinc-700 dark:text-indigo-400"
      />
    </div>
  );
}
