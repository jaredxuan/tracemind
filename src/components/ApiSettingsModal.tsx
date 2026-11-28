import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_DEEPSEEK_ENDPOINT,
  inferModelSupportsVision,
  loadProviderConfig,
  resolveProviderDescriptor,
  validateApiKeyForProvider,
  validateEndpointUrl,
  type AiProtocol,
  type AiProviderId,
} from '../core/ai/index.ts';
import { useAiTraceStore } from '../store/useAiTraceStore.ts';
import { useCanvasStore } from '../store/useCanvasStore.ts';

export function ApiSettingsModal() {
  const isOpen = useAiTraceStore((s) => s.isSettingsOpen);
  const settingsTargetProvider = useAiTraceStore((s) => s.settingsTargetProvider);
  const activeProvider = useAiTraceStore((s) => s.activeProvider);
  const providersList = useAiTraceStore((s) => s.providersList);
  const closeSettings = useAiTraceStore((s) => s.closeSettings);
  const saveProviderSettings = useAiTraceStore((s) => s.saveProviderSettings);
  const removeStoredApiKey = useAiTraceStore((s) => s.removeStoredApiKey);
  const removeCustomProvider = useAiTraceStore((s) => s.removeCustomProvider);
  const loadDemoTrace = useAiTraceStore((s) => s.loadDemoTrace);
  const activePageId = useCanvasStore((s) => s.activePageId);
  const viewportSize = useCanvasStore((s) => s.viewportSize);
  const strokes = useCanvasStore((s) => s.strokes);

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

  const hydrateFormForProvider = (provider: AiProviderId) => {
    const cfg = loadProviderConfig(provider);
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
  };

  useEffect(() => {
    if (!isOpen) return;
    hydrateFormForProvider(settingsTargetProvider ?? activeProvider);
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

  if (!isOpen) {
    return null;
  }

  const descriptor = resolveProviderDescriptor(selectedProvider);
  const isCustomMode = isCreatingCustom || Boolean(descriptor.isCustom);
  const effectiveProtocol: AiProtocol = isCustomMode
    ? customProtocolInput
    : descriptor.protocol;
  const effectiveShortName = isCustomMode
    ? customNameInput.trim() || '自定义'
    : descriptor.shortName;

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();

    let resolvedEndpoint = endpointInput.trim();
    if (effectiveProtocol === 'openai-compatible' || isCustomMode) {
      const urlCheck = validateEndpointUrl(resolvedEndpoint, effectiveProtocol);
      if (!urlCheck.valid) {
        setEndpointError(urlCheck.error ?? '请求地址格式无效');
        return;
      }
      resolvedEndpoint = urlCheck.normalizedEndpoint;
    }

    const keyCheck = validateApiKeyForProvider(
      isCreatingCustom ? 'custom-new' : selectedProvider,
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
        provider: selectedProvider,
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
      setValidationError(error instanceof Error ? error.message : '保存设置失败');
    }
  };

  const handleClearKey = () => {
    if (!isCreatingCustom) {
      removeStoredApiKey(selectedProvider);
    }
    setApiKeyInput('');
    setValidationError(null);
  };

  const handleDeleteCustom = () => {
    if (!descriptor.isCustom) return;
    removeCustomProvider(descriptor.id);
    hydrateFormForProvider('gemini');
  };

  return (
    <div
      data-testid="api-settings-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="api-settings-title"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          closeSettings();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-3 sm:p-4"
    >
      <div className="w-full max-w-3xl rounded-2xl border border-zinc-200/90 bg-white text-zinc-800 shadow-2xl dark:border-zinc-700/80 dark:bg-zinc-900 dark:text-zinc-100 max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-200/80 dark:border-zinc-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 id="api-settings-title" className="text-sm font-semibold">
                AI 模型服务商与接口设置
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                支持 Gemini、硅基流动、智谱 GLM、通义千问、OpenAI、OpenRouter、Kimi、Ollama 本地及任意自定义端点
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="api-settings-close"
            aria-label="关闭设置"
            onClick={closeSettings}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Two-Pane Body */}
        <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
          {/* Left Provider Sidebar */}
          <aside className="sm:w-56 border-b sm:border-b-0 sm:border-r border-zinc-200/80 dark:border-zinc-800 p-3 flex flex-col gap-2 bg-zinc-50/70 dark:bg-zinc-950/35 shrink-0">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 px-1">
              选择服务商 ({providersList.length})
            </div>

            <div
              role="radiogroup"
              aria-label="模型服务商选择"
              className="flex sm:flex-col gap-1 overflow-x-auto sm:overflow-y-auto sm:flex-1 pb-1 sm:pb-0"
            >
              {providersList.map((item) => {
                const isSelected = !isCreatingCustom && selectedProvider === item.id;
                const cfg = loadProviderConfig(item.id);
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
                          cfg.isConfigured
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
                          : cfg.supportsVision
                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                            : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {cfg.supportsVision ? '识图' : '纯文本'}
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

          {/* Right Config Form */}
          <form
            onSubmit={handleSave}
            noValidate
            className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4"
          >
            {/* Active Provider Description / Custom Identity */}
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
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
                  >
                    <option value="openai-compatible">OpenAI 兼容 (/chat/completions)</option>
                    <option value="gemini-native">Google Gemini 原生协议</option>
                  </select>
                </div>
              </div>
            ) : (
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {descriptor.name}
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                    {descriptor.description}
                  </p>
                </div>
              </div>
            )}

            {/* Vision Warning / Capability Notice */}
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
                      已开启 <strong>多模态识图模式</strong>：扫描时将直接发送 10×10 标尺图像给模型（请确认所选模型支持 <code className="font-mono">image_url</code> 图像输入，如 <code className="font-mono">Qwen2.5-VL</code> / <code className="font-mono">glm-4v</code> / <code className="font-mono">gpt-4o</code>）。
                    </span>
                  ) : (
                    <span>
                      <strong>纯文本模型提醒：</strong>当前配置（如 <code className="font-mono">deepseek-chat</code>）为纯文本推理，<strong>无法真正看懂复杂图画或草图</strong>（仅发送笔画坐标摘要）。如需识图解题或标注苹果等草图，请切换为 <strong>Google Gemini</strong>、<strong>硅基流动 (Qwen2.5-VL)</strong>、<strong>智谱 GLM-4V</strong> 或勾选下方识图开关。
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Endpoint URL Input (OpenAI-compatible & Custom) */}
            {(effectiveProtocol === 'openai-compatible' || isCustomMode) && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="ai-endpoint-input"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    <Globe className="w-3.5 h-3.5 text-zinc-400" />
                    <span>请求地址（Endpoint / Base URL）</span>
                  </label>
                  {!isCreatingCustom && (
                    <button
                      type="button"
                      onClick={() => {
                        setEndpointInput(
                          descriptor.defaultEndpoint || DEFAULT_DEEPSEEK_ENDPOINT,
                        );
                        setEndpointError(null);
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
            )}

            {/* API Key Input */}
            <div>
              <label
                htmlFor="ai-api-key-input"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
              >
                {effectiveShortName} API Key
                {!descriptor.requiresApiKey && !isCreatingCustom && (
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

            {/* Model ID + Quick Suggested Model Chips */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="ai-model-input"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  <Cpu className="w-3.5 h-3.5 text-zinc-400" />
                  <span>推理模型（可自由填写任意模型 ID）</span>
                </label>
                {!isCreatingCustom && descriptor.defaultModel && (
                  <button
                    type="button"
                    onClick={() => {
                      setModelInput(descriptor.defaultModel);
                      setSupportsVisionInput(descriptor.defaultSupportsVision);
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
                onChange={(e) => setModelInput(e.target.value)}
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

            {/* Vision Capability Toggle */}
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

            {/* Local Storage Security & Offline Demo Notice */}
            <div className="flex items-start gap-2 rounded-xl bg-zinc-100/80 dark:bg-zinc-800/60 p-3 text-[11px] text-zinc-600 dark:text-zinc-400">
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <p className="leading-relaxed">
                  所有 Key 与自定义端点均仅存储在当前浏览器的 <code className="font-mono">localStorage</code> 中，请求由浏览器直连对应服务商，绝不经过第三方服务器。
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

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeSettings}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800 transition-colors"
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
      </div>
    </div>
  );
}
