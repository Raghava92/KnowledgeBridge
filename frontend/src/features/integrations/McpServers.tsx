import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { McpServer, McpServerInput, McpTool } from '../../domain/media';
import type { ConnectorService } from '../../services/connectorService';
import type { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import {
  ActionConfirmDialog,
  Button,
  Dialog,
  MultiSelect,
  OverflowMenu,
  Presence,
  Switch,
} from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import {
  Add20Regular,
  Delete20Regular,
  Edit20Regular,
  Server20Regular,
} from '../../components/ui/appIcons';
import { Field, FormSection } from './PluginFields';
import { PluginRow, PluginRows, PluginSection, StateChip } from './pluginLayout';
import { shortAddress } from './RestConnectors';

type ServerForm = {
  name: string;
  url: string;
  secret: string;
  groups: string[];
  tools: string;
  enabled: boolean;
};
const blankServer: ServerForm = {
  name: '',
  url: '',
  secret: '',
  groups: ['kb-all'],
  tools: '',
  enabled: true,
};
const names = (value: string) => [
  ...new Set(
    value
      .split(/[\n,]/)
      .map((part) => part.trim())
      .filter(Boolean),
  ),
];

/** Why the server cannot be saved yet, or an empty string. */
function serverProblem(form: ServerForm, editing: boolean): string {
  if (!editing && !/^[a-z0-9][a-z0-9-]{1,39}$/.test(form.name.trim())) {
    return 'Enter a name of 2 to 40 lowercase letters, digits and dashes, such as tickets.';
  }
  if (!/^https:\/\/\S+$/i.test(form.url.trim()))
    return 'Enter the endpoint URL, starting with https://.';
  return form.groups.length === 0 ? 'Choose at least one group that may use its tools.' : '';
}

/** The groups an MCP server's tools are offered to: a picker when the workspace's groups can be listed, else ids. */
function GroupsField({
  value,
  onChange,
}: {
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const { access } = useServices();
  const { user } = useSession();
  const groups = useQuery({
    queryKey: ['integration-groups', user?.id],
    enabled: Boolean(access),
    queryFn: ({ signal }) => (access ? access.groups(signal) : Promise.resolve([])),
  });
  if (!access || groups.error) {
    return (
      <Field
        label="Groups"
        value={value.join(', ')}
        onChange={(text) => onChange(names(text))}
        hint="Group ids separated by commas, such as kb-all."
      />
    );
  }
  return (
    <div className="form-field plugin-field">
      <span className="field-label">Groups</span>
      <MultiSelect
        label="Groups"
        values={value}
        onChange={onChange}
        empty="No group"
        options={(groups.data ?? []).map((group) => ({ value: group.id, label: group.name }))}
      />
      <p className="muted plugin-field-hint">Only people in these groups are offered its tools.</p>
    </div>
  );
}

/** Add or edit one MCP server. The token is write-only: blank keeps the saved one. */
function ServerDialog({
  start,
  editing,
  service,
  onClose,
}: {
  start: ServerForm;
  editing: McpServer | null;
  service: ConnectorService;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [form, setForm] = useState<ServerForm>(start);
  const [problem, setProblem] = useState('');
  const save = useMutation<McpServer, ServiceError, McpServerInput>({
    mutationFn: (input) => service.mcpSave(input),
    retry: false,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['mcp-servers'] });
      onClose();
    },
  });
  const set = (key: 'name' | 'url' | 'secret' | 'tools') => (value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const wrong = serverProblem(form, Boolean(editing));
    setProblem(wrong);
    if (wrong || save.isPending) return;
    save.mutate({
      name: form.name.trim(),
      url: form.url.trim(),
      secret: form.secret || null,
      groups: form.groups,
      allowedTools: names(form.tools),
      enabled: form.enabled,
    });
  };
  return (
    <Dialog
      open
      title={editing ? 'Edit ' + editing.name : 'Add an MCP server'}
      busy={save.isPending}
      onClose={onClose}
      className="plugin-dialog"
      focusHeading
    >
      <form className="plugin-form" onSubmit={submit} noValidate>
        <div className="plugin-form-scroll" data-dialog-scroll>
          <fieldset className="plugin-form-body" disabled={save.isPending}>
            <FormSection title="Server">
              <div className="plugin-form-grid">
                {editing ? (
                  <p className="muted plugin-field--wide">
                    Name: <code>{editing.name}</code>
                  </p>
                ) : (
                  <Field
                    label="Name"
                    value={form.name}
                    required
                    onChange={set('name')}
                    placeholder="tickets"
                  />
                )}
                <Field
                  label="Endpoint URL"
                  type="url"
                  value={form.url}
                  required
                  wide
                  onChange={set('url')}
                  placeholder="https://mcp.example.com/mcp"
                  hint="Streamable HTTP over HTTPS. Private and local addresses are refused."
                />
                <Field
                  label="Bearer token"
                  type="password"
                  value={form.secret}
                  onChange={set('secret')}
                  hint={
                    editing?.hasSecret
                      ? 'Blank keeps the saved token.'
                      : 'Leave blank when the server needs no token.'
                  }
                />
              </div>
            </FormSection>
            <FormSection title="Who and what">
              <div className="plugin-form-grid">
                <GroupsField
                  value={form.groups}
                  onChange={(groups) => setForm((current) => ({ ...current, groups }))}
                />
                <Field
                  label="Allowed tools"
                  value={form.tools}
                  wide
                  onChange={set('tools')}
                  placeholder="search_tickets, create_ticket"
                  hint="Tool names separated by commas. Only these are offered. Test the server to see what it has."
                />
                <div className="setting-row plugin-field--wide">
                  <span>On</span>
                  <Switch
                    label="Server on"
                    checked={form.enabled}
                    onChange={(enabled) => setForm((current) => ({ ...current, enabled }))}
                  />
                </div>
              </div>
            </FormSection>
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
            {editing ? 'Save' : 'Add server'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** A server's state in one word: off, its last test failed, it answered, or it has not been tested. */
function ServerChip({ server }: { server: McpServer }) {
  if (!server.enabled) return <StateChip tone="neutral">Off</StateChip>;
  if (server.lastError)
    return (
      <StateChip tone="bad" title={server.lastError}>
        Failed
      </StateChip>
    );
  return server.protocolVersion ? (
    <StateChip tone="good" title={'Protocol ' + server.protocolVersion}>
      Working
    </StateChip>
  ) : (
    <StateChip tone="neutral">Not tested</StateChip>
  );
}

/** What a test found, under the server's row: the last error, or each tool and whether it is allowed. */
function ServerFindings({ server, tools }: { server: McpServer; tools: McpTool[] | undefined }) {
  if (!tools && !server.lastError) return null;
  return (
    <div className="connector-details">
      {server.lastError && <p className="field-error">Last test failed: {server.lastError}</p>}
      {tools &&
        (tools.length === 0 ? (
          <p className="muted">The server offers no tools.</p>
        ) : (
          <ul className="resource-sublist">
            {tools.map((tool) => (
              <li key={tool.name}>
                <code>{tool.name}</code>{' '}
                {server.allowedTools.includes(tool.name) ? 'allowed' : 'not allowed'}
                {tool.readOnly ? ', read only' : ', changes data (needs approval)'}
                {tool.description ? ': ' + tool.description : ''}
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

/** Connectors › MCP servers: systems whose tools people can run, limited to chosen tools and groups. */
export function McpServersSection({ service }: { service: ConnectorService }) {
  const client = useQueryClient();
  const servers = useQuery<McpServer[], ServiceError>({
    queryKey: ['mcp-servers'],
    queryFn: ({ signal }) => service.mcpServers(signal),
  });
  const [found, setFound] = useState<Record<string, McpTool[]>>({});
  const [editing, setEditing] = useState<{ start: ServerForm; item: McpServer | null } | null>(
    null,
  );
  const [removing, setRemoving] = useState<string | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ['mcp-servers'] });
  const test = useMutation<McpTool[], ServiceError, string>({
    mutationFn: (name) => service.mcpTest(name),
    retry: false,
    onSuccess: async (tools, name) => {
      setFound((current) => ({ ...current, [name]: tools }));
      await refresh();
    },
    onError: async () => {
      await refresh();
    },
  });
  const remove = useMutation<void, ServiceError, string>({
    mutationFn: (name) => service.mcpRemove(name),
    retry: false,
    onSuccess: async () => {
      setRemoving(null);
      await refresh();
    },
  });
  const edit = (item: McpServer) =>
    setEditing({
      item,
      start: {
        name: item.name,
        url: item.url,
        secret: '',
        groups: item.groups,
        tools: item.allowedTools.join(', '),
        enabled: item.enabled,
      },
    });
  return (
    <PluginSection
      id="mcp-servers"
      title="MCP servers"
      description="Systems whose tools people can run from Channels › Tools. Only allowed tools are offered, to the groups you choose."
      action={
        <Button onClick={() => setEditing({ start: blankServer, item: null })}>
          <Add20Regular aria-hidden="true" />
          Add server
        </Button>
      }
    >
      {servers.isPending ? (
        <LoadingState label="Loading MCP servers…" />
      ) : servers.error ? (
        <ServiceFailure
          error={servers.error}
          onRetry={() => {
            void servers.refetch();
          }}
        />
      ) : servers.data.length === 0 ? (
        <p className="empty-state">No MCP servers yet.</p>
      ) : (
        <PluginRows label="MCP servers">
          {servers.data.map((item) => (
            <PluginRow
              key={item.name}
              icon={<Server20Regular aria-hidden="true" />}
              title={item.name}
              status={<ServerChip server={item} />}
              hint={
                shortAddress(item.url) +
                ' · ' +
                item.allowedTools.length +
                (item.allowedTools.length === 1 ? ' tool' : ' tools') +
                ' allowed · ' +
                item.groups.length +
                (item.groups.length === 1 ? ' group' : ' groups')
              }
              below={<ServerFindings server={item} tools={found[item.name]} />}
            >
              <Button
                variant="secondary"
                aria-label={'Test ' + item.name}
                busy={test.isPending && test.variables === item.name}
                onClick={() => test.mutate(item.name)}
              >
                Test
              </Button>
              <OverflowMenu
                label={'Actions for ' + item.name}
                variant="ghost"
                items={[
                  {
                    label: 'Edit',
                    icon: <Edit20Regular aria-hidden="true" />,
                    onSelect: () => edit(item),
                  },
                  {
                    label: 'Remove',
                    icon: <Delete20Regular aria-hidden="true" />,
                    danger: true,
                    onSelect: () => {
                      remove.reset();
                      setRemoving(item.name);
                    },
                  },
                ]}
              />
            </PluginRow>
          ))}
        </PluginRows>
      )}
      {test.error && <ServiceFailure error={test.error} />}
      <Presence>
        {editing && (
          <ServerDialog
            key="mcp-dialog"
            start={editing.start}
            editing={editing.item}
            service={service}
            onClose={() => setEditing(null)}
          />
        )}
      </Presence>
      <ActionConfirmDialog
        open={removing !== null}
        title="Remove MCP server?"
        subject={removing ?? ''}
        description="Its tools stop being offered at once."
        confirmLabel="Remove"
        busy={remove.isPending}
        error={remove.error && <ServiceFailure error={remove.error} />}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) remove.mutate(removing);
        }}
      />
    </PluginSection>
  );
}
