import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { ADMIN_ONLY, PluginTile, pluginMenu } from './PluginTile';
import type { TileState } from './PluginTile';
import type { ServiceError } from '../../services/errors';
import type {
  Integration,
  IntegrationRun,
  IntegrationService,
} from '../../services/integrationService';

const syncMessages: Record<string, string> = {
  unauthorized: 'The provider refused the saved sign-in. Connect the account again.',
  'rate-limited': 'The provider is limiting requests.',
  'source-failed': 'Some sources or items could not be read. See Sync history.',
  'not-connected': 'Connect an account first.',
  'internal-error': 'The sync stopped unexpectedly.',
};

/**
 * The sign-in app each built-in plugin's accounts connect through: its name at the provider and the server settings that can
 * hold it (see backend/config/local.properties.example). Administrators can also store it on the plugin (Set up sign-in).
 */
const signInApps: Partial<Record<Integration['provider'], { name: string; setting: string }>> = {
  github: { name: 'GitHub', setting: 'KB_GITHUB' },
  slack: { name: 'Slack', setting: 'KB_SLACK' },
  confluence: { name: 'Atlassian', setting: 'KB_ATLASSIAN' },
  jira: { name: 'Atlassian', setting: 'KB_ATLASSIAN' },
  drive: { name: 'Google Workspace', setting: 'KB_GOOGLE' },
  gmail: { name: 'Google Workspace', setting: 'KB_GOOGLE' },
  teams: { name: 'Microsoft 365', setting: 'KB_MICROSOFT' },
  outlook: { name: 'Microsoft 365', setting: 'KB_MICROSOFT' },
  onedrive: { name: 'Microsoft 365', setting: 'KB_MICROSOFT' },
};

/** Where the sign-in app goes when this server cannot store one from the page. */
const serverSettingsHint = (setting: string) =>
  `Set ${setting}_CLIENT_ID and ${setting}_CLIENT_SECRET on the server, then restart it.`;

/** What a card can do and the handlers behind it. */
export type PluginAction =
  | 'toggle'
  | 'configure'
  | 'signin'
  | 'sync'
  | 'connect'
  | 'disconnect'
  | 'history'
  | 'trash'
  | 'look';

/** "3 sources · into Engineering · Synced 18/11, 14:02": what an administrator needs at a glance, on one line. */
function pluginMeta(item: Integration, admin: boolean, group: string | null) {
  const sources = item.scopes.length
    ? item.scopes.length + (item.scopes.length === 1 ? ' source' : ' sources')
    : 'No sources';
  const synced = item.lastSyncedAt
    ? 'Synced ' +
      new Date(item.lastSyncedAt).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : 'Never synced';
  return [admin ? sources : null, admin && group ? 'into ' + group : null, synced]
    .filter(Boolean)
    .join(' · ');
}

/** The health line: a rate-limit pause or a run of failures, in plain words; null when the plugin is healthy. */
function health(item: Integration) {
  if (item.retryAfter) {
    const until = new Date(item.retryAfter).toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
    return 'Paused by the provider until ' + until;
  }
  if (item.status === 'error') {
    const reason = syncMessages[item.message ?? ''] ?? 'The last sync failed.';
    return (item.failureStreak ?? 0) > 1
      ? `${reason} Failed ${item.failureStreak} times in a row.`
      : reason;
  }
  return null;
}

/** Whether people sign in with their own account: the server says so; older servers imply it for all but REST / JSON. */
export function needsSignIn(item: Integration): boolean {
  return item.signIn ? item.signIn !== 'none' : item.provider !== 'rest';
}

/**
 * Where a built-in plugin stands, one state for everyone: switched off, waiting for its OAuth application on the server,
 * waiting for this person's account, syncing, failing (administrators only), or ready.
 */
export function builtinState(item: Integration, admin: boolean): TileState {
  const connected = !needsSignIn(item) || item.connection?.status === 'connected';
  if (item.enabled !== true) return 'off';
  if (item.signIn === 'missing') return 'setup-needed';
  if (!connected) return 'not-connected';
  if (item.status === 'syncing') return 'syncing';
  return admin && item.status === 'error' ? 'error' : 'ready';
}

/** Why Sync now cannot run yet, in the words the menu shows; null when it can. */
function syncBlocked(item: Integration, state: TileState): string | null {
  if (state === 'off') return 'Switch it on first';
  if (state === 'setup-needed') return 'Set up its sign-in app first';
  if (state === 'not-connected') return 'Connect your account first';
  if (item.active === 'mcp') return 'Uses its MCP server, so there is nothing to sync';
  const grouped = Boolean(item.groupId) || Object.keys(item.sourceGroups ?? {}).length > 0;
  return grouped && item.scopes.length > 0 ? null : 'Choose sources and a group in Configure first';
}

/**
 * A built-in plugin in the shared tile layout. Everyone who can see it (it is on) connects their own account, then asks with
 * it; administrators also switch it on and off and have the full menu: Configure, Sync now, Sync history, Change icon and
 * Move to Trash. What went wrong with its last action shows on this tile.
 */
export function PluginCard({
  item,
  admin,
  group,
  can,
  on,
  error,
  syncing = false,
}: {
  item: Integration;
  admin: boolean;
  group: string | null;
  error?: ServiceError | null | undefined;
  /** A Sync now for this plugin is on its way to the server. */
  syncing?: boolean;
  can: Record<PluginAction, boolean>;
  on: Record<Exclude<PluginAction, 'toggle'>, () => void> & { toggle: (enabled: boolean) => void };
}) {
  const state = builtinState(item, admin);
  const personal = needsSignIn(item);
  const connected = !personal || item.connection?.status === 'connected';
  const app = signInApps[item.provider];
  const detail =
    state === 'setup-needed'
      ? !admin
        ? 'Not ready yet. An administrator needs to set up its sign-in.'
        : can.signin
          ? `Needs its ${app?.name ?? item.name} sign-in app before people can connect their accounts.`
          : serverSettingsHint(app?.setting ?? 'KB_' + item.provider.toUpperCase())
      : state === 'not-connected' && !can.connect
        ? 'Connecting accounts is not available on this server.'
        : pluginMeta(item, admin, group);
  const menu = pluginMenu({
    ...(admin ? { configure: on.configure } : {}),
    ...(admin && app && can.signin ? { signIn: on.signin } : {}),
    ...(admin
      ? {
          sync: {
            run: on.sync,
            running: item.status === 'syncing' || syncing,
            blocked: can.sync ? syncBlocked(item, state) : 'Not available on this server',
          },
        }
      : {}),
    ...(admin && can.history ? { history: { open: on.history } } : {}),
    ...(admin && can.look ? { icon: on.look } : {}),
    ...(personal && connected && can.disconnect ? { disconnect: on.disconnect } : {}),
    ...(admin && can.trash ? { trash: on.trash } : {}),
    ...(admin ? {} : { locked: ADMIN_ONLY }),
  });
  // One main action, as on every tile: Set up sign-in or Configure while it cannot be used, Connect until the account is
  // linked, then Ask.
  const main =
    state === 'setup-needed' && admin && can.signin ? (
      <Button
        variant="secondary"
        aria-label={'Set up sign-in for ' + item.name}
        onClick={on.signin}
      >
        Set up sign-in
      </Button>
    ) : state === 'off' || state === 'setup-needed' ? (
      admin ? (
        <Button
          variant="secondary"
          aria-label={'Configure ' + item.name}
          disabled={!can.configure}
          onClick={on.configure}
        >
          Configure
        </Button>
      ) : null
    ) : state === 'not-connected' ? (
      can.connect ? (
        <Button
          variant="secondary"
          aria-label={'Connect my ' + item.name + ' account'}
          onClick={on.connect}
        >
          Connect
        </Button>
      ) : null
    ) : (
      <Link
        className="button button-secondary"
        aria-label={'Ask with ' + item.name}
        to={
          '/?plugin=' + encodeURIComponent(item.provider) + '&name=' + encodeURIComponent(item.name)
        }
      >
        Ask
      </Link>
    );
  return (
    <PluginTile
      name={item.name}
      icon={item.icon}
      clues={[item.provider]}
      connection={item.active ?? 'api'}
      toggle={
        admin
          ? { checked: item.enabled === true, disabled: !can.toggle, onChange: on.toggle }
          : undefined
      }
      state={state}
      detail={detail}
      warning={admin ? health(item) : null}
      error={error}
      menu={menu}
      actions={main}
    />
  );
}

const outcomeLabels: Record<string, string> = {
  ok: 'Completed',
  'source-failed': 'Completed with failures',
  'rate-limited': 'Paused by the provider',
  unauthorized: 'Sign-in refused',
  'not-connected': 'Not connected',
  'internal-error': 'Stopped',
  interrupted: 'Interrupted by a restart',
};

/** One run in the history: when and how it started, its outcome and counts, then what it could not read. */
function RunRow({ run }: { run: IntegrationRun }) {
  const when = new Date(run.startedAt).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  const counts = [
    run.created && run.created + ' added',
    run.updated && run.updated + ' updated',
    run.removed && run.removed + ' removed',
    run.unchanged && run.unchanged + ' unchanged',
    run.skippedSources &&
      run.skippedSources + ' unchanged ' + (run.skippedSources === 1 ? 'source' : 'sources'),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <li className="plugin-run" data-outcome={run.finishedAt ? (run.outcome ?? 'ok') : 'running'}>
      <div className="plugin-run-head">
        <strong>
          {run.finishedAt ? (outcomeLabels[run.outcome ?? 'ok'] ?? run.outcome) : 'Running'}
        </strong>
        <span>
          {when} · {run.trigger === 'scheduled' ? 'scheduled' : 'started by hand'}
        </span>
      </div>
      <p className="plugin-run-counts">{counts || 'Nothing changed'}</p>
      {run.failures.length > 0 && (
        <ul className="plugin-run-failures" aria-label="Could not read">
          {run.failures.map((failure, index) => (
            <li key={index}>
              <code>{failure.item ? failure.source + ' › ' + failure.item : failure.source}</code>
              <span>{failure.code}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * A plugin's sync history: its last runs with their counts and failures, and Sync now (which also retries what failed).
 * A plugin of the workspace's own that reads a JSON API is read by the REST / JSON sync, so it shows that sync's runs under
 * its own name ({@code title}).
 */
export function PluginHistory({
  item,
  title,
  service,
  onClose,
  onRetry,
  retrying,
}: {
  item: Integration | null;
  title?: string;
  service: IntegrationService;
  onClose: () => void;
  onRetry: () => void;
  retrying: boolean;
}) {
  const runs = useQuery<IntegrationRun[], ServiceError>({
    queryKey: ['integration-runs', item?.provider],
    enabled: Boolean(item && service.runs),
    queryFn: ({ signal }) =>
      item && service.runs ? service.runs(item.provider, signal) : Promise.resolve([]),
    refetchInterval: (query) => (query.state.data?.some((run) => !run.finishedAt) ? 2000 : false),
  });
  if (!item) return null;
  const failed = runs.data?.[0]?.failures.length ?? 0;
  const shared = title && title !== item.name;
  return (
    <Dialog
      open
      title={(title ?? item.name) + ' sync history'}
      description={
        shared
          ? `The last 20 runs of the ${item.name} sync, which reads this plugin.`
          : 'The last 20 runs, newest first.'
      }
      onClose={onClose}
    >
      <div className="dialog-body">
        {runs.isPending ? (
          <LoadingState label="Loading sync history…" />
        ) : runs.error ? (
          <ServiceFailure error={runs.error} />
        ) : runs.data.length === 0 ? (
          <p className="muted">No syncs yet.</p>
        ) : (
          <ul className="plugin-runs">
            {runs.data.map((run) => (
              <RunRow key={run.id} run={run} />
            ))}
          </ul>
        )}
        <div className="dialog-actions">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button busy={retrying} disabled={item.status === 'syncing'} onClick={onRetry}>
            {failed ? 'Retry failed items' : 'Sync now'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
