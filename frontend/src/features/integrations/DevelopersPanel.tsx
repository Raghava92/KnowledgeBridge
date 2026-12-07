import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ActionConfirmDialog, Button, Select, Tabs } from '../../components/primitives';
import {
  Alert20Regular,
  Gauge20Regular,
  Globe20Regular,
  Key20Regular,
  Library20Regular,
  Link20Regular,
  PlugConnected20Regular,
  Rocket20Regular,
} from '../../components/ui/appIcons';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import type { ApiToken, CreatedToken, DeveloperStatus, TokenOwner } from '../../domain/media';
import type { ConnectorService } from '../../services/connectorService';
import type { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import {
  CopyButton,
  CopyValue,
  PluginNotice,
  PluginRow,
  PluginRows,
  PluginSection,
  StateChip,
} from './pluginLayout';
import { DoorChip, McpSection, RestApiSection, SdkSection, doorIcons } from './DeveloperDocs';
import { WebhooksSection } from './WebhooksSection';

type Section = 'overview' | 'tokens' | 'rest' | 'sdks' | 'mcp' | 'webhooks';
const sections: ReadonlyArray<{ id: Section; label: string; icon: ReactNode }> = [
  { id: 'overview', label: 'Overview', icon: <Rocket20Regular aria-hidden="true" /> },
  { id: 'tokens', label: 'Access tokens', icon: <Key20Regular aria-hidden="true" /> },
  { id: 'rest', label: 'REST API', icon: <Globe20Regular aria-hidden="true" /> },
  { id: 'sdks', label: 'SDKs', icon: <Library20Regular aria-hidden="true" /> },
  { id: 'mcp', label: 'MCP', icon: <PlugConnected20Regular aria-hidden="true" /> },
];
const webhooksTab = {
  id: 'webhooks' as const,
  label: 'Webhooks',
  icon: <Alert20Regular aria-hidden="true" />,
};
const validity = [30, 90, 180, 365].map((days) => ({ value: String(days), label: days + ' days' }));
const offHint = (name: string) => `Off. Set ${name}=true on the server, then restart it.`;

/** Developers › Overview: whether each door is open, the limits and address, and the three steps to a first call. */
function Overview({
  status,
  base,
  go,
}: {
  status: DeveloperStatus | undefined;
  base: string;
  go: (section: Section) => void;
}) {
  return (
    <>
      <PluginSection
        id="dev-status"
        title="Status"
        description="Whether other apps and AI assistants can reach this server."
      >
        <PluginRows label="Developer status">
          <PluginRow
            icon={doorIcons.rest}
            title="REST API"
            status={<DoorChip on={status?.apiEnabled} />}
            hint={
              status?.apiEnabled === false ? offHint('KB_PUBLIC_API_ENABLED') : base + '/api/v1'
            }
          >
            <Button variant="secondary" aria-label="REST API details" onClick={() => go('rest')}>
              Details
            </Button>
          </PluginRow>
          <PluginRow
            icon={doorIcons.mcp}
            title="MCP server"
            status={<DoorChip on={status?.mcpEnabled} />}
            hint={status?.mcpEnabled === false ? offHint('KB_MCP_SERVER_ENABLED') : base + '/mcp'}
          >
            <Button variant="secondary" aria-label="MCP set-up" onClick={() => go('mcp')}>
              Set up
            </Button>
          </PluginRow>
          <PluginRow
            icon={<Gauge20Regular aria-hidden="true" />}
            title="Rate limit"
            hint={(status?.perMinute ?? 60) + ' calls a minute per person'}
          />
          <PluginRow
            icon={<Link20Regular aria-hidden="true" />}
            title="Server address"
            hint="Used in every sample. KB_PUBLIC_URL on the server sets it."
          >
            <CopyValue value={base} label="server address" />
          </PluginRow>
        </PluginRows>
      </PluginSection>
      <PluginSection id="dev-start" title="Get started">
        <ol className="dev-steps">
          <li>
            <div className="dev-step">
              <span>Create an access token. It is shown once.</span>
              <Button variant="secondary" onClick={() => go('tokens')}>
                Create token
              </Button>
            </div>
          </li>
          <li>
            <div className="dev-step">
              <span>
                Store it in an environment variable named <code>KB_TOKEN</code>. Never put it in
                code, URLs or logs.
              </span>
            </div>
          </li>
          <li>
            <div className="dev-step">
              <span>Call the REST API, use an SDK, or connect an AI assistant over MCP.</span>
              <Button variant="secondary" onClick={() => go('sdks')}>
                See samples
              </Button>
            </div>
          </li>
        </ol>
      </PluginSection>
    </>
  );
}

/** The token just created, shown once with Copy, Test against the API and Done. */
function CreatedNotice({
  created,
  apiOn,
  service,
  onDone,
}: {
  created: CreatedToken;
  apiOn: boolean;
  service: ConnectorService;
  onDone: () => void;
}) {
  const check = useMutation<TokenOwner, ServiceError, string>({
    mutationFn: (secret) => service.checkToken(secret),
    retry: false,
  });
  return (
    <div role="status" className="success-notice token-created">
      <p>Copy this token now. It is not shown again.</p>
      <p className="token-secret">{created.secret}</p>
      <div className="page-actions">
        <CopyButton text={created.secret} label="Copy token" />
        {apiOn && (
          <Button
            variant="secondary"
            busy={check.isPending}
            onClick={() => check.mutate(created.secret)}
          >
            Test
          </Button>
        )}
        <Button variant="ghost" onClick={onDone}>
          Done
        </Button>
      </div>
      {check.data && (
        <p className="muted">
          Works. Signed in as {check.data.name} ({check.data.email}).
        </p>
      )}
      {check.error && <ServiceFailure error={check.error} />}
    </div>
  );
}

/** One saved token: its prefix, when it expires and was last used, and Revoke. */
function TokenRow({ token, onRevoke }: { token: ApiToken; onRevoke: () => void }) {
  const expired = new Date(token.expiresAt).getTime() < Date.now();
  return (
    <PluginRow
      icon={<Key20Regular aria-hidden="true" />}
      title={token.name}
      hint={
        `${token.prefix}… · expires ${new Date(token.expiresAt).toLocaleDateString()} · ` +
        (token.lastUsedAt
          ? 'last used ' + new Date(token.lastUsedAt).toLocaleString()
          : 'never used')
      }
      status={
        <StateChip tone={expired ? 'bad' : 'good'}>{expired ? 'Expired' : 'Active'}</StateChip>
      }
    >
      <Button
        variant="secondary"
        className="destructive-action"
        aria-label={'Revoke ' + token.name}
        onClick={onRevoke}
      >
        Revoke
      </Button>
    </PluginRow>
  );
}

/** Developers › Access tokens: create one (shown once, with a check that it works), list them and revoke them. */
function TokensSection({
  service,
  status,
}: {
  service: ConnectorService;
  status: DeveloperStatus | undefined;
}) {
  const client = useQueryClient();
  const tokens = useQuery<ApiToken[], ServiceError>({
    queryKey: ['api-tokens'],
    queryFn: ({ signal }) => service.tokens(signal),
  });
  const [name, setName] = useState('');
  const [days, setDays] = useState('90');
  const [created, setCreated] = useState<CreatedToken | null>(null);
  const [revoking, setRevoking] = useState<ApiToken | null>(null);
  const refresh = () => client.invalidateQueries({ queryKey: ['api-tokens'] });
  const create = useMutation<CreatedToken, ServiceError, void>({
    mutationFn: () => service.createToken(name.trim(), Number(days)),
    retry: false,
    onSuccess: async (value) => {
      setCreated(value);
      setName('');
      await refresh();
    },
  });
  const revoke = useMutation<void, ServiceError, number>({
    mutationFn: (id) => service.revokeToken(id),
    retry: false,
    onSuccess: async () => {
      setRevoking(null);
      await refresh();
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() && !create.isPending) create.mutate();
  };
  return (
    <PluginSection
      id="dev-tokens"
      title="Access tokens"
      description="A token acts as you and reads only what you can read. Use one token per app, so you can revoke it alone."
    >
      {created && (
        <CreatedNotice
          created={created}
          apiOn={status?.apiEnabled === true}
          service={service}
          onDone={() => setCreated(null)}
        />
      )}
      <PluginRows label="New token">
        <PluginRow
          icon={<Key20Regular aria-hidden="true" />}
          title="New token"
          hint="Name it after the app that will use it."
        >
          <form className="plugin-inline-form" onSubmit={submit}>
            <input
              aria-label="Token name"
              value={name}
              maxLength={80}
              placeholder="Sales assistant"
              onChange={(event) => setName(event.target.value)}
            />
            <Select label="Valid for" value={days} onChange={setDays} options={validity} />
            <Button type="submit" busy={create.isPending} disabled={!name.trim()}>
              Create token
            </Button>
          </form>
        </PluginRow>
      </PluginRows>
      {create.error && <ServiceFailure error={create.error} />}
      <h3 className="plugin-subheading">Your tokens</h3>
      {tokens.isPending ? (
        <LoadingState label="Loading tokens…" />
      ) : tokens.error ? (
        <ServiceFailure
          error={tokens.error}
          onRetry={() => {
            void tokens.refetch();
          }}
        />
      ) : tokens.data.length === 0 ? (
        <p className="empty-state">No tokens yet.</p>
      ) : (
        <PluginRows label="Your tokens">
          {tokens.data.map((token) => (
            <TokenRow
              key={token.id}
              token={token}
              onRevoke={() => {
                revoke.reset();
                setRevoking(token);
              }}
            />
          ))}
        </PluginRows>
      )}
      <ActionConfirmDialog
        open={revoking !== null}
        title="Revoke token?"
        subject={revoking?.name ?? ''}
        description="Apps using it stop working at once. This cannot be undone."
        confirmLabel="Revoke"
        busy={revoke.isPending}
        error={revoke.error && <ServiceFailure error={revoke.error} />}
        onClose={() => setRevoking(null)}
        onConfirm={() => {
          if (revoking) revoke.mutate(revoking.id);
        }}
      />
    </PluginSection>
  );
}

/**
 * Plugins › Developers: everything another app needs to use KnowledgeBridge, in sub-tabs. Overview (what is on, and how
 * to start), Access tokens, REST API, SDKs and MCP, all with this server's address filled in, and Webhooks for admins.
 */
export function DevelopersPanel() {
  const { connectors, webhooks } = useServices();
  const { user } = useSession();
  const tabs = user?.role === 'ADMIN' && webhooks ? [...sections, webhooksTab] : sections;
  const [section, setSection] = useState<Section>('overview');
  const status = useQuery<DeveloperStatus, ServiceError>({
    queryKey: ['developer-status', user?.id],
    enabled: Boolean(connectors),
    staleTime: 60_000,
    queryFn: ({ signal }) => connectors!.developer(signal),
  });
  const base = status.data?.publicUrl ?? window.location.origin;
  return (
    <div className="plugin-tab dev-panel">
      <Tabs label="Developer sections" tabs={tabs} value={section} onChange={setSection} />
      {!connectors && (
        <PluginNotice title="Not connected to a server">
          Status and access tokens appear when this app runs with a KnowledgeBridge server. The
          samples below work as they are.
        </PluginNotice>
      )}
      {connectors && status.isPending && <LoadingState label="Loading developer settings…" />}
      {status.error && (
        <ServiceFailure
          error={status.error}
          onRetry={() => {
            void status.refetch();
          }}
        />
      )}
      {section === 'overview' && <Overview status={status.data} base={base} go={setSection} />}
      {section === 'tokens' &&
        (connectors ? (
          <TokensSection service={connectors} status={status.data} />
        ) : (
          <p className="empty-state">Tokens need a connected KnowledgeBridge server.</p>
        ))}
      {section === 'rest' && <RestApiSection status={status.data} base={base} />}
      {section === 'sdks' && <SdkSection base={base} />}
      {section === 'mcp' && <McpSection status={status.data} base={base} />}
      {section === 'webhooks' && webhooks && <WebhooksSection service={webhooks} />}
    </div>
  );
}
