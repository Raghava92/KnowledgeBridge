import { EditBadge } from '../../components/ui/EditBadge';
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft20Regular, Add20Regular } from '../../components/ui/appIcons';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Select } from '../../components/ui/Select';
import { Switch } from '../../components/ui/Switch';
import { ItemIcon } from '../../components/ui/ItemIcon';
import { ServiceError } from '../../services/errors';
import type { Integration, IntegrationDraft } from '../../services/integrationService';
import type { PluginInput, PluginProfile } from '../../services/pluginService';
import { useServices } from '../../services/ServicesProvider';
import {
  ApiSection,
  Field,
  FormSection,
  McpSection,
  PartsSection,
  blankApi,
  blankMcp,
} from './PluginFields';
import type { ApiDraft, GroupOption, McpDraft } from './PluginFields';
import { buildKey, fillParts, partsToFill, pluginPresets } from '../../domain/pluginPresets';
import type { PluginPreset } from '../../domain/pluginPresets';

/** What the dialog edits: a new plugin (from a template or blank), an added one, or a built-in one (its own sync is its API). */
export type PluginTarget =
  | { kind: 'create'; preset?: PluginPreset }
  | { kind: 'custom'; profile: PluginProfile }
  | { kind: 'builtin'; item: Integration };

type Sync = {
  scopes: string;
  groupId: string;
  policy: IntegrationDraft['syncPolicy'];
  sourceGroups: Record<string, string>;
};
/** The form: the same fields for Add and Configure. {@code parts} fills the placeholders a template left in the addresses. */
type Draft = {
  name: string;
  homepage: string;
  description: string;
  api: ApiDraft;
  mcp: McpDraft;
  sync: Sync;
  active: 'api' | 'mcp';
  parts: Record<string, string>;
};

/** The built-in plugins' names, for the "Add back" choices. */
export const builtInNames: Record<string, string> = {
  teams: 'Microsoft Teams',
  slack: 'Slack',
  github: 'GitHub',
  confluence: 'Confluence',
  jira: 'Jira',
  drive: 'Google Drive',
  gmail: 'Gmail',
  outlook: 'Outlook mail',
  onedrive: 'OneDrive and SharePoint',
  rest: 'REST / JSON connectors',
};

const list = (value: string) => [
  ...new Set(
    value
      .split(/[\n,]/)
      .map((part) => part.trim())
      .filter(Boolean),
  ),
];

function startDraft(target: PluginTarget, profile: PluginProfile | undefined): Draft {
  const p = target.kind === 'custom' ? target.profile : profile;
  const item = target.kind === 'builtin' ? target.item : null;
  const api: ApiDraft = p?.api
    ? {
        ...p.api,
        groupId: p.api.groupId ?? '',
        user: '',
        secret: '',
        method: !p.api.hasKey
          ? 'none'
          : p.api.authHeader.toLowerCase() === 'authorization'
            ? 'bearer'
            : 'header',
      }
    : blankApi;
  return {
    name: p?.name ?? item?.name ?? '',
    homepage: p?.homepage ?? '',
    description: p?.description ?? '',
    api,
    mcp: p?.mcp
      ? {
          url: p.mcp.url,
          key: '',
          groups: p.mcp.groups.join(', '),
          tools: p.mcp.allowedTools.join(', '),
          hasKey: p.mcp.hasKey,
        }
      : blankMcp,
    sync: {
      scopes: item?.scopes.join('\n') ?? '',
      groupId: item?.groupId ?? '',
      policy: item?.syncPolicy ?? 'manual',
      sourceGroups: { ...(item?.sourceGroups ?? {}) },
    },
    active: p?.active ?? item?.active ?? 'api',
    parts: {},
  };
}

/** A new plugin's form, filled from a template: its addresses (with placeholders still to fill), key type and connection. */
function presetDraft(preset: PluginPreset): Draft {
  const blank = startDraft({ kind: 'create' }, undefined);
  return {
    ...blank,
    name: preset.name,
    description: preset.description,
    homepage: preset.homepage,
    active: preset.active,
    api: preset.api
      ? {
          ...blank.api,
          ...preset.api,
          method: preset.active === 'api' ? preset.auth : blank.api.method,
        }
      : blank.api,
    mcp: preset.mcp ? { ...blank.mcp, url: preset.mcp.url } : blank.mcp,
  };
}

/** The mcp part of a save: a blank URL removes the connection, a blank key keeps the stored one. */
function mcpInput(mcp: McpDraft, url: string) {
  return {
    url: url.trim(),
    groups: list(mcp.groups),
    allowedTools: list(mcp.tools),
    ...(mcp.key ? { key: mcp.key.replace(/^Bearer /i, '') } : {}),
  };
}

/** The key as sent: built from the typed values; "No key" removes the stored one; blank values keep it. */
function apiKey(api: ApiDraft): { key?: string } {
  if (api.method === 'none') return api.hasKey ? { key: '' } : {};
  const key = buildKey(api.method, { user: api.user, secret: api.secret });
  return key ? { key } : {};
}

function pluginInput(draft: Draft, filled: Filled): PluginInput {
  const {
    groupId,
    itemsPointer,
    idField,
    titleField,
    textField,
    versionField,
    nextPointer,
    authHeader,
  } = draft.api;
  return {
    name: draft.name.trim(),
    homepage: filled.homepage.trim(),
    description: draft.description.trim(),
    active: draft.active,
    api: {
      listUrl: filled.listUrl.trim(),
      itemsPointer,
      idField,
      titleField,
      textField,
      versionField,
      nextPointer,
      authHeader,
      groupId: groupId || null,
      ...apiKey(draft.api),
    },
    mcp: mcpInput(draft.mcp, filled.mcpUrl),
  };
}

/** The addresses with the typed parts put in. */
type Filled = { homepage: string; listUrl: string; mcpUrl: string };

/** A built-in plugin's own sync: its sources, the default group, a group per source and the schedule. */
function SyncSection({
  value,
  onChange,
  groups,
  help,
}: {
  value: Sync;
  onChange: (value: Sync) => void;
  groups: GroupOption[];
  help: string;
}) {
  const sources = list(value.scopes);
  const [advanced, setAdvanced] = useState(false);
  return (
    <div className="plugin-form-grid">
      <Field
        label="Sources"
        value={value.scopes}
        multiline
        wide
        onChange={(scopes) => onChange({ ...value, scopes })}
        hint={help ? help + ' · one per line.' : 'One per line.'}
      />
      <div className="form-field plugin-field">
        <span className="field-label">Default group</span>
        <Select
          label="Knowledge group for synced content"
          value={value.groupId}
          onChange={(groupId) => onChange({ ...value, groupId })}
          options={[{ value: '', label: 'Choose a group…' }, ...groups]}
        />
      </div>
      <div className="form-field plugin-field">
        <span className="field-label">Schedule</span>
        <Select
          label="Preferred sync schedule"
          value={value.policy}
          onChange={(policy) => {
            if (policy === 'manual' || policy === 'hourly' || policy === 'daily')
              onChange({ ...value, policy });
          }}
          options={[
            { value: 'manual', label: 'Manual' },
            { value: 'hourly', label: 'Hourly' },
            { value: 'daily', label: 'Daily' },
          ]}
        />
      </div>
      <div className="setting-row plugin-field--wide">
        <span>Advanced fields</span>
        <Switch label="Advanced sync fields" checked={advanced} onChange={setAdvanced} />
      </div>
      {advanced && (
        <p className="muted plugin-field-hint plugin-field--wide">
          Sign-in: each person connects their own account from the plugin card; nothing is stored in
          this form.
        </p>
      )}
      {advanced && sources.length > 0 && (
        <div className="plugin-field--wide plugin-source-groups">
          <span className="field-label">Group per source</span>
          <p className="muted plugin-field-hint">
            A source without its own group uses the default. With neither, it is not synced.
          </p>
          <ul>
            {sources.map((source) => (
              <li key={source}>
                <code>{source}</code>
                <Select
                  compact
                  label={'Group for ' + source}
                  value={value.sourceGroups[source] ?? ''}
                  options={[{ value: '', label: 'Default group' }, ...groups]}
                  onChange={(group) =>
                    onChange({ ...value, sourceGroups: { ...value.sourceGroups, [source]: group } })
                  }
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * The first step of Add: start a new plugin from scratch, from a ready template, or add back a built-in plugin removed
 * earlier. Every choice opens the same form as Configure.
 */
function StartFrom({
  available,
  removed,
  onPick,
  onAddBack,
  addingBack,
  addBackError,
}: {
  available: readonly PluginPreset[];
  removed: readonly string[];
  onPick: (preset: PluginPreset | null) => void;
  onAddBack: (key: string) => void;
  addingBack: boolean;
  addBackError: ServiceError | null;
}) {
  return (
    <div className="plugin-start">
      <FormSection title="Start from">
        <ul className="plugin-gallery" aria-label="Plugin templates">
          <li>
            <button type="button" className="plugin-gallery-item" onClick={() => onPick(null)}>
              <span className="plugin-gallery-icon" aria-hidden="true">
                <Add20Regular />
              </span>
              <span className="plugin-gallery-text">
                <strong>New plugin</strong>
                <small>Any JSON API or MCP server.</small>
              </span>
              <span className="plugin-connection-badge">API · MCP</span>
            </button>
          </li>
          {available.map((preset) => (
            <li key={preset.id}>
              <button type="button" className="plugin-gallery-item" onClick={() => onPick(preset)}>
                <ItemIcon icon={null} name={preset.name} clues={[preset.id, preset.homepage]} />
                <span className="plugin-gallery-text">
                  <strong>{preset.name}</strong>
                  <small>{preset.description}</small>
                </span>
                <span className="plugin-connection-badge">
                  {preset.active === 'mcp' ? 'MCP' : 'API'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </FormSection>
      {removed.length > 0 && (
        <FormSection title="Add back a built-in plugin">
          <div className="plugin-add-back">
            {removed.map((key) => (
              <Button
                key={key}
                variant="secondary"
                busy={addingBack}
                onClick={() => onAddBack(key)}
              >
                {builtInNames[key] ?? key}
              </Button>
            ))}
          </div>
          {addBackError && <ServiceFailure error={addBackError} />}
        </FormSection>
      )}
    </div>
  );
}

/** The form's state: the draft, the open connection tab, and the addresses with the typed parts put in. */
function usePluginDraft(target: PluginTarget | null, preset: PluginPreset | null) {
  const { plugins } = useServices();
  const builtinKey = target?.kind === 'builtin' ? target.item.provider : null;
  const profile = useQuery<PluginProfile, ServiceError>({
    queryKey: ['plugin-profile', builtinKey],
    enabled: Boolean(builtinKey && plugins),
    queryFn: ({ signal }) => plugins!.get(builtinKey!, signal),
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [tab, setTab] = useState<'api' | 'mcp'>('api');
  useEffect(() => {
    if (!target) {
      setDraft(null);
      return;
    }
    if (target.kind === 'builtin' && plugins && profile.isPending) return;
    const ready =
      target.kind === 'create' && preset ? presetDraft(preset) : startDraft(target, profile.data);
    setDraft(ready);
    setTab(ready.active);
  }, [target, preset, profile.data, profile.isPending, plugins]);
  const parts = useMemo(
    () => (draft ? partsToFill([draft.homepage, draft.api.listUrl, draft.mcp.url]) : []),
    [draft],
  );
  const filled: Filled = useMemo(
    () =>
      draft
        ? {
            homepage: fillParts(draft.homepage, parts, draft.parts),
            listUrl: fillParts(draft.api.listUrl, parts, draft.parts),
            mcpUrl: fillParts(draft.mcp.url, parts, draft.parts),
          }
        : { homepage: '', listUrl: '', mcpUrl: '' },
    [draft, parts],
  );
  return { draft, setDraft, tab, setTab, parts, filled };
}

/** Saves the form: a built-in plugin's sync and profile, or an added plugin (a new one is switched on at once). */
function useSavePlugin(
  target: PluginTarget | null,
  filled: Filled,
  onSaved: (message: string) => void,
) {
  const { plugins, integrations } = useServices();
  const client = useQueryClient();
  const save = useMutation<string, ServiceError, Draft>({
    mutationFn: async (value) => {
      if (!target) return '';
      if (target.kind === 'builtin') {
        if (!integrations) throw new ServiceError('unavailable');
        const scopes = list(value.sync.scopes);
        const sourceGroups = Object.fromEntries(
          Object.entries(value.sync.sourceGroups).filter(
            ([source, group]) => group && scopes.includes(source),
          ),
        );
        await integrations.saveDraft({
          provider: target.item.provider,
          scopes,
          syncPolicy: value.sync.policy,
          groupId: value.sync.groupId || null,
          sourceGroups,
        });
        if (plugins) {
          await plugins.update(target.item.provider, {
            name: value.name.trim(),
            homepage: filled.homepage.trim(),
            description: value.description.trim(),
            mcp: mcpInput(value.mcp, filled.mcpUrl),
            active: value.active,
          });
        }
        return target.item.name + ' saved.';
      }
      if (!plugins) throw new ServiceError('unavailable');
      const saved =
        target.kind === 'create'
          ? await plugins.create(pluginInput(value, filled))
          : await plugins.update(target.profile.key, pluginInput(value, filled));
      if (target.kind !== 'create') return saved.name + ' saved.';
      try {
        await plugins.setEnabled(saved.key, true);
        return (
          saved.name +
          ' added and switched on through its ' +
          (value.active === 'mcp'
            ? 'MCP server.'
            : 'API. Its items appear in Knowledge after the first sync.')
        );
      } catch {
        return (
          saved.name +
          ' added, but it could not be switched on yet. Check its connection, then switch it on.'
        );
      }
    },
    onSuccess: async (message) => {
      await Promise.all(
        ['integrations', 'custom-plugins', 'plugin-profile'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      onSaved(message);
    },
    retry: false,
  });
  useEffect(() => {
    if (target) save.reset();
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  return save;
}

const named = (kind: 'api' | 'mcp') => (kind === 'api' ? 'API' : 'MCP server');

/** Connection: what the template asks for, the placeholders still to fill, then the API and MCP tabs and which is in use. */
function ConnectionSection({
  draft,
  setDraft,
  tab,
  setTab,
  parts,
  filled,
  builtin,
  preset,
  groups,
  scopeHelp,
}: {
  draft: Draft;
  setDraft: (draft: Draft) => void;
  tab: 'api' | 'mcp';
  setTab: (tab: 'api' | 'mcp') => void;
  parts: ReturnType<typeof partsToFill>;
  filled: Filled;
  builtin: boolean;
  preset: PluginPreset | null;
  groups: GroupOption[];
  scopeHelp: string;
}) {
  const ready = (kind: 'api' | 'mcp') =>
    Boolean((kind === 'mcp' ? filled.mcpUrl : builtin ? 'built-in' : filled.listUrl).trim());
  // An address shown with its parts put in is stored as typed only when the address itself was edited.
  const api = (next: ApiDraft) =>
    setDraft({
      ...draft,
      api: { ...next, listUrl: next.listUrl === filled.listUrl ? draft.api.listUrl : next.listUrl },
    });
  const mcp = (next: McpDraft) =>
    setDraft({
      ...draft,
      mcp: { ...next, url: next.url === filled.mcpUrl ? draft.mcp.url : next.url },
    });
  return (
    <FormSection title="Connection">
      {preset && (preset.keyHelp || preset.note) && (
        <div className="plugin-preset-help" role="note">
          <p>
            {preset.keyHelp}
            {preset.keyLink && (
              <>
                {' '}
                <a href={preset.keyLink} target="_blank" rel="noreferrer noopener">
                  Where to create it
                </a>
              </>
            )}
          </p>
          {preset.note && <p className="muted">{preset.note}</p>}
        </div>
      )}
      <PartsSection
        parts={parts}
        values={draft.parts}
        onChange={(values) => setDraft({ ...draft, parts: values })}
      />
      <div className="plugin-kinds" role="radiogroup" aria-label="Connection type">
        {(['api', 'mcp'] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={tab === kind}
            className="plugin-kind"
            onClick={() => setTab(kind)}
          >
            <span className="plugin-kind-head">
              <strong>{named(kind)}</strong>
              {draft.active === kind && <span className="plugin-kind-badge">In use</span>}
            </span>
            <span className="plugin-kind-text">
              {kind === 'api'
                ? builtin
                  ? 'Syncs items into Knowledge.'
                  : 'Reads a JSON API into Knowledge.'
                : 'Lets the assistant use the server’s tools.'}
            </span>
          </button>
        ))}
      </div>
      {tab === 'api' ? (
        builtin ? (
          <SyncSection
            value={draft.sync}
            onChange={(sync) => setDraft({ ...draft, sync })}
            groups={groups}
            help={scopeHelp}
          />
        ) : (
          <ApiSection
            value={{ ...draft.api, listUrl: filled.listUrl }}
            onChange={api}
            groups={groups}
          />
        )
      ) : (
        <McpSection value={{ ...draft.mcp, url: filled.mcpUrl }} onChange={mcp} />
      )}
      {draft.active !== tab && (
        <div className="plugin-switch">
          <p className="muted">
            {ready(tab)
              ? named(draft.active) + ' is in use. ' + named(tab) + ' stays as a backup.'
              : 'Fill in this connection to use it, or keep it as a backup.'}
          </p>
          <Button
            variant="secondary"
            disabled={!ready(tab)}
            onClick={() => setDraft({ ...draft, active: tab })}
          >
            Use {named(tab)}
          </Button>
        </div>
      )}
    </FormSection>
  );
}

/** What is wrong with the form before it is sent, or an empty string. */
function formProblem(
  draft: Draft,
  parts: ReturnType<typeof partsToFill>,
  filled: Filled,
  builtin: boolean,
): string {
  if (!draft.name.trim()) return 'Enter a name.';
  const used = [
    filled.homepage,
    draft.active === 'mcp' ? filled.mcpUrl : builtin ? '' : filled.listUrl,
  ].join(' ');
  const unfilled = parts.find((part) => used.includes(part.token));
  if (unfilled) return 'Fill in ' + unfilled.label + ' first.';
  if (!builtin && !filled.listUrl.trim() && !filled.mcpUrl.trim())
    return 'Set up an API or an MCP connection (or both) before saving.';
  return '';
}

/**
 * Add or configure a plugin. Both show the same form: what it is (name, home page, description, icon), then its connection.
 * A plugin runs through an API (a JSON list read into Knowledge, or a built-in plugin's own sync) or an MCP server (tools the
 * assistant can call). Both can be filled in; the one marked In use runs and the other is a backup.
 */
export function PluginDialog({
  target,
  groups,
  scopeHelp,
  onClose,
  onSaved,
  onLook,
  available = pluginPresets,
}: {
  target: PluginTarget | null;
  groups: GroupOption[];
  scopeHelp: string;
  onClose: () => void;
  onSaved: (message: string) => void;
  onLook?: (() => void) | undefined;
  /** The templates offered by Add: those not added yet. */
  available?: readonly PluginPreset[];
}) {
  const { plugins } = useServices();
  const client = useQueryClient();
  const [problem, setProblem] = useState('');
  // Add starts at "Start from" unless a template was chosen on the page; null: blank, undefined: not chosen yet.
  const [picked, setPicked] = useState<PluginPreset | null | undefined>(undefined);
  useEffect(() => {
    setPicked(undefined);
    setProblem('');
  }, [target]);
  const preset = target?.kind === 'create' ? (target.preset ?? picked ?? null) : null;
  const choosing = target?.kind === 'create' && !target.preset && picked === undefined;
  const { draft, setDraft, tab, setTab, parts, filled } = usePluginDraft(target, preset);
  const save = useSavePlugin(target, filled, onSaved);
  const removed = useQuery<string[], ServiceError>({
    queryKey: ['plugin-removed'],
    enabled: target?.kind === 'create' && Boolean(plugins),
    queryFn: ({ signal }) => plugins!.removed(signal),
  });
  const addBack = useMutation<PluginProfile, ServiceError, string>({
    mutationFn: (key) => plugins!.addBack(key),
    onSuccess: async (added) => {
      await Promise.all(
        ['integrations', 'plugin-removed'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      onSaved(added.name + ' added back. Configure it, then switch it on.');
    },
    retry: false,
  });
  if (!target) return null;
  const builtin = target.kind === 'builtin';
  const name = builtin ? target.item.name : draft?.name || 'New plugin';
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft || save.isPending) return;
    const wrong = formProblem(draft, parts, filled, builtin);
    setProblem(wrong);
    if (!wrong) save.mutate(draft);
  };
  const title = choosing
    ? 'Add a plugin'
    : preset
      ? 'Add ' + preset.name
      : target.kind === 'create'
        ? 'Add a plugin'
        : 'Configure ' + name;
  const icon = target.kind === 'custom' ? target.profile.icon : builtin ? target.item.icon : null;
  const clues = [filled.homepage, builtin ? target.item.provider : (preset?.id ?? '')];
  return (
    <Dialog
      open
      title={title}
      busy={save.isPending}
      onClose={onClose}
      className="plugin-dialog"
      focusHeading
      resizable={target.kind === 'create'}
    >
      {choosing ? (
        <div className="plugin-form">
          <div className="plugin-form-scroll" data-dialog-scroll>
            <StartFrom
              available={available}
              removed={removed.data ?? []}
              onPick={setPicked}
              onAddBack={(key) => addBack.mutate(key)}
              addingBack={addBack.isPending}
              addBackError={addBack.error}
            />
          </div>
          <div className="dialog-actions">
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </div>
      ) : !draft ? (
        <p className="muted">Loading…</p>
      ) : (
        <form className="plugin-form" onSubmit={submit} noValidate>
          <div className="plugin-form-scroll" data-dialog-scroll>
            <fieldset className="plugin-form-body" disabled={save.isPending}>
              {target.kind === 'create' && !target.preset && (
                <div>
                  <Button variant="ghost" onClick={() => setPicked(undefined)}>
                    <ArrowLeft20Regular aria-hidden="true" />
                    All templates
                  </Button>
                </div>
              )}
              <FormSection
                title="About"
                aside={
                  <span className="plugin-look">
                    {onLook ? (
                      <button
                        type="button"
                        className="item-icon-button item-icon-labelled"
                        onClick={onLook}
                      >
                        <span className="item-icon-frame">
                          <ItemIcon icon={icon} name={name} clues={clues} />
                          <EditBadge />
                        </span>
                        <span className="item-icon-label">Edit icon</span>
                      </button>
                    ) : (
                      <ItemIcon icon={icon} name={name} clues={clues} />
                    )}
                  </span>
                }
              >
                <div className="plugin-form-grid">
                  <Field
                    label="Name"
                    value={draft.name}
                    required
                    wide
                    onChange={(value) => setDraft({ ...draft, name: value })}
                    placeholder={builtin ? target.item.name : 'Team handbook'}
                  />
                  <Field
                    label="Home page"
                    type="url"
                    value={filled.homepage}
                    wide
                    placeholder="https://example.com"
                    onChange={(value) =>
                      setDraft({
                        ...draft,
                        homepage: value === filled.homepage ? draft.homepage : value,
                      })
                    }
                  />
                  <Field
                    label="Description"
                    value={draft.description}
                    wide
                    multiline
                    placeholder="What people can look up through this plugin"
                    onChange={(value) => setDraft({ ...draft, description: value })}
                  />
                </div>
              </FormSection>
              <ConnectionSection
                draft={draft}
                setDraft={setDraft}
                tab={tab}
                setTab={setTab}
                parts={parts}
                filled={filled}
                builtin={builtin}
                preset={preset}
                groups={groups}
                scopeHelp={scopeHelp}
              />
            </fieldset>
          </div>
          {problem && (
            <p className="field-error" role="alert">
              {problem}
            </p>
          )}
          {save.error && <ServiceFailure error={save.error} />}
          <div className="dialog-actions">
            <Button type="button" variant="secondary" disabled={save.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" busy={save.isPending}>
              {target.kind === 'create' ? 'Add plugin' : 'Save'}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
