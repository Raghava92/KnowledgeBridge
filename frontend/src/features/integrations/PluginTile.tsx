import type { ReactNode } from 'react';
import {
  Add20Regular,
  ArrowSync20Regular,
  Delete20Regular,
  Edit20Regular,
  History20Regular,
  Image20Regular,
  Key20Regular,
  Open20Regular,
  PlugConnected20Regular,
  PlugDisconnected20Regular,
  Warning16Regular,
} from '../../components/ui/appIcons';
import { ItemIcon } from '../../components/ui/ItemIcon';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import type { OverflowItem } from '../../components/ui/OverflowMenu';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Switch } from '../../components/ui/Switch';
import type { ServiceError } from '../../services/errors';

/** The on/off switch an administrator sees on an added plugin. */
export type TileSwitch = {
  checked: boolean;
  disabled: boolean;
  onChange: (enabled: boolean) => void;
};

/** Every plugin tile says where it stands with exactly one of these, whatever kind of plugin it is. */
export type TileState =
  'available' | 'off' | 'setup-needed' | 'not-connected' | 'ready' | 'syncing' | 'error';
/** The chip text of each state, as people read it on the tile. */
export const stateLabels: Record<TileState, string> = {
  available: 'Available',
  off: 'Off',
  'setup-needed': 'Setup needed',
  'not-connected': 'Not connected',
  ready: 'Ready',
  syncing: 'Syncing',
  error: 'Needs attention',
};
/** The chip colour of each state (the shared status chip styles). */
const chipStates: Record<TileState, string> = {
  available: 'idle',
  off: 'idle',
  'setup-needed': 'warning',
  'not-connected': 'idle',
  ready: 'connected',
  syncing: 'syncing',
  error: 'error',
};

/**
 * What a tile's actions menu can hold. Every added plugin passes the same entries, so every menu has the same shape; an
 * entry that does not apply right now is shown disabled with the reason ({@code blocked}) instead of disappearing.
 */
export type MenuSpec = {
  add?: () => void;
  configure?: () => void;
  /** Administrators: the sign-in app a built-in plugin's accounts connect through. */
  signIn?: () => void;
  sync?: { run: () => void; blocked?: string | null; running?: boolean };
  history?: { open: () => void; blocked?: string | null };
  icon?: () => void;
  homepage?: string | null;
  connect?: () => void;
  disconnect?: () => void;
  trash?: () => void;
  /**
   * For people who are not administrators: Configure, Sync now and Move to Trash are still listed, disabled, with this
   * reason, so every menu has the same shape and says who can do it.
   */
  locked?: string;
};

/** Why a person who is not an administrator sees Configure, Sync now and Move to Trash disabled. */
export const ADMIN_ONLY = 'Only an administrator can do this';

/** The administrator entries as a person who is not an administrator sees them: listed, disabled, with the reason. */
function lockedItems(reason: string): { top: OverflowItem[]; trash: OverflowItem } {
  const none = () => undefined;
  return {
    top: [
      {
        label: 'Configure',
        icon: <Edit20Regular aria-hidden="true" />,
        disabled: true,
        hint: reason,
        onSelect: none,
      },
      {
        label: 'Sync now',
        icon: <ArrowSync20Regular aria-hidden="true" />,
        disabled: true,
        hint: reason,
        onSelect: none,
      },
    ],
    trash: {
      label: 'Move to Trash',
      icon: <Delete20Regular aria-hidden="true" />,
      disabled: true,
      hint: reason,
      onSelect: none,
    },
  };
}

/**
 * The menu items, always in this order: Add or Configure, Sync now, Sync history, Change icon, Home page, Connect or
 * Disconnect my account, Trash.
 */
export function pluginMenu(spec: MenuSpec): OverflowItem[] {
  const items: OverflowItem[] = [];
  const locked = spec.locked ? lockedItems(spec.locked) : null;
  if (locked) items.push(...locked.top);
  if (spec.add)
    items.push({ label: 'Add…', icon: <Add20Regular aria-hidden="true" />, onSelect: spec.add });
  if (spec.configure)
    items.push({
      label: 'Configure',
      icon: <Edit20Regular aria-hidden="true" />,
      onSelect: spec.configure,
    });
  if (spec.signIn)
    items.push({
      label: 'Sign-in app',
      icon: <Key20Regular aria-hidden="true" />,
      onSelect: spec.signIn,
    });
  if (spec.sync)
    items.push({
      label: spec.sync.running ? 'Syncing…' : 'Sync now',
      icon: <ArrowSync20Regular aria-hidden="true" />,
      disabled: Boolean(spec.sync.blocked) || Boolean(spec.sync.running),
      ...(spec.sync.blocked ? { hint: spec.sync.blocked } : {}),
      onSelect: spec.sync.run,
    });
  if (spec.history)
    items.push({
      label: 'Sync history',
      icon: <History20Regular aria-hidden="true" />,
      disabled: Boolean(spec.history.blocked),
      ...(spec.history.blocked ? { hint: spec.history.blocked } : {}),
      onSelect: spec.history.open,
    });
  if (spec.icon)
    items.push({
      label: 'Change icon',
      icon: <Image20Regular aria-hidden="true" />,
      onSelect: spec.icon,
    });
  if (spec.homepage) {
    const url = spec.homepage;
    items.push({
      label: 'Home page',
      icon: <Open20Regular aria-hidden="true" />,
      onSelect: () => {
        window.open(url, '_blank', 'noopener,noreferrer');
      },
    });
  }
  if (spec.connect) {
    items.push({
      label: 'Connect my account',
      icon: <PlugConnected20Regular aria-hidden="true" />,
      onSelect: spec.connect,
    });
  }
  if (spec.disconnect)
    items.push({
      label: 'Disconnect my account',
      icon: <PlugDisconnected20Regular aria-hidden="true" />,
      danger: true,
      onSelect: spec.disconnect,
    });
  if (spec.trash)
    items.push({
      label: 'Move to Trash',
      icon: <Delete20Regular aria-hidden="true" />,
      danger: true,
      onSelect: spec.trash,
    });
  if (locked) items.push(locked.trash);
  return items;
}

/**
 * The one layout every plugin tile uses, built in, added or available to add:
 * 1. icon, name, the connection in use (API or MCP) and, for administrators, the switch;
 * 2. a status chip ({@link TileState}) and one line of detail, then a warning when something needs attention;
 * 3. what went wrong with the last action on this plugin, here on its own tile;
 * 4. one main action (Add, Configure, Connect or Ask), then the actions menu, always last and on the right.
 */
export function PluginTile({
  name,
  icon,
  clues,
  connection,
  toggle,
  state,
  detail,
  warning,
  error,
  actions,
  menu,
}: {
  name: string;
  icon: string | null | undefined;
  clues: string[];
  connection: 'api' | 'mcp';
  toggle?: TileSwitch | undefined;
  state: TileState;
  detail: string;
  warning?: string | null | undefined;
  error?: ServiceError | null | undefined;
  actions: ReactNode;
  menu: OverflowItem[];
}) {
  return (
    <article className="integration-card plugin-card" aria-label={name} data-state={state}>
      <header className="plugin-card-head">
        <ItemIcon icon={icon ?? null} name={name} clues={clues} />
        <h2 title={name}>{name}</h2>
        <span
          className="plugin-connection-badge"
          title={connection === 'mcp' ? 'Uses an MCP server' : 'Uses an API'}
        >
          {connection === 'mcp' ? 'MCP' : 'API'}
        </span>
        {toggle && (
          <Switch
            label={'Enable ' + name}
            checked={toggle.checked}
            disabled={toggle.disabled}
            onChange={toggle.onChange}
            onHint="Disable for all"
            offHint="Enable for all"
          />
        )}
      </header>
      <p className="plugin-card-meta">
        <span className="status-chip" data-state={chipStates[state]}>
          {stateLabels[state]}
        </span>
        {detail && <span className="plugin-card-detail">{detail}</span>}
      </p>
      {warning && (
        <p role="alert" className="plugin-health">
          <Warning16Regular aria-hidden="true" />
          {warning}
        </p>
      )}
      {error && (
        <div className="plugin-card-error">
          <ServiceFailure error={error} />
        </div>
      )}
      <div className="plugin-card-actions">
        {actions}
        {menu.length > 0 && (
          <OverflowMenu variant="ghost" label={'Actions for ' + name} items={menu} />
        )}
      </div>
    </article>
  );
}
