import { useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { McpApproval, McpTool } from '../../domain/media';
import type { ConnectorService } from '../../services/connectorService';
import type { ServiceError } from '../../services/errors';
import { Button } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { TaskListSquareLtr20Regular, Wrench20Regular } from '../../components/ui/appIcons';
import { PluginRow, PluginRows, PluginSection, StateChip } from './pluginLayout';

const toolKey = (tool: McpTool) => tool.server + '/' + tool.name;

/** Starting arguments for a tool: each field its input schema lists, with an empty value of the right type. */
export function argsTemplate(schema: unknown): string {
  const properties =
    schema && typeof schema === 'object'
      ? (schema as { properties?: unknown }).properties
      : undefined;
  if (!properties || typeof properties !== 'object') return '{}';
  const blank = (field: unknown) => {
    const type =
      field && typeof field === 'object' ? (field as { type?: unknown }).type : undefined;
    return type === 'number' || type === 'integer'
      ? 0
      : type === 'boolean'
        ? false
        : type === 'array'
          ? []
          : '';
  };
  return JSON.stringify(
    Object.fromEntries(Object.entries(properties).map(([name, field]) => [name, blank(field)])),
    null,
    2,
  );
}

/** The arguments as a JSON object, or the reason they are not one. */
function parseArgs(text: string): Record<string, unknown> | string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return 'Arguments must be a JSON object.';
  }
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : 'Arguments must be a JSON object.';
}

/** The form under a tool's row: its JSON arguments, Run and Cancel, then the result or that it waits for approval. */
function RunTool({
  tool,
  service,
  onClose,
}: {
  tool: McpTool;
  service: ConnectorService;
  onClose: () => void;
}) {
  const [args, setArgs] = useState(() => argsTemplate(tool.inputSchema));
  const [problem, setProblem] = useState('');
  const call = useMutation({
    mutationFn: (value: Record<string, unknown>) => service.mcpCall(tool.server, tool.name, value),
    retry: false,
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseArgs(args);
    setProblem(typeof parsed === 'string' ? parsed : '');
    if (typeof parsed !== 'string' && !call.isPending) call.mutate(parsed);
  };
  const id = 'mcp-args-' + toolKey(tool).replace(/[^a-z0-9]/gi, '-');
  return (
    <form className="plugin-below-form" onSubmit={submit}>
      <div className="form-field">
        <label htmlFor={id}>Arguments (JSON)</label>
        <textarea
          id={id}
          rows={4}
          value={args}
          spellCheck={false}
          onChange={(event) => setArgs(event.target.value)}
        />
      </div>
      <div className="connector-form-actions">
        <Button type="submit" busy={call.isPending}>
          Run {tool.name}
        </Button>
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
      {problem && (
        <p role="alert" className="field-error">
          {problem}
        </p>
      )}
      {call.data && (
        <div role="status">
          {call.data.status === 'pending' ? (
            <p className="muted">
              Sent to an administrator for approval. It runs once they approve it.
            </p>
          ) : (
            <pre className="token-secret">{JSON.stringify(call.data.result, null, 2)}</pre>
          )}
        </div>
      )}
      {call.error && <ServiceFailure error={call.error as ServiceError} />}
    </form>
  );
}

/** Channels › Tools: run a tool from an MCP server the administrator attached. Tools that change data wait for approval. */
export function ToolsSection({ service, admin }: { service: ConnectorService; admin: boolean }) {
  const tools = useQuery({
    queryKey: ['mcp-tools'],
    queryFn: ({ signal }) => service.mcpTools(signal),
  });
  const [open, setOpen] = useState<string | null>(null);
  return (
    <PluginSection
      id="mcp-tools"
      title="Tools"
      description="Run a tool from a connected system. Tools that change data wait for an administrator to approve them."
    >
      {tools.isPending ? (
        <LoadingState label="Loading tools…" />
      ) : tools.error ? (
        <ServiceFailure
          error={tools.error as ServiceError}
          onRetry={() => {
            void tools.refetch();
          }}
        />
      ) : tools.data.length === 0 ? (
        <p className="empty-state">
          {admin
            ? 'No tools yet. Add an MCP server under Connectors › MCP servers and allow its tools.'
            : 'No tools yet. An administrator can connect systems that offer tools.'}
        </p>
      ) : (
        <PluginRows label="Tools">
          {tools.data.map((tool) => (
            <PluginRow
              key={toolKey(tool)}
              icon={<Wrench20Regular aria-hidden="true" />}
              title={<code>{toolKey(tool)}</code>}
              hint={tool.description || 'No description.'}
              status={
                tool.readOnly ? (
                  <StateChip tone="good">Read only</StateChip>
                ) : (
                  <StateChip tone="warn">Needs approval</StateChip>
                )
              }
              below={
                open === toolKey(tool) && (
                  <RunTool tool={tool} service={service} onClose={() => setOpen(null)} />
                )
              }
            >
              {open !== toolKey(tool) && (
                <Button
                  variant="secondary"
                  aria-label={'Run ' + toolKey(tool)}
                  onClick={() => setOpen(toolKey(tool))}
                >
                  Run
                </Button>
              )}
            </PluginRow>
          ))}
        </PluginRows>
      )}
      {admin && <ApprovalsSection service={service} quiet />}
    </PluginSection>
  );
}

/** Tool calls waiting for an administrator. With `quiet`, nothing shows until a call is waiting. */
export function ApprovalsSection({
  service,
  quiet = false,
}: {
  service: ConnectorService;
  quiet?: boolean;
}) {
  const client = useQueryClient();
  const approvals = useQuery({
    queryKey: ['mcp-approvals'],
    queryFn: ({ signal }) => service.mcpApprovals(signal),
    refetchInterval: 15_000,
  });
  const decide = useMutation({
    mutationFn: (value: { id: string; approve: boolean }) =>
      service.mcpDecide(value.id, value.approve),
    retry: false,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['mcp-approvals'] });
    },
  });
  if (quiet && (approvals.isPending || approvals.error || approvals.data.length === 0)) return null;
  const busy = (id: string, approve: boolean) =>
    decide.isPending && decide.variables?.id === id && decide.variables.approve === approve;
  const body = approvals.isPending ? (
    <LoadingState label="Loading approvals…" />
  ) : approvals.error ? (
    <ServiceFailure
      error={approvals.error as ServiceError}
      onRetry={() => {
        void approvals.refetch();
      }}
    />
  ) : approvals.data.length === 0 ? (
    <p className="empty-state">Nothing is waiting. Calls to tools that change data appear here.</p>
  ) : (
    <PluginRows label="Waiting tool calls">
      {approvals.data.map((item: McpApproval) => (
        <PluginRow
          key={item.id}
          icon={<TaskListSquareLtr20Regular aria-hidden="true" />}
          title={<code>{item.server + '/' + item.tool}</code>}
          hint={'Requested ' + new Date(item.createdAt).toLocaleString()}
          below={
            <pre className="token-secret" aria-label="Arguments">
              {JSON.stringify(item.arguments, null, 2)}
            </pre>
          }
        >
          <Button
            busy={busy(item.id, true)}
            disabled={decide.isPending}
            onClick={() => decide.mutate({ id: item.id, approve: true })}
          >
            Approve and run
          </Button>
          <Button
            variant="secondary"
            busy={busy(item.id, false)}
            disabled={decide.isPending}
            onClick={() => decide.mutate({ id: item.id, approve: false })}
          >
            Reject
          </Button>
        </PluginRow>
      ))}
    </PluginRows>
  );
  return quiet ? (
    <div className="plugin-approvals">
      <h3 className="plugin-subheading">Waiting for approval</h3>
      {body}
      {decide.error && <ServiceFailure error={decide.error as ServiceError} />}
    </div>
  ) : (
    <PluginSection
      id="mcp-approvals"
      title="Approvals"
      description="Calls to tools that change data wait here. Check the arguments, then approve or reject."
    >
      {body}
      {decide.error && <ServiceFailure error={decide.error as ServiceError} />}
    </PluginSection>
  );
}
