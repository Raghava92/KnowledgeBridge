import { ModelHealthTag } from './ModelHealthTag';
import { EditBadge } from '../../components/ui/EditBadge';
import { Presence } from '../../motion/Presence';
import { DemoModelsPage } from './DemoModelsPage';
import { DefaultModelSettings } from './DefaultModelSettings';
import { ModelTrash } from './ModelTrash';
import { usePageAction } from '../search/usePageAction';
import { LocalModelFiles } from './LocalModelFiles';
import { ModelStartDialog } from './ModelStartDialog';
import type { ModelPreset } from '../../domain/modelPresets';
import { ModelPricingFields, pricingDraft, pricingInput } from './ModelPricingFields';
import type { PricingDraft } from './ModelPricingFields';
import { pricingLabel } from '../../domain/modelPricing';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  TextNumberListLtr20Regular,
  ArrowUndo20Regular,
  Copy20Regular,
  Edit20Regular,
  Delete20Regular,
  Add20Regular,
  ArrowClockwise20Regular,
  Star20Regular,
} from '../../components/ui/appIcons';
import { modelProtocolSchema, modelWriteSchema } from '../../services/modelAdminService';
import type { ManagedModel, ModelWrite } from '../../services/modelAdminService';
import { normalizeServiceError, ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { PageHeader } from '../../components/ui/PageHeader';
import { SearchField } from '../../components/ui/SearchField';
import { Select } from '../../components/ui/Select';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Switch } from '../../components/ui/Switch';
import { LoadingState } from '../../components/ui/Feedback';
import { matchesSearch } from '../../domain/search';
import { ItemIcon } from '../../components/ui/ItemIcon';
import { LookDialog } from '../../components/ui/LookDialog';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import { PasswordInput } from '../../components/ui/PasswordInput';
import { ActionConfirmDialog } from '../../components/ui/ActionConfirmDialog';

type Draft = {
  provider: 'openrouter' | 'huggingface' | 'ollama' | 'openai' | 'anthropic' | 'gemini' | 'other';
  name: string;
  providerModel: string;
  hosting: ModelWrite['hosting'];
  protocol: ModelWrite['protocol'];
  purpose: 'generation' | 'embedding';
  authentication: 'none' | 'api-key';
  endpoint: string;
  deploymentRef: string;
  adapterId: string;
  temperature: string;
  maxOutputTokens: string;
  contextWindow: string;
  topP: string;
  timeoutSeconds: string;
  enabled: boolean;
  availableToUsers: boolean;
  streaming: boolean;
  structuredOutput: boolean;
  pricing: PricingDraft;
};
const initial: Draft = {
  provider: 'openrouter',
  name: '',
  providerModel: '',
  hosting: 'api',
  protocol: 'openai-compatible',
  purpose: 'generation',
  authentication: 'api-key',
  endpoint: '',
  deploymentRef: '',
  adapterId: '',
  temperature: '0.3',
  maxOutputTokens: '4096',
  contextWindow: '',
  topP: '',
  timeoutSeconds: '60',
  enabled: true,
  availableToUsers: true,
  streaming: false,
  structuredOutput: false,
  pricing: pricingDraft(),
};
// Backend mode: hosted providers and the connection format / base URL each one needs.
const apiProviders = {
  openrouter: {
    label: 'OpenRouter API',
    endpoint: 'https://openrouter.ai/api/v1',
    protocol: 'openai-compatible',
  },
  openai: {
    label: 'OpenAI API',
    endpoint: 'https://api.openai.com/v1',
    protocol: 'openai-compatible',
  },
  anthropic: {
    label: 'Anthropic (Claude) API',
    endpoint: 'https://api.anthropic.com',
    protocol: 'anthropic',
  },
  gemini: {
    label: 'Google Gemini API',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai',
    protocol: 'gemini',
  },
  huggingface: {
    label: 'Hugging Face API',
    endpoint: 'https://router.huggingface.co/v1',
    protocol: 'openai-compatible',
  },
  other: {
    label: 'Custom (your own or a company API)',
    endpoint: '',
    protocol: 'openai-compatible',
  },
} as const;
type ApiProvider = keyof typeof apiProviders;
const isApiProvider = (value: string): value is ApiProvider => value in apiProviders;
const formats = [
  { value: 'openai-compatible', label: 'Chat completions compatible' },
  { value: 'anthropic', label: 'Messages API' },
  { value: 'gemini', label: 'Generate content API' },
  { value: 'ollama', label: 'Ollama API' },
  { value: 'custom', label: 'Registered backend adapter' },
];
const number = (value: string) => (value.trim() ? Number(value) : NaN);
/** A display name from the model ID when none is typed: "anthropic/claude-haiku-5.5" becomes "Claude-haiku-5.5". */
const autoName = (id: string) => {
  const last = id.trim().split('/').filter(Boolean).at(-1) ?? '';
  return last ? last.charAt(0).toUpperCase() + last.slice(1) : '';
};
/** The masked hint of a model's saved key ("•••• 3f9a"), or '' when it has none. */
const savedKey = (models: readonly ManagedModel[] | undefined, id: string) => {
  const record = models?.find((model) => model.id === id);
  return record?.credentialConfigured ? (record.keyHint ?? '••••') : '';
};
const optionalNumber = (value: string) => (value.trim() ? Number(value) : undefined);
/** The form as a preset starts it: the provider and connection format are chosen; name, model ID and address stay empty. */
const fromPreset = (preset: ModelPreset): Partial<Draft> => ({
  provider: preset.provider,
  hosting: preset.hosting,
  protocol: preset.protocol,
  endpoint: '',
  purpose: 'generation',
  providerModel: '',
  name: '',
  authentication: preset.key ? 'api-key' : 'none',
  streaming: false,
});

export function ModelsPage() {
  // A backend that implements the full registry (enable/disable and a default-model policy) gets the management page;
  // adapters with only list/save/test keep the single configured model view.
  const { mode, modelAdmin } = useServices();
  const fullRegistry = Boolean(modelAdmin?.setEnabled && modelAdmin.getDefaultPolicy);
  return mode === 'backend' && !fullRegistry ? <DemoModelsPage /> : <ManagedModelsPage />;
}

function ManagedModelsPage() {
  const { user } = useSession();
  const { modelAdmin, mode } = useServices();
  const client = useQueryClient();
  const [editor, setEditor] = useState<{ id?: string } | null>(null);
  const [starting, setStarting] = useState(false);
  const [preset, setPreset] = useState<ModelPreset | null>(null);
  const [draft, setDraft] = useState<Draft>(initial);
  const [section, setSection] = useState<'models' | 'trash'>('models');
  const [defaultsOpen, setDefaultsOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [freeOnly, setFreeOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(50);
  const [removing, setRemoving] = useState<string | null>(null);
  const [positioning, setPositioning] = useState<string | null>(null);
  const toggling = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [validation, setValidation] = useState('');
  const [failure, setFailure] = useState<ServiceError | null>(null);
  const [message, setMessage] = useState('');
  const [, setPositions] = useState<Record<string, string>>({});
  const [styling, setStyling] = useState<ManagedModel | null>(null);
  const [iconDraft, setIconDraft] = useState({ value: '', saved: '' });
  const [pickingIcon, setPickingIcon] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const live = useRef(true);
  const writing = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const catalog = useQuery<ManagedModel[], ServiceError>({
    queryKey: ['model-admin', user?.id],
    queryFn: ({ signal }) => (modelAdmin ? modelAdmin.list(signal) : Promise.resolve([])),
    enabled: Boolean(modelAdmin && user?.role === 'ADMIN'),
  });
  const health = useQuery({
    queryKey: ['model-health', user?.id],
    queryFn: ({ signal }) =>
      modelAdmin?.modelHealth ? modelAdmin.modelHealth(signal) : Promise.resolve([]),
    enabled: Boolean(modelAdmin?.modelHealth && user?.role === 'ADMIN'),
    refetchInterval: 60_000,
  });
  const proposedLocalBase = draft.endpoint.replace(/\/v1$/, '');
  const localBase = ['http://127.0.0.1:11434', 'http://127.0.0.1:11435'].includes(proposedLocalBase)
    ? proposedLocalBase
    : '';
  const discovered = useQuery<string[], ServiceError>({
    queryKey: ['local-model-catalog', user?.id, localBase],
    enabled: false,
    retry: false,
    queryFn: ({ signal }) =>
      modelAdmin?.discoverLocal && localBase
        ? modelAdmin.discoverLocal(localBase, signal)
        : Promise.reject(
            new ServiceError('unavailable', 'Local model discovery is not connected.'),
          ),
  });
  function connection(value: string) {
    const local = value === 'ollama' || value === 'hf-local';
    const key = value === 'hf-api' ? 'huggingface' : value;
    if (!local && !isApiProvider(key)) return;
    const preset = local ? null : apiProviders[key as ApiProvider];
    const provider = (
      local ? (value === 'hf-local' ? 'huggingface' : 'ollama') : key
    ) as Draft['provider'];
    setDraft((current) => ({
      ...current,
      provider,
      hosting: local ? 'local' : 'api',
      purpose: local ? current.purpose : 'generation',
      protocol: local
        ? current.purpose === 'embedding'
          ? 'ollama'
          : 'openai-compatible'
        : preset!.protocol,
      authentication: local ? 'none' : 'api-key',
      endpoint: local
        ? current.purpose === 'embedding'
          ? 'http://127.0.0.1:11434'
          : 'http://127.0.0.1:11434/v1'
        : preset!.endpoint,
      providerModel: value === 'hf-local' ? 'hf.co/' : '',
      deploymentRef: '',
      adapterId: '',
      streaming: false,
      structuredOutput: true,
    }));
  }
  const orderSignature = JSON.stringify((catalog.data ?? []).map((model) => model.id));
  useEffect(() => {
    const ids: string[] = JSON.parse(orderSignature);
    setPositions(Object.fromEntries(ids.map((id, index) => [id, String(index + 1)])));
  }, [orderSignature]);
  usePageAction(
    user?.role === 'ADMIN' && modelAdmin && !busy
      ? {
          add: () => {
            setSection('models');
            setStarting(true);
          },
          defaults: () => setDefaultsOpen(true),
          ...(modelAdmin.listTrash ? { trash: () => setSection('trash') } : {}),
        }
      : {},
  );
  if (user?.role !== 'ADMIN')
    return <p role="alert">Model management is available to administrators.</p>;
  if (!modelAdmin)
    return (
      <div className="page-stack models-page">
        <PageHeader title="AI models" />
        <p className="muted">Model administration is not available in this workspace.</p>
      </div>
    );
  const service = modelAdmin;
  function open(record?: ManagedModel, chosen: ModelPreset | null = null) {
    if (writing.current) return;
    setFailure(null);
    setValidation('');
    setMessage('');
    setRemoving(null);
    setStarting(false);
    setPreset(record ? null : chosen);
    setEditor(record ? { id: record.id } : {});
    setIconDraft({ value: record?.icon ?? '', saved: record?.icon ?? '' });
    setDraft(
      record
        ? {
            provider:
              record.provider ??
              (record.hosting === 'local'
                ? 'ollama'
                : record.endpoint === 'https://router.huggingface.co/v1'
                  ? 'huggingface'
                  : 'openrouter'),
            name: record.name,
            providerModel: record.providerModel,
            hosting: record.hosting,
            protocol: record.protocol,
            purpose: record.purpose ?? 'generation',
            authentication:
              record.authentication ?? (record.hosting === 'api' ? 'api-key' : 'none'),
            endpoint: record.endpoint ?? '',
            deploymentRef: record.deploymentRef ?? '',
            adapterId: record.adapterId ?? '',
            temperature: String(record.temperature),
            maxOutputTokens: String(record.maxOutputTokens),
            contextWindow: record.contextWindow === undefined ? '' : String(record.contextWindow),
            topP: record.topP === undefined ? '' : String(record.topP),
            timeoutSeconds: String(record.timeoutSeconds ?? 60),
            streaming: record.streaming ?? false,
            structuredOutput: mode === 'backend' ? true : (record.structuredOutput ?? false),
            enabled: record.enabled,
            availableToUsers: record.availableToUsers,
            pricing: pricingDraft(record.pricing),
          }
        : {
            ...initial,
            ...(mode === 'backend' ? { endpoint: '', structuredOutput: true } : {}),
            ...(chosen ? fromPreset(chosen) : {}),
          },
    );
  }
  /** A new model that answers its test becomes the default when none is chosen yet, so it answers questions at once. */
  async function adoptAsDefault(id: string) {
    if (!service.getDefaultPolicy || !service.setDefaultPolicy) return false;
    try {
      const policy = await service.getDefaultPolicy();
      if (policy.modelId) return false;
      await service.setDefaultPolicy({ ...policy, modelId: id });
      await client.invalidateQueries({ queryKey: ['default-model-policy'] });
      return true;
    } catch {
      return false;
    }
  }
  function closeEditor() {
    if (writing.current) return;
    form.current?.reset();
    setEditor(null);
    setValidation('');
    setFailure(null);
  }
  function duplicate(record: ManagedModel) {
    if (writing.current) return;
    open(record);
    setEditor({});
    setDraft((value) => ({
      ...value,
      name: record.name.slice(0, 113) + ' (copy)',
      enabled: false,
    }));
  }
  /** Moves a model to the typed menu position (the others shift) and saves at once; an unchanged or invalid number reverts. */
  const place = (id: string) => (catalog.data ?? []).findIndex((model) => model.id === id) + 1;
  function moveTo(id: string, raw: string) {
    const ids = (catalog.data ?? []).map((model) => model.id);
    const from = ids.indexOf(id);
    const target = Number(raw);
    if (
      !service.reorder ||
      !Number.isInteger(target) ||
      target < 1 ||
      target > ids.length ||
      target === from + 1
    ) {
      setPositions((values) => ({ ...values, [id]: String(from + 1) }));
      return;
    }
    ids.splice(from, 1);
    ids.splice(target - 1, 0, id);
    void change(() => service.reorder!(ids), 'Model menu positions saved.');
  }
  async function change(operation: () => Promise<unknown>, success: string | (() => string) = '') {
    // A synchronous guard closes the interval before React commits the disabled controls.
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setFailure(null);
    setMessage('');
    try {
      await operation();
      await Promise.all([
        client.invalidateQueries({ queryKey: ['models'] }),
        client.invalidateQueries({ queryKey: ['model-admin', user?.id] }),
        client.invalidateQueries({ queryKey: ['retrieval-policy', user?.id] }),
      ]);
      if (live.current) {
        setEditor(null);
        setRemoving(null);
        setMessage(typeof success === 'function' ? success() : success);
      }
    } catch (error) {
      if (live.current) setFailure(new ServiceError(normalizeServiceError(error).code));
    } finally {
      writing.current = false;
      if (live.current) setBusy(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || writing.current) return;
    const secret = event.currentTarget.elements.namedItem('apiKey');
    const apiKey = secret instanceof HTMLInputElement ? secret.value.trim() : '';
    const parsed = modelWriteSchema.safeParse({
      ...draft,
      name: draft.name.trim() || autoName(draft.providerModel),
      pricing: pricingInput(draft.pricing),
      ...(editor.id ? { id: editor.id } : {}),
      endpoint: draft.endpoint.trim() || undefined,
      deploymentRef: draft.deploymentRef.trim() || undefined,
      adapterId: draft.adapterId.trim() || undefined,
      temperature: number(draft.temperature),
      maxOutputTokens: number(draft.maxOutputTokens),
      contextWindow: optionalNumber(draft.contextWindow),
      topP: optionalNumber(draft.topP),
      timeoutSeconds: number(draft.timeoutSeconds),
      ...(apiKey ? { apiKey } : {}),
    });
    if (!parsed.success) {
      setValidation(
        parsed.error.issues
          .map((issue) =>
            issue.path[0] === 'providerModel' && !draft.providerModel.trim()
              ? 'Enter the provider model identifier from your provider’s model list.'
              : issue.path[0] === 'name' && !draft.name.trim()
                ? 'Enter a display name.'
                : issue.path[0] === 'endpoint' && !draft.endpoint.trim()
                  ? 'Enter the service base URL from your provider.'
                  : issue.message,
          )
          .join(' '),
      );
      return;
    }
    if (secret instanceof HTMLInputElement) secret.value = '';
    setValidation('');
    // Credentials go directly to the service, never into component or query/mutation state.
    // The icon is kept apart from the model record, so it is saved right after the model (a new model needs its id first).
    const icon = iconDraft;
    const adding = !editor.id;
    // A saved, enabled model is tested at once, so the admin knows straight away that it answers.
    let outcome = 'Model configuration saved.';
    void change(
      async () => {
        const saved = await service.save(parsed.data);
        if (icon.value !== icon.saved && service.setIcon)
          await service.setIcon(saved.id, icon.value);
        if (service.test && parsed.data.enabled) {
          try {
            await service.test(saved.id);
            outcome =
              adding && (await adoptAsDefault(saved.id))
                ? 'Model saved and connected. It is now the default for answers, search and source checks.'
                : 'Model saved and connected: it is ready to answer.';
          } catch (error) {
            outcome =
              'Model saved, but the connection test failed (' +
              normalizeServiceError(error).code +
              '). Check the key, address and model ID.';
          }
        }
      },
      () => outcome,
    );
  }
  // Switching a model on or off flips its switch at once and saves in the background. Only that model waits; no other
  // control is disabled and the list is not refetched, so nothing else on the page redraws.
  async function setEnabled(record: ManagedModel, enabled: boolean) {
    if (toggling.current.has(record.id)) return;
    toggling.current.add(record.id);
    const key = ['model-admin', user?.id];
    const flip = (value: boolean) =>
      client.setQueryData<ManagedModel[]>(key, (list) =>
        list?.map((item) => (item.id === record.id ? { ...item, enabled: value } : item)),
      );
    setFailure(null);
    flip(enabled);
    try {
      await (service.setEnabled
        ? service.setEnabled(record.id, enabled)
        : // Older adapters retain all validated configuration instead of dropping optional parameters.
          service.save(modelWriteSchema.parse({ ...record, enabled })));
      await Promise.all([
        client.invalidateQueries({ queryKey: ['models'] }),
        client.invalidateQueries({ queryKey: ['retrieval-policy', user?.id] }),
      ]);
    } catch (error) {
      flip(!enabled);
      if (live.current) setFailure(new ServiceError(normalizeServiceError(error).code));
    } finally {
      toggling.current.delete(record.id);
    }
  }
  const filtered = catalog.data?.filter(
    (record) =>
      (!freeOnly || record.pricing?.mode === 'free') &&
      matchesSearch(record.name + ' ' + record.providerModel, filter),
  );
  return (
    <div className="page-stack models-page model-management">
      <PageHeader
        title="AI models"
        action={
          <div className="page-actions model-toolbar">
            <Button
              variant="ghost"
              aria-label="Refresh models"
              disabled={busy || catalog.isFetching}
              onClick={() => {
                void catalog.refetch();
              }}
            >
              <ArrowClockwise20Regular aria-hidden="true" />
              Refresh
            </Button>
            <Button disabled={busy} onClick={() => setStarting(true)}>
              <Add20Regular aria-hidden="true" />
              Add model
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setDefaultsOpen(true)}>
              <Star20Regular aria-hidden="true" />
              Defaults
            </Button>
            {service.listTrash &&
              (section === 'trash' ? (
                <Button variant="secondary" disabled={busy} onClick={() => setSection('models')}>
                  <ArrowUndo20Regular aria-hidden="true" />
                  Back to models
                </Button>
              ) : (
                <Button variant="secondary" disabled={busy} onClick={() => setSection('trash')}>
                  Trash
                </Button>
              ))}
          </div>
        }
      />
      {!editor && failure && <ServiceFailure error={failure} />}
      {message && <p role="status">{message}</p>}
      <ModelStartDialog
        open={starting}
        onClose={() => setStarting(false)}
        onPick={(chosen) => open(undefined, chosen)}
      />
      <Presence>
        {editor && (
          <Dialog
            key="model"
            open
            title={
              editor.id ? 'Edit model' : preset ? 'Add ' + preset.name + ' model' : 'Add model'
            }
            className="model-editor-dialog"
            sizeKey={editor.id ? 'edit-model' : 'add-model'}
            focusHeading
            resizable
            busy={busy}
            onClose={closeEditor}
          >
            <form ref={form} className="model-editor" onSubmit={save} noValidate>
              <div className="model-editor-fields" data-dialog-scroll>
                {!editor.id && draft.name.endsWith(' (copy)') && (
                  <p className="muted">
                    Copied configuration only. Re-enter credentials and review before enabling this
                    new instance.
                  </p>
                )}
                {!editor.id && preset && (
                  <p className="model-preset-note" role="note">
                    {preset.key ? (
                      <>
                        Enter the model ID and service base URL from your provider, paste your{' '}
                        {preset.key.label}, then select Save model.{' '}
                        <a
                          className="text-link"
                          href={preset.key.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Get a key
                        </a>
                      </>
                    ) : (
                      <>
                        Enter the model ID your server shows and its service base URL, then select
                        Save model. No key is needed.
                      </>
                    )}
                  </p>
                )}
                <fieldset disabled={busy} className="model-connection-fields model-step">
                  <legend className="sr-only">Model details</legend>
                  <div className="model-step-head">
                    <div>
                      <h3>Model</h3>
                      <p className="muted">What it is called and what it is used for.</p>
                    </div>
                    {service.setIcon && (
                      <button
                        type="button"
                        className="item-icon-button item-icon-labelled"
                        onClick={() => setPickingIcon(true)}
                      >
                        <span className="item-icon-frame">
                          <ItemIcon
                            icon={iconDraft.value}
                            name={draft.name || 'Model'}
                            clues={[draft.provider, draft.providerModel, draft.endpoint]}
                            size="large"
                          />
                          <EditBadge />
                        </span>
                        <span className="item-icon-label">Edit icon</span>
                      </button>
                    )}
                  </div>
                  <div className="model-parameters">
                    {mode === 'backend' && (
                      <Select
                        label="Model provider"
                        value={
                          draft.provider === 'huggingface'
                            ? draft.hosting === 'local'
                              ? 'hf-local'
                              : 'hf-api'
                            : draft.provider
                        }
                        options={[
                          ...Object.entries(apiProviders)
                            .filter(([key]) => key !== 'huggingface')
                            .map(([value, preset]) => ({ value, label: preset.label })),
                          { value: 'hf-api', label: apiProviders.huggingface.label },
                          { value: 'ollama', label: 'Ollama (local)' },
                          { value: 'hf-local', label: 'Hugging Face GGUF through Ollama' },
                        ]}
                        onChange={connection}
                      />
                    )}
                    <Select
                      label="Model purpose"
                      value={draft.purpose}
                      options={[
                        { value: 'generation', label: 'Answers and summaries' },
                        { value: 'embedding', label: 'Embeddings for retrieval' },
                      ]}
                      onChange={(value) => {
                        if (value === 'generation' || value === 'embedding')
                          setDraft((current) => ({
                            ...current,
                            purpose: value,
                            ...(value === 'embedding'
                              ? {
                                  provider:
                                    current.provider === 'huggingface' &&
                                    current.hosting === 'local'
                                      ? 'huggingface'
                                      : 'ollama',
                                  hosting: 'local',
                                  protocol: 'ollama',
                                  authentication: 'none',
                                  endpoint: 'http://127.0.0.1:11434',
                                  availableToUsers: false,
                                }
                              : {
                                  protocol: 'openai-compatible',
                                  endpoint:
                                    current.hosting === 'local'
                                      ? 'http://127.0.0.1:11434/v1'
                                      : isApiProvider(current.provider)
                                        ? apiProviders[current.provider].endpoint
                                        : 'https://openrouter.ai/api/v1',
                                }),
                          }));
                      }}
                    />
                  </div>
                  <div className="model-parameters">
                    <label className="form-field">
                      Display name (optional)
                      <input
                        maxLength={120}
                        value={draft.name}
                        onChange={(event) =>
                          setDraft((value) => ({ ...value, name: event.target.value }))
                        }
                      />
                    </label>
                    <label className="form-field">
                      Model ID
                      <input
                        aria-label="Model ID"
                        required
                        maxLength={200}
                        value={draft.providerModel}
                        onChange={(event) =>
                          setDraft((value) => ({ ...value, providerModel: event.target.value }))
                        }
                      />
                      <small className="muted">
                        The model’s exact ID from your provider, for example gpt-4o.
                      </small>
                    </label>
                  </div>
                </fieldset>
                <fieldset disabled={busy} className="model-connection-fields model-step">
                  <legend className="sr-only">Connection details</legend>
                  <div className="model-step-head">
                    <div>
                      <h3>Connection</h3>
                      <p className="muted">Where the model runs and how to reach it.</p>
                    </div>
                  </div>
                  {mode === 'backend' &&
                    draft.hosting === 'local' &&
                    draft.provider !== 'other' && (
                      <>
                        <Select
                          label="Model runtime location"
                          value={localBase.includes(':11435') ? 'ssh' : 'pc'}
                          options={[
                            { value: 'pc', label: 'This PC — port 11434' },
                            { value: 'ssh', label: 'VPN / SSH tunnel — port 11435' },
                          ]}
                          onChange={(value) =>
                            setDraft((current) => ({
                              ...current,
                              endpoint:
                                'http://127.0.0.1:' +
                                (value === 'ssh' ? '11435' : '11434') +
                                (current.purpose === 'generation' ? '/v1' : ''),
                            }))
                          }
                        />
                        {service.discoverLocal && (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={busy || discovered.isFetching || !localBase}
                            onClick={() => {
                              void discovered.refetch();
                            }}
                          >
                            Find installed models
                          </Button>
                        )}
                        {discovered.error && <ServiceFailure error={discovered.error} />}
                        {discovered.data && (
                          <Select
                            label="Installed model"
                            value={
                              discovered.data.includes(draft.providerModel)
                                ? draft.providerModel
                                : ''
                            }
                            options={[
                              { value: '', label: 'Select an installed model' },
                              ...discovered.data
                                .filter(
                                  (name) =>
                                    draft.provider !== 'huggingface' || name.startsWith('hf.co/'),
                                )
                                .map((name) => ({ value: name, label: name })),
                            ]}
                            onChange={(providerModel) => {
                              if (providerModel)
                                setDraft((current) => ({ ...current, providerModel }));
                            }}
                          />
                        )}
                      </>
                    )}
                  {mode === 'backend' &&
                    draft.hosting === 'local' &&
                    draft.purpose === 'generation' &&
                    modelAdmin?.localOptions && (
                      <LocalModelFiles
                        service={modelAdmin}
                        endpoint={draft.endpoint}
                        onRegistered={(model) =>
                          setDraft((current) => ({
                            ...current,
                            provider: 'ollama',
                            providerModel: model,
                            endpoint: 'http://127.0.0.1:11434/v1',
                            name: current.name || model,
                          }))
                        }
                        onRemote={(url) =>
                          setDraft((current) => ({ ...current, provider: 'other', endpoint: url }))
                        }
                      />
                    )}
                  <div className="model-parameters">
                    <label className="form-field">
                      Model hosting
                      <Select
                        label="Model hosting"
                        value={draft.hosting}
                        disabled={busy}
                        options={
                          mode === 'backend' && draft.purpose === 'embedding'
                            ? [{ value: 'local', label: 'Local / self-hosted' }]
                            : [
                                { value: 'api', label: 'API endpoint' },
                                { value: 'local', label: 'Local / self-hosted' },
                              ]
                        }
                        onChange={(value) => {
                          if (value === 'api' || value === 'local')
                            setDraft((current) => ({
                              ...current,
                              provider:
                                value === 'local'
                                  ? 'ollama'
                                  : current.provider === 'ollama'
                                    ? 'openrouter'
                                    : current.provider,
                              hosting: value,
                              authentication: value === 'api' ? 'api-key' : 'none',
                              protocol:
                                current.purpose === 'embedding' ? 'ollama' : 'openai-compatible',
                              endpoint:
                                mode === 'backend'
                                  ? value === 'api'
                                    ? isApiProvider(
                                        current.provider === 'ollama'
                                          ? 'openrouter'
                                          : current.provider,
                                      )
                                      ? apiProviders[
                                          (current.provider === 'ollama'
                                            ? 'openrouter'
                                            : current.provider) as ApiProvider
                                        ].endpoint
                                      : 'https://openrouter.ai/api/v1'
                                    : current.purpose === 'embedding'
                                      ? 'http://127.0.0.1:11434'
                                      : 'http://127.0.0.1:11434/v1'
                                  : '',
                              deploymentRef: '',
                              adapterId: '',
                            }));
                        }}
                      />
                    </label>
                    <label className="form-field">
                      Connection format
                      <Select
                        label="Connection format"
                        value={draft.protocol}
                        disabled={busy}
                        options={
                          mode === 'backend'
                            ? draft.provider === 'other' &&
                              draft.hosting === 'api' &&
                              draft.purpose === 'generation'
                              ? formats.filter(
                                  (format) =>
                                    format.value === 'openai-compatible' ||
                                    format.value === 'anthropic',
                                )
                              : formats.filter(
                                  (format) =>
                                    format.value ===
                                    (draft.purpose === 'embedding'
                                      ? 'ollama'
                                      : draft.hosting === 'api' && isApiProvider(draft.provider)
                                        ? apiProviders[draft.provider].protocol
                                        : 'openai-compatible'),
                                )
                            : draft.hosting === 'local'
                              ? [
                                  ...formats,
                                  { value: 'server-runtime', label: 'Server-managed deployment' },
                                ]
                              : formats
                        }
                        onChange={(value) => {
                          const parsed = modelProtocolSchema.safeParse(value);
                          if (parsed.success)
                            setDraft((current) => ({
                              ...current,
                              protocol: parsed.data,
                              endpoint: mode === 'backend' ? current.endpoint : '',
                              deploymentRef: '',
                              adapterId: '',
                              authentication:
                                parsed.data === 'server-runtime' ? 'none' : current.authentication,
                            }));
                        }}
                      />
                    </label>
                  </div>
                  {draft.protocol === 'server-runtime' ? (
                    <label className="form-field">
                      Server model path or deployment reference
                      <input
                        required
                        maxLength={500}
                        value={draft.deploymentRef}
                        onChange={(event) =>
                          setDraft((value) => ({ ...value, deploymentRef: event.target.value }))
                        }
                      />
                      <small className="muted">A model path or deployment on the server.</small>
                    </label>
                  ) : (
                    <>
                      <label className="form-field">
                        Service base URL
                        <input
                          type="url"
                          required
                          maxLength={500}
                          spellCheck={false}
                          value={draft.endpoint}
                          onChange={(event) =>
                            setDraft((value) => ({ ...value, endpoint: event.target.value }))
                          }
                        />
                      </label>
                      <div className="model-parameters">
                        <label className="form-field">
                          Authentication
                          <Select
                            label="Authentication"
                            value={draft.authentication}
                            disabled={busy}
                            options={[
                              { value: 'api-key', label: 'API key / token' },
                              { value: 'none', label: 'No API key' },
                            ]}
                            onChange={(value) => {
                              if (value === 'api-key' || value === 'none')
                                setDraft((current) => ({ ...current, authentication: value }));
                            }}
                          />
                        </label>
                      </div>
                    </>
                  )}
                  {draft.protocol === 'custom' && (
                    <label className="form-field">
                      Registered adapter identifier
                      <input
                        required
                        maxLength={120}
                        value={draft.adapterId}
                        onChange={(event) =>
                          setDraft((value) => ({ ...value, adapterId: event.target.value }))
                        }
                      />
                      <small className="muted">
                        The name of an adapter installed on the server.
                      </small>
                    </label>
                  )}
                  {draft.authentication === 'api-key' && (
                    <label className="form-field">
                      {editor.id ? 'Replace API key (optional)' : 'API key'}
                      <PasswordInput
                        key={(editor.id ?? 'new') + '-' + draft.hosting + '-' + draft.protocol}
                        name="apiKey"
                        autoComplete="off"
                        spellCheck={false}
                        required={
                          !editor.id ||
                          (draft.hosting === 'api' &&
                            catalog.data?.find((record) => record.id === editor.id)?.endpoint !==
                              draft.endpoint)
                        }
                        maxLength={mode === 'backend' ? 512 : 10_000}
                      />
                      <small className="muted">
                        {editor.id && savedKey(catalog.data, editor.id)
                          ? 'Saved key ' +
                            savedKey(catalog.data, editor.id) +
                            '. Leave empty to keep it.'
                          : 'Stored securely on the server and never shown again.'}
                      </small>
                    </label>
                  )}
                  <p className="muted setting-help">
                    Use the address and model ID from your provider, then pick its format.
                  </p>
                </fieldset>
                <section className="model-step" aria-label="Access">
                  <div className="model-step-head">
                    <div>
                      <h3>Access</h3>
                      <p className="muted">Groups that can use this model.</p>
                    </div>
                  </div>
                  <div className="model-access-settings model-access-pair">
                    <div className="setting-row">
                      <span>Enabled</span>
                      <Switch
                        label="Enable model configuration"
                        disabled={busy}
                        checked={draft.enabled}
                        onChange={(enabled) => setDraft((value) => ({ ...value, enabled }))}
                      />
                    </div>
                    <div className="setting-row">
                      <span>Available to users</span>
                      <Switch
                        label="Allow users to select this model"
                        disabled={busy}
                        checked={draft.availableToUsers}
                        onChange={(availableToUsers) =>
                          setDraft((value) => ({ ...value, availableToUsers }))
                        }
                      />
                    </div>
                  </div>
                </section>
                {/* Always shown: limits and pricing matter, and every field already has a working default. */}
                <fieldset disabled={busy} className="model-connection-fields model-step">
                  <legend className="sr-only">Limits and capabilities</legend>
                  <div className="model-step-head">
                    <div>
                      <h3>Limits and capabilities</h3>
                      <p className="muted">
                        Defaults work for most models; change them only if your provider says so.
                      </p>
                    </div>
                  </div>
                  <div className="model-parameters">
                    <label className="form-field">
                      Temperature
                      <input
                        type="number"
                        min={0}
                        max={2}
                        step={0.1}
                        required
                        value={draft.temperature}
                        onChange={(event) =>
                          setDraft((value) => ({ ...value, temperature: event.target.value }))
                        }
                      />
                    </label>
                    <label className="form-field">
                      Maximum output tokens
                      <input
                        type="number"
                        min={128}
                        max={mode === 'backend' ? 4096 : 1048576}
                        required
                        value={draft.maxOutputTokens}
                        onChange={(event) =>
                          setDraft((value) => ({ ...value, maxOutputTokens: event.target.value }))
                        }
                      />
                    </label>
                    <label className="form-field">
                      Context window (optional)
                      <input
                        type="number"
                        min={128}
                        max={2097152}
                        value={draft.contextWindow}
                        onChange={(event) =>
                          setDraft((value) => ({ ...value, contextWindow: event.target.value }))
                        }
                      />
                    </label>
                    <label className="form-field">
                      Top P (optional)
                      <input
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        value={draft.topP}
                        onChange={(event) =>
                          setDraft((value) => ({ ...value, topP: event.target.value }))
                        }
                      />
                    </label>
                    <label className="form-field">
                      Request timeout (seconds)
                      <input
                        type="number"
                        min={5}
                        max={mode === 'backend' ? 60 : 600}
                        required
                        value={draft.timeoutSeconds}
                        onChange={(event) =>
                          setDraft((value) => ({ ...value, timeoutSeconds: event.target.value }))
                        }
                      />
                    </label>
                  </div>
                  <div className="setting-row">
                    <span>Supports streaming</span>
                    <Switch
                      label="Supports streaming"
                      disabled={busy || mode === 'backend'}
                      checked={draft.streaming}
                      onChange={(streaming) => setDraft((value) => ({ ...value, streaming }))}
                    />
                  </div>
                  <div className="setting-row">
                    <span>Supports structured output</span>
                    <Switch
                      label="Supports structured output"
                      disabled={busy || mode === 'backend'}
                      checked={draft.structuredOutput}
                      onChange={(structuredOutput) =>
                        setDraft((value) => ({ ...value, structuredOutput }))
                      }
                    />
                  </div>
                  <p className="muted setting-help">
                    Test the connection before people use this model.
                  </p>
                </fieldset>
                <section className="model-step" aria-label="Pricing">
                  <div className="model-step-head">
                    <div>
                      <h3>Pricing (optional)</h3>
                      <p className="muted">
                        OpenRouter and local models are priced automatically. Enter rates for other
                        providers to see their cost in Analytics.
                      </p>
                    </div>
                  </div>
                  <ModelPricingFields
                    value={draft.pricing}
                    disabled={busy}
                    onChange={(pricing) => setDraft((value) => ({ ...value, pricing }))}
                  />
                </section>
              </div>
              {failure && <ServiceFailure error={failure} />}
              {validation && (
                <p role="alert" className="field-error">
                  {validation}
                </p>
              )}
              <div className="form-actions">
                <Button variant="secondary" disabled={busy} onClick={closeEditor}>
                  Cancel
                </Button>
                <Button type="submit" busy={busy}>
                  Save model
                </Button>
              </div>
            </form>
          </Dialog>
        )}
      </Presence>
      <Dialog
        open={positioning !== null}
        title="Set menu position"
        description="Where this model appears in the chat's model menu. The others move to make room."
        busy={busy}
        onClose={() => setPositioning(null)}
      >
        {positioning !== null && (
          <PositionForm
            key={positioning}
            name={catalog.data?.find((item) => item.id === positioning)?.name ?? 'This model'}
            current={place(positioning)}
            total={catalog.data?.length ?? 0}
            busy={busy}
            onCancel={() => setPositioning(null)}
            onSave={(target) => {
              const id = positioning;
              setPositioning(null);
              moveTo(id, String(target));
            }}
          />
        )}
      </Dialog>
      <ActionConfirmDialog
        open={removing !== null}
        title="Move model to Trash?"
        description="It leaves the model menu now. You can restore it from Trash."
        subject={catalog.data?.find((item) => item.id === removing)?.name ?? 'This model'}
        confirmLabel="Move to Trash"
        busy={busy}
        error={failure && <ServiceFailure error={failure} />}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          const id = removing;
          if (id) void change(() => service.remove(id), 'Model moved to Trash.');
        }}
      />
      <>
        {section === 'models' && (
          <>
            <SearchField
              label="Find configured models"
              value={filter}
              onChange={(value) => {
                setFilter(value);
                setVisibleCount(50);
              }}
            />
            <div className="setting-row">
              <span>Free models only</span>
              <Switch
                label="Filter free configured models"
                checked={freeOnly}
                onChange={(enabled) => {
                  setFreeOnly(enabled);
                  setVisibleCount(50);
                }}
              />
            </div>
            {catalog.isPending ? (
              <LoadingState label="Loading configured models…" />
            ) : catalog.error ? (
              <ServiceFailure
                error={catalog.error}
                onRetry={() => {
                  void catalog.refetch();
                }}
              />
            ) : (
              <ul className="managed-models">
                {filtered?.slice(0, visibleCount).map((record) => (
                  <li key={record.id} className="mdl-row">
                    <div className="mdl-main">
                      <div className="mdl-title">
                        {service.setIcon ? (
                          <button
                            type="button"
                            className="item-icon-button"
                            disabled={busy}
                            aria-label={'Change icon for ' + record.name}
                            title="Change icon"
                            onClick={() => setStyling(record)}
                          >
                            <ItemIcon
                              icon={record.icon}
                              name={record.name}
                              clues={[record.provider, record.providerModel, record.endpoint]}
                            />
                            <EditBadge />
                          </button>
                        ) : (
                          <ItemIcon
                            icon={record.icon}
                            name={record.name}
                            clues={[record.provider, record.providerModel, record.endpoint]}
                          />
                        )}
                        <strong>{record.name}</strong>
                        <div className="model-availability mdl-enable">
                          <span className="sr-only">{record.enabled ? 'Enabled' : 'Disabled'}</span>
                          <Switch
                            disabled={busy}
                            label={'Enable ' + record.name}
                            checked={record.enabled}
                            onChange={(enabled) => {
                              void setEnabled(record, enabled);
                            }}
                          />
                        </div>
                      </div>
                      <ul className="mdl-tags" aria-label="Details">
                        <li className="mdl-tag-id">{record.providerModel}</li>
                        <li>{record.hosting === 'api' ? 'API' : 'Local'}</li>
                        {record.authentication !== 'none' && (
                          <li
                            className={
                              record.credentialConfigured && record.keyHint !== 'unreadable'
                                ? undefined
                                : 'mdl-tag-warn'
                            }
                          >
                            {record.credentialConfigured
                              ? record.keyHint === 'unreadable'
                                ? 'Key unreadable: enter it again'
                                : 'Key ' + (record.keyHint ?? 'saved')
                              : 'No API key'}
                          </li>
                        )}
                        <li>{pricingLabel(record.pricing)}</li>
                        <li>{record.availableToUsers ? 'Users & admin' : 'Admin only'}</li>
                        <ModelHealthTag row={health.data?.find((row) => row.id === record.id)} />
                      </ul>
                    </div>
                    <div className="managed-model-actions">
                      {service.test && (
                        <Button
                          variant="secondary"
                          className="mdl-test"
                          title={
                            record.hosting === 'api'
                              ? 'Sends one API request'
                              : 'Checks the local model'
                          }
                          disabled={busy || !record.enabled}
                          onClick={() => {
                            void change(
                              () => service.test!(record.id),
                              'Connection test completed.',
                            );
                          }}
                        >
                          Test connection
                        </Button>
                      )}
                      <OverflowMenu
                        label={'Actions for ' + record.name}
                        variant="ghost"
                        disabled={busy}
                        items={[
                          {
                            label: 'Edit',
                            icon: <Edit20Regular aria-hidden="true" />,
                            onSelect: () => open(record),
                          },
                          {
                            label: 'Duplicate',
                            icon: <Copy20Regular aria-hidden="true" />,
                            onSelect: () => duplicate(record),
                          },
                          {
                            label: 'Set menu position',
                            icon: <TextNumberListLtr20Regular aria-hidden="true" />,
                            disabled: !service.reorder || (catalog.data?.length ?? 0) < 2,
                            onSelect: () => setPositioning(record.id),
                          },
                          {
                            label: 'Move to Trash',
                            icon: <Delete20Regular aria-hidden="true" />,
                            danger: true,
                            onSelect: () => {
                              setFailure(null);
                              setRemoving(record.id);
                            },
                          },
                        ]}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {!catalog.error && filtered && filtered.length > visibleCount && (
              <Button variant="ghost" onClick={() => setVisibleCount((count) => count + 50)}>
                Show more models
              </Button>
            )}
            {!catalog.isPending && !catalog.error && !filtered?.length && (
              <p role="status" className="muted">
                {freeOnly
                  ? 'No confirmed free models match.'
                  : filter.trim()
                    ? 'No configured models match.'
                    : 'No models configured. Add a connection to get started.'}
              </p>
            )}
          </>
        )}
        {section === 'trash' && <ModelTrash service={service} userId={user?.id} />}
        <Dialog
          open={defaultsOpen}
          title="Defaults"
          description="The model chat answers use when nobody picks one."
          className="model-defaults-dialog"
          sizeKey="model-defaults"
          lightDismiss
          onClose={() => setDefaultsOpen(false)}
        >
          {defaultsOpen && (
            <div className="mdl-defaults">
              <DefaultModelSettings models={catalog.data ?? []} freeOnly={freeOnly} />
            </div>
          )}
        </Dialog>
      </>
      <LookDialog
        open={pickingIcon}
        title="Model icon"
        withName={false}
        name={draft.name}
        defaultName={draft.name || 'Model'}
        icon={iconDraft.value}
        clues={[draft.provider, draft.providerModel, draft.endpoint]}
        busy={false}
        onClose={() => setPickingIcon(false)}
        onSave={(value) => {
          setIconDraft((current) => ({ ...current, value: value.icon }));
          setPickingIcon(false);
        }}
      />
      <LookDialog
        open={Boolean(styling)}
        title={styling ? 'Icon for ' + styling.name : 'Icon'}
        withName={false}
        name={styling?.name ?? ''}
        defaultName={styling?.name ?? ''}
        icon={styling?.icon}
        clues={styling ? [styling.provider, styling.providerModel, styling.endpoint] : []}
        busy={busy}
        onClose={() => {
          if (!busy) setStyling(null);
        }}
        onSave={(value) => {
          const id = styling?.id;
          if (id && service.setIcon)
            void change(() => service.setIcon!(id, value.icon), 'Icon saved.').then(() =>
              setStyling(null),
            );
        }}
      />
    </div>
  );
}

/** A whole number from 1 to the number of models; the model's own position cannot be saved again. */
function PositionForm({
  name,
  current,
  total,
  busy,
  onCancel,
  onSave,
}: {
  name: string;
  current: number;
  total: number;
  busy: boolean;
  onCancel: () => void;
  onSave: (target: number) => void;
}) {
  const [draft, setDraft] = useState(String(current));
  const target = Number(draft);
  const valid = Number.isInteger(target) && target >= 1 && target <= total;
  const same = valid && target === current;
  const problem = !draft.trim()
    ? ''
    : !valid
      ? 'Enter a whole number from 1 to ' + total + '.'
      : same
        ? name + ' is already number ' + current + '.'
        : '';
  return (
    <form
      className="dialog-body"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid && !same && !busy) onSave(target);
      }}
    >
      <label className="form-field">
        Position for {name}
        <input
          type="number"
          min={1}
          max={total}
          step={1}
          inputMode="numeric"
          required
          autoFocus
          value={draft}
          aria-invalid={Boolean(problem)}
          aria-describedby="model-position-hint"
          onChange={(event) => setDraft(event.target.value)}
        />
      </label>
      <p
        id="model-position-hint"
        className={problem ? 'field-error' : 'muted'}
        role={problem ? 'alert' : undefined}
      >
        {problem || 'Now number ' + current + ' of ' + total + '.'}
      </p>
      <div className="dialog-actions">
        <Button variant="secondary" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" busy={busy} disabled={!valid || same}>
          Save position
        </Button>
      </div>
    </form>
  );
}
