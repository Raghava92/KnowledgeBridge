import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Integration } from '../../services/integrationService';
import type { PluginProfile } from '../../services/pluginService';
import type { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { SearchField } from '../../components/ui/SearchField';
import { matchesSearch } from '../../domain/search';
import type { PluginPreset } from '../../domain/pluginPresets';
import { PluginCard } from './PluginCard';
import { CustomPluginCard } from './CustomPluginCard';
import { AccountDialog } from './AccountDialog';
import { SignInAppDialog } from './SignInAppDialog';
import { PresetCard, presetsToAdd } from './PluginPresets';
import type { PluginTarget } from './PluginDialog';
import type { usePluginActions } from './pluginActions';

/** A plugin in the "Added plugins" list: built in, or set up by the workspace. */
export type Entry =
  { kind: 'builtin'; item: Integration } | { kind: 'custom'; plugin: PluginProfile };

const entryName = (entry: Entry) =>
  entry.kind === 'builtin' ? entry.item.name : entry.plugin.name;
const searchText = (entry: Entry) =>
  entry.kind === 'builtin'
    ? [entry.item.name, entry.item.provider, ...entry.item.scopes].join(' ')
    : [entry.plugin.name, entry.plugin.description ?? '', entry.plugin.key].join(' ');

/**
 * The plugins this person sees: administrators see every one, others only those switched on and ready to use (a built-in
 * plugin still waiting for its sign-in app is left out, since nobody could connect to it). Built-in and workspace
 * plugins share one alphabetical list (switching one on or off never moves its card), and administrators also get the
 * ready templates not added yet.
 */
export function usePluginLists(admin: boolean, filter: string, enabled: boolean) {
  const { integrations, plugins } = useServices();
  const { user } = useSession();
  const result = useQuery<Integration[], ServiceError>({
    queryKey: ['integrations', user?.id],
    queryFn: ({ signal }) => (integrations ? integrations.list(signal) : Promise.resolve([])),
    enabled: enabled && Boolean(integrations),
    refetchInterval: (query) =>
      enabled && query.state.data?.some((item) => item.status === 'syncing') ? 3000 : false,
  });
  const custom = useQuery<PluginProfile[], ServiceError>({
    queryKey: ['custom-plugins', user?.id],
    enabled: enabled && Boolean(plugins),
    queryFn: ({ signal }) => (plugins ? plugins.custom(signal) : Promise.resolve([])),
  });
  const shown = (result.data ?? []).filter(
    (item) => admin || (item.enabled === true && item.signIn !== 'missing'),
  );
  const own = (custom.data ?? []).filter((item) => admin || item.enabled);
  const entries: Entry[] = [
    ...shown.map((item) => ({ kind: 'builtin' as const, item })),
    ...own.map((plugin) => ({ kind: 'custom' as const, plugin })),
  ]
    .filter((entry) => matchesSearch(searchText(entry), filter))
    .sort((a, b) => entryName(a).localeCompare(entryName(b), undefined, { sensitivity: 'base' }));
  const available = admin && plugins ? presetsToAdd([...(custom.data ?? []), ...shown]) : [];
  return {
    result,
    custom,
    entries,
    available,
    rest: (result.data ?? []).find((item) => item.provider === 'rest'),
    availableShown: available.filter((preset) =>
      matchesSearch(preset.name + ' ' + preset.description + ' ' + preset.id, filter),
    ),
  };
}

/** What the tiles hand back to the page: open a dialog for this plugin. */
export type TileRequests = {
  configure: (target: PluginTarget) => void;
  history: (item: Integration, title: string, key: string) => void;
  look: (
    target: { kind: 'builtin'; item: Integration } | { kind: 'custom'; plugin: PluginProfile },
  ) => void;
  trash: (key: string, name: string) => void;
};

/** One added plugin's tile, wired to the shared actions; its errors show on it. */
function EntryTile({
  entry,
  rest,
  admin,
  act,
  groupName,
  open,
  onConnectAccount,
  onSignInApp,
}: {
  entry: Entry;
  rest: Integration | undefined;
  admin: boolean;
  act: ReturnType<typeof usePluginActions>;
  groupName: (id: string | null | undefined) => string | null;
  open: TileRequests;
  onConnectAccount: (plugin: PluginProfile) => void;
  onSignInApp: (item: Integration) => void;
}) {
  const { integrations, plugins } = useServices();
  const syncingKey = act.syncNow.isPending ? act.syncNow.variables?.key : undefined;
  if (entry.kind === 'custom') {
    const plugin = entry.plugin;
    return (
      <CustomPluginCard
        plugin={plugin}
        rest={rest}
        admin={admin}
        error={act.tiles.errors[plugin.key]}
        busy={act.customToggle.isPending && act.customToggle.variables?.key === plugin.key}
        syncing={syncingKey === plugin.key}
        on={{
          toggle: (enabled) => act.customToggle.mutate({ key: plugin.key, enabled }),
          configure: () => open.configure({ kind: 'custom', profile: plugin }),
          sync: () => act.syncNow.mutate({ provider: 'rest', key: plugin.key }),
          history: () => {
            if (rest) open.history(rest, plugin.name, plugin.key);
          },
          look: () => open.look({ kind: 'custom', plugin }),
          trash: () => open.trash(plugin.key, plugin.name),
          connectAccount: () => onConnectAccount(plugin),
          disconnectAccount: () =>
            act.account.unlink.mutate({ key: plugin.key, name: plugin.name }),
        }}
      />
    );
  }
  const item = entry.item;
  return (
    <PluginCard
      item={item}
      admin={admin}
      group={groupName(item.groupId)}
      error={act.tiles.errors[item.provider]}
      syncing={syncingKey === item.provider}
      can={{
        toggle: Boolean(integrations?.setEnabled),
        configure: true,
        signin: Boolean(integrations?.saveSignInApp),
        sync: Boolean(integrations?.sync),
        connect: Boolean(integrations?.connect) && !act.connect.isPending,
        disconnect: Boolean(integrations?.disconnect) && !act.disconnect.isPending,
        history: Boolean(integrations?.runs),
        trash: Boolean(plugins) && !act.toTrash.isPending,
        look: Boolean(integrations?.setLook),
      }}
      on={{
        toggle: (enabled) => act.availability.mutate({ provider: item.provider, enabled }),
        configure: () => open.configure({ kind: 'builtin', item }),
        signin: () => onSignInApp(item),
        sync: () => act.syncNow.mutate({ provider: item.provider, key: item.provider }),
        connect: () => act.connect.mutate(item.provider),
        disconnect: () => act.disconnect.mutate(item.provider),
        history: () => open.history(item, item.name, item.provider),
        look: () => open.look({ kind: 'builtin', item }),
        trash: () => open.trash(item.provider, item.name),
      }}
    />
  );
}

/**
 * The Plugins tab: search, then "Added plugins" (built in and the workspace's own, every tile with the same menu), then,
 * for administrators, "Available to add": ready templates that open the same form as Configure.
 */
export function PluginsTab({
  admin,
  filter,
  onFilter,
  lists,
  act,
  groupName,
  open,
}: {
  admin: boolean;
  filter: string;
  onFilter: (value: string) => void;
  lists: ReturnType<typeof usePluginLists>;
  act: ReturnType<typeof usePluginActions>;
  groupName: (id: string | null | undefined) => string | null;
  open: TileRequests;
}) {
  const { integrations } = useServices();
  const { result, custom, entries, availableShown, rest } = lists;
  const add = (preset: PluginPreset) => open.configure({ kind: 'create', preset });
  const [linking, setLinking] = useState<PluginProfile | null>(null);
  const link = act.account.link;
  const closeLink = () => {
    setLinking(null);
    link.reset();
  };
  const [signingIn, setSigningIn] = useState<Integration | null>(null);
  return (
    <div className="plugins-list">
      <div className="plugin-search">
        <SearchField label="Search plugins" value={filter} onChange={onFilter} />
      </div>
      {!integrations ? (
        <p className="empty-state">Plugin services are not configured for this workspace.</p>
      ) : result.isPending ? (
        <LoadingState label="Loading plugins…" />
      ) : result.error ? (
        <ServiceFailure
          error={result.error}
          onRetry={() => {
            void result.refetch();
          }}
        />
      ) : (
        <>
          <section className="plugin-group" aria-labelledby="plugins-added">
            <div className="plugin-group-head">
              <h2 id="plugins-added">{admin ? 'Added plugins' : 'Your plugins'}</h2>
              <span className="muted">
                {entries.length} {entries.length === 1 ? 'plugin' : 'plugins'}
              </span>
            </div>
            {custom.error && (
              <ServiceFailure
                error={custom.error}
                onRetry={() => {
                  void custom.refetch();
                }}
              />
            )}
            {entries.length > 0 ? (
              <div className="integration-grid">
                {entries.map((entry) => (
                  <EntryTile
                    key={
                      entry.kind === 'builtin' ? entry.item.provider : 'custom-' + entry.plugin.key
                    }
                    entry={entry}
                    rest={rest}
                    admin={admin}
                    act={act}
                    groupName={groupName}
                    open={open}
                    onConnectAccount={setLinking}
                    onSignInApp={setSigningIn}
                  />
                ))}
              </div>
            ) : (
              <p className="muted">
                {filter.trim()
                  ? `No added plugins match “${filter.trim()}”.`
                  : 'No plugins are switched on for this workspace.'}
              </p>
            )}
          </section>
          {availableShown.length > 0 && (
            <section className="plugin-group" aria-labelledby="plugins-available">
              <div className="plugin-group-head">
                <h2 id="plugins-available">Available to add</h2>
                <span className="muted">
                  Ready templates: fill in the site and key, then they work like any plugin.
                </span>
              </div>
              <div className="integration-grid">
                {availableShown.map((preset) => (
                  <PresetCard
                    key={'preset-' + preset.id}
                    preset={preset}
                    onSetUp={() => add(preset)}
                  />
                ))}
              </div>
            </section>
          )}
        </>
      )}
      {linking && (
        <AccountDialog
          name={linking.name}
          homepage={linking.homepage}
          busy={link.isPending}
          error={link.error}
          onClose={closeLink}
          onConnect={(token) =>
            link.mutate({ key: linking.key, name: linking.name, token }, { onSuccess: closeLink })
          }
        />
      )}
      {signingIn && (
        <SignInAppDialog
          item={signingIn}
          items={result.data ?? []}
          onClose={() => setSigningIn(null)}
          onSaved={(message) => {
            setSigningIn(null);
            act.notify(message);
          }}
        />
      )}
    </div>
  );
}
