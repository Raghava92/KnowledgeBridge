import { Link } from 'react-router-dom';
import { Button } from '../../components/primitives';
import type { ServiceError } from '../../services/errors';
import type { Integration } from '../../services/integrationService';
import type { PluginProfile } from '../../services/pluginService';
import { ADMIN_ONLY, PluginTile, pluginMenu } from './PluginTile';
import type { TileState } from './PluginTile';

/** The handlers behind a workspace plugin's tile. */
export type CustomPluginHandlers = {
  toggle: (enabled: boolean) => void;
  configure: () => void;
  sync: () => void;
  history: () => void;
  look: () => void;
  trash: () => void;
  connectAccount: () => void;
  disconnectAccount: () => void;
};

/** The host a plugin reads or calls, for its detail line; empty when the address does not parse. */
function hostOf(address: string | null | undefined): string {
  try {
    return address ? new URL(address).host : '';
  } catch {
    return '';
  }
}

/**
 * Where a workspace plugin stands. One that reads a JSON API is synced by the REST / JSON plugin, so it shares that sync's
 * state; one that runs through its MCP server is ready as soon as it is on.
 */
export function customState(
  plugin: PluginProfile,
  rest: Integration | undefined,
  admin: boolean,
): TileState {
  if (!plugin.enabled) return 'off';
  if (plugin.active === 'mcp') return 'ready';
  if (rest?.status === 'syncing') return 'syncing';
  return admin && rest?.status === 'error' ? 'error' : 'ready';
}

/**
 * A plugin the workspace set up itself, in the shared tile layout and with the same menu as a built-in plugin: Configure,
 * Sync now, Sync history, Change icon, Home page, Connect or Disconnect my account, and Move to Trash (listed but disabled
 * for people who are not administrators). Once it is on, everyone can ask with it; one that runs through MCP can also use
 * each person's own account.
 */
export function CustomPluginCard({
  plugin,
  rest,
  admin,
  busy,
  syncing,
  error,
  on,
}: {
  plugin: PluginProfile;
  rest: Integration | undefined;
  admin: boolean;
  busy: boolean;
  syncing: boolean;
  error?: ServiceError | null | undefined;
  on: CustomPluginHandlers;
}) {
  const state = customState(plugin, rest, admin);
  const viaMcp = plugin.active === 'mcp';
  const host = hostOf(viaMcp ? plugin.mcp?.url : plugin.api?.listUrl);
  const syncBlocked = !plugin.enabled
    ? 'Switch it on first'
    : viaMcp
      ? 'Uses its MCP server, so there is nothing to sync'
      : rest?.enabled !== true
        ? 'Switch on REST / JSON connectors first'
        : null;
  const menu = pluginMenu({
    ...(admin
      ? {
          configure: on.configure,
          sync: { run: on.sync, blocked: syncBlocked, running: syncing || state === 'syncing' },
          history: {
            open: on.history,
            blocked: viaMcp ? 'Uses its MCP server, so there is nothing to sync' : null,
          },
          icon: on.look,
        }
      : {}),
    homepage: plugin.homepage ?? null,
    ...(plugin.enabled && plugin.account === 'available' ? { connect: on.connectAccount } : {}),
    ...(plugin.account === 'linked' ? { disconnect: on.disconnectAccount } : {}),
    ...(admin ? { trash: on.trash } : { locked: ADMIN_ONLY }),
  });
  const warning =
    admin && plugin.enabled && !viaMcp && rest?.enabled !== true
      ? 'It syncs through REST / JSON connectors, which is off. Switch that plugin on to read it.'
      : null;
  const detail = [
    plugin.description,
    admin && host ? (viaMcp ? 'Tools from ' : 'Reads ') + host : '',
    plugin.account === 'linked' ? 'Your account is connected' : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const ask = (
    <Link
      className="button button-secondary"
      aria-label={'Ask with ' + plugin.name}
      to={'/?plugin=' + encodeURIComponent(plugin.key) + '&name=' + encodeURIComponent(plugin.name)}
    >
      Ask
    </Link>
  );
  return (
    <PluginTile
      name={plugin.name}
      icon={plugin.icon}
      clues={[plugin.homepage ?? '']}
      connection={plugin.active}
      toggle={admin ? { checked: plugin.enabled, disabled: busy, onChange: on.toggle } : undefined}
      state={state}
      detail={detail}
      warning={warning}
      error={error}
      menu={menu}
      actions={
        !plugin.enabled ? (
          admin ? (
            <Button
              variant="secondary"
              aria-label={'Configure ' + plugin.name}
              onClick={on.configure}
            >
              Configure
            </Button>
          ) : null
        ) : plugin.account === 'available' ? (
          <>
            {ask}
            <Button
              variant="secondary"
              aria-label={'Connect your ' + plugin.name + ' account'}
              onClick={on.connectAccount}
            >
              Connect
            </Button>
          </>
        ) : (
          ask
        )
      }
    />
  );
}
