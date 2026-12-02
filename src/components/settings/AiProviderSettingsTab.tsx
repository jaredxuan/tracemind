import { useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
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
} from '../../core/ai/index.ts';
import { useAiTraceStore } from '../../store/useAiTraceStore.ts';
import { SettingToggleRow } from './SettingsControls.tsx';

type ConnectivityTestState =
  | { readonly status: 'idle' }
  | { readonly status: 'testing' }
  | { readonly status: 'success'; readonly message: string }
  | { readonly status: 'error'; readonly message: string };

export interface AiProviderSettingsTabProps {
  readonly initialProvider: AiProviderId;
  readonly activePageId: string;
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly baselineStrokeIds: readonly string[];
  readonly onClose: () => void;
}

export function AiProviderSettingsTab({
  initialProvider,
  activePageId,
  pageWidth,
  pageHeight,
  baselineStrokeIds,
  onClose,
}: AiProviderSettingsTabProps) {
  const providersList = useAiTraceStore((s) => s.providersList);
  const providerConfigs = useAiTraceStore((s) => s.providerConfigs);
  const rememberApiKeys = useAiTraceStore((s) => s.rememberApiKeys);
  const saveProviderSettings = useAiTraceStore((s) => s.saveProviderSettings);
  const removeStoredApiKey = useAiTraceStore((s) => s.removeStoredApiKey);
  const setRememberApiKeys = useAiTraceStore((s) => s.setRememberApiKeys);
  const clearAllKeys = useAiTraceStore((s) => s.clearAllKeys);
  const removeCustomProvider = useAiTraceStore((s) => s.removeCustomProvider);
  const loadDemoTrace = useAiTraceStore((s) => s.loadDemoTrace);

  const initialConfig =
    providerConfigs[initialProvider] ?? loadProviderConfig(initialProvider);

  const [selectedProvider, setSelectedProvider] = useState<AiProviderId>(initialProvider);
  const [isCreatingCustom, setIsCreatingCustom] = useState(false);
  const [customNameInput, setCustomNameInput] = useState(
    initialConfig.descriptor.isCustom ? initialConfig.descriptor.name : '',
  );
  const [customProtocolInput, setCustomProtocolInput] = useState<AiProtocol>(
    initialConfig.descriptor.protocol,
  );
  const [apiKeyInput, setApiKeyInput] = useState(initialConfig.apiKey);
  const [modelInput, setModelInput] = useState(initialConfig.model);
  const [endpointInput, setEndpointInput] = useState(
    initialConfig.endpoint || initialConfig.descriptor.defaultEndpoint,
  );
  const [supportsVisionInput, setSupportsVisionInput] = useState(
    initialConfig.supportsVision,
  );
  const [showKey, setShowKey] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [endpointError, setEndpointError] = useState<string | null>(null);
  const [connectivityTest, setConnectivityTest] = useState<ConnectivityTestState>({
    status: 'idle',
  });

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

  const handleSaveAi = (event: FormEvent) => {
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

  const handleClearAllKeys = () => {
    clearAllKeys();
    setApiKeyInput('');
    setValidationError(null);
    setConnectivityTest({
      status: 'success',
      message: '已安全清除浏览器中保存的全部 API Key。',
    });
  };

  const handleDeleteCustom = () => {
    if (!descriptor.isCustom) return;
    removeCustomProvider(descriptor.id);
    hydrateFormForProvider('gemini');
  };

  return (
    <div
      role="tabpanel"
      data-testid="settings-panel-ai"
      className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden"
    >
      {/* Left Provider Sidebar */}
      <aside className="sm:w-52 border-b sm:border-b-0 sm:border-r tm-divider p-3.5 flex flex-col gap-2 shrink-0">
        <div className="text-[11px] font-medium tracking-wider uppercase tm-subtle px-1">
          服务商 ({providersList.length})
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
                    ? 'tm-pill-active'
                    : 'tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-[var(--tm-ink)]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      configured
                        ? isSelected
                          ? 'bg-current opacity-85'
                          : 'bg-[var(--tm-studio)]'
                        : 'bg-current opacity-25'
                    }`}
                  />
                  <span className="font-medium truncate">{item.shortName}</span>
                </div>
                <span className="text-[10px] opacity-65 whitespace-nowrap shrink-0">
                  {vision ? '识图' : '文本'}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          data-testid="add-custom-provider-button"
          onClick={startCreatingCustom}
          className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-xs font-medium transition-colors shrink-0 ${
            isCreatingCustom
              ? 'tm-pill-active'
              : 'bg-[var(--tm-surface-subtle)] tm-muted hover:bg-[var(--tm-border)] hover:text-[var(--tm-ink)]'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>自定义接口</span>
        </button>
      </aside>

      {/* Right AI Form */}
      <form
        onSubmit={handleSaveAi}
        noValidate
        className="flex-1 min-h-0 overflow-y-auto p-6 space-y-4"
      >
        {isCustomMode ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-4 border-b tm-divider">
            <div>
              <label
                htmlFor="custom-provider-name"
                className="block text-[11px] font-medium tm-muted mb-1"
              >
                服务商名称
              </label>
              <input
                id="custom-provider-name"
                data-testid="custom-provider-name"
                type="text"
                value={customNameInput}
                onChange={(e) => setCustomNameInput(e.target.value)}
                placeholder="如：硅基流动 / 本地网关"
                className="w-full px-2.5 py-1.5 rounded-lg border tm-divider bg-[var(--tm-surface-subtle)] text-xs outline-none focus:border-[var(--tm-border-strong)]"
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
                className="w-full px-2.5 py-1.5 rounded-lg border tm-divider bg-[var(--tm-surface-subtle)] text-xs outline-none focus:border-[var(--tm-border-strong)]"
              >
                <option value="openai-compatible">OpenAI 兼容 (/chat/completions)</option>
                <option value="gemini-native">Google Gemini 原生协议</option>
              </select>
            </div>
          </div>
        ) : (
          <div className="flex items-baseline justify-between gap-2 pb-1">
            <div className="text-sm font-medium">{descriptor.name}</div>
            <span className="text-[11px] tm-subtle truncate">{descriptor.description}</span>
          </div>
        )}

        {effectiveProtocol === 'openai-compatible' && (
          <div
            data-testid="deepseek-vision-warning"
            className={`flex items-center gap-2 rounded-lg px-3 py-2 text-[11px] ${
              supportsVisionInput
                ? 'tm-studio-badge'
                : 'bg-amber-500/10 text-amber-800 dark:text-amber-300'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {supportsVisionInput
                ? '多模态识图已启用，扫描时将附带 10×10 网格画布图像。'
                : '纯文本模式：仅发送笔迹几何坐标，不含截图视觉识别。'}
            </span>
          </div>
        )}

        {/* Base URL / Endpoint */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="ai-endpoint-input"
              className="inline-flex items-center gap-1.5 text-xs font-medium tm-muted"
            >
              <Globe className="w-3.5 h-3.5 tm-subtle" />
              <span>请求端点</span>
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
                className="inline-flex items-center gap-1 text-[11px] tm-subtle hover:text-[var(--tm-ink)] transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>默认</span>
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
            className={`w-full px-3 py-2 rounded-xl border text-xs font-mono outline-none transition-colors bg-[var(--tm-surface-subtle)] ${
              endpointError
                ? 'border-rose-500'
                : 'tm-divider focus:border-[var(--tm-border-strong)]'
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
            className="block text-xs font-medium tm-muted mb-1.5"
          >
            {effectiveShortName} API Key
            {!descriptor.requiresApiKey && (
              <span className="ml-1.5 text-[11px] font-normal tm-subtle">
                (本地可留空)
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
              className={`w-full pr-10 pl-3 py-2 rounded-xl border text-xs font-mono outline-none transition-colors bg-[var(--tm-surface-subtle)] ${
                validationError
                  ? 'border-rose-500'
                  : 'tm-divider focus:border-[var(--tm-border-strong)]'
              }`}
            />
            <button
              type="button"
              aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
              onClick={() => setShowKey((prev) => !prev)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 tm-subtle hover:text-[var(--tm-ink)]"
            >
              {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>

          {validationError && (
            <p
              data-testid="api-key-error"
              role="alert"
              className="mt-1.5 text-[11px] font-medium text-rose-600 dark:text-rose-400"
            >
              {validationError}
            </p>
          )}
        </div>

        {/* Model ID */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="ai-model-input"
              className="inline-flex items-center gap-1.5 text-xs font-medium tm-muted"
            >
              <Cpu className="w-3.5 h-3.5 tm-subtle" />
              <span>模型名称</span>
            </label>
            {!isCreatingCustom && descriptor.defaultModel && (
              <button
                type="button"
                onClick={() => {
                  setModelInput(descriptor.defaultModel);
                  setSupportsVisionInput(descriptor.defaultSupportsVision);
                  setConnectivityTest({ status: 'idle' });
                }}
                className="inline-flex items-center gap-1 text-[11px] tm-subtle hover:text-[var(--tm-ink)] transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>默认</span>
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
            className="w-full px-3 py-2 rounded-xl border tm-divider bg-[var(--tm-surface-subtle)] text-xs font-mono outline-none focus:border-[var(--tm-border-strong)]"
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
                    className={`px-2.5 py-1 rounded-full text-[10px] font-mono transition-colors ${
                      active
                        ? 'tm-pill-active'
                        : 'bg-[var(--tm-surface-subtle)] tm-muted hover:bg-[var(--tm-border)] hover:text-[var(--tm-ink)]'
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
          <label className="flex items-center gap-2 cursor-pointer select-none text-xs tm-muted">
            <input
              type="checkbox"
              data-testid="api-vision-toggle"
              checked={supportsVisionInput}
              onChange={(e) => setSupportsVisionInput(e.target.checked)}
              className="w-4 h-4 rounded accent-[var(--tm-accent)]"
            />
            <span>支持图像输入 (Vision)</span>
          </label>
        )}

        {/* Connectivity Test Result Banner */}
        {connectivityTest.status !== 'idle' && (
          <div
            data-testid="api-connection-test-result"
            className={`flex items-start gap-2 rounded-xl px-3 py-2 text-[11px] font-medium ${
              connectivityTest.status === 'testing'
                ? 'bg-[var(--tm-surface-subtle)] tm-muted'
                : connectivityTest.status === 'success'
                  ? 'tm-studio-badge'
                  : 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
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
                ? '正在探测连通性…'
                : connectivityTest.message}
            </span>
          </div>
        )}

        {/* Quiet Local Key Retention & Demo Controls */}
        <div className="pt-3 border-t tm-divider space-y-2.5 text-[11px] tm-muted">
          <div className="flex items-start gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--tm-studio)] shrink-0 mt-0.5" />
            <div className="flex-1 space-y-2">
              <SettingToggleRow
                testId="settings-remember-keys"
                label="在本地记住 API Key"
                description="默认仅当前标签页 sessionStorage 有效"
                checked={rememberApiKeys}
                onChange={setRememberApiKeys}
              />

              <div className="flex flex-wrap items-center gap-4 pt-0.5">
                <button
                  type="button"
                  data-testid="load-demo-trace"
                  onClick={() =>
                    loadDemoTrace({
                      pageId: activePageId,
                      width: pageWidth,
                      height: pageHeight,
                      baselineStrokeIds,
                    })
                  }
                  className="inline-flex items-center gap-1 text-[var(--tm-studio)] hover:opacity-80 font-medium transition-opacity"
                >
                  <Play className="w-3 h-3" />
                  <span>加载离线演示</span>
                </button>

                <button
                  type="button"
                  data-testid="api-key-clear-all"
                  onClick={handleClearAllKeys}
                  className="inline-flex items-center gap-1 text-rose-600 hover:opacity-80 dark:text-rose-400 font-medium transition-opacity"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>清空全部密钥</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t tm-divider">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="api-key-clear"
              onClick={handleClearKey}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-600 hover:bg-rose-500/10 dark:text-rose-400 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>清除 Key</span>
            </button>

            {!isCreatingCustom && descriptor.isCustom && (
              <button
                type="button"
                data-testid="delete-custom-provider"
                onClick={handleDeleteCustom}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium tm-muted hover:bg-[var(--tm-surface-subtle)] hover:text-rose-600 transition-colors"
              >
                <span>删除接口</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="api-connection-test"
              disabled={connectivityTest.status === 'testing'}
              onClick={() => void handleTestConnectivity()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--tm-surface-subtle)] hover:bg-[var(--tm-border)] text-xs font-medium disabled:opacity-50 transition-colors"
            >
              {connectivityTest.status === 'testing' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Activity className="w-3.5 h-3.5 text-[var(--tm-studio)]" />
              )}
              <span>测试连通</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-full text-xs font-medium tm-muted hover:bg-[var(--tm-surface-subtle)] transition-colors"
            >
              取消
            </button>

            <button
              type="submit"
              data-testid="api-key-save"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full tm-pill-active text-xs font-medium hover:opacity-90 transition-opacity"
            >
              <Check className="w-3.5 h-3.5" />
              <span>保存并启用 {effectiveShortName}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
