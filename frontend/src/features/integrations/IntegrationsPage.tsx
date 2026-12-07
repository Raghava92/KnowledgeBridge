import { lazy, Suspense, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePageAction } from '../search/usePageAction';
import { useQuery } from '@tanstack/react-query';
import type { Integration } from '../../services/integrationService';
import type { PluginProfile } from '../../services/pluginService';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { PageHeader } from '../../components/ui/PageHeader';
import { Button } from '../../components/primitives';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { ConnectorsPanel } from './ConnectorsPanel';
import { ChannelsPanel } from './ChannelsPanel';
import { pluginGuides } from './pluginGuides';
import { TabGuide } from '../../components/ui/TabGuide';
import { PluginHistory } from './PluginCard';
import { PluginDialog, builtInNames } from './PluginDialog';
import { Presence } from '../../motion/Presence';
import type { PluginTarget } from './PluginDialog';
import { PluginTrash } from './PluginTrash';
import { PluginsTab, usePluginLists } from './PluginsTab';
import type { TileRequests } from './PluginsTab';
import { usePluginActions } from './pluginActions';
import { LookDialog } from '../../components/ui/LookDialog';
import { Add20Regular, Delete20Regular } from '../../components/ui/appIcons';
import { Tabs } from '../../components/primitives';
import { ActionConfirmDialog } from '../../components/ui/ActionConfirmDialog';

const DevelopersPanel = lazy(() =>
  import('./DevelopersPanel').then((module) => ({ default: module.DevelopersPanel })),
);
const scopeHelp: Record<Integration['provider'], string> = {
  teams: 'Team/Channel (Engineering/General), meetings, recordings or meeting:<join URL>',
  rest: 'REST connector names from the Connectors tab',
  gmail: 'Gmail searches (label:INBOX newer_than:30d)',
  onedrive: 'root, a folder path (Documents/Policies) or site:<host>:/sites/<name>',
  outlook: 'Mail folders: inbox, sentitems, archive or a folder ID',
  slack: 'Channel names (#general); invite the app to each channel first',
  github: 'Repositories (organization/repository)',
  confluence: 'Space keys (ENG)',
  jira: 'Project keys (SUP)',
  drive: 'Folder IDs, or root for My Drive; audio and video are transcribed',
};
const returnMessages: Record<string, string> = {
  'invalid-state': 'The sign-in expired or was already used. Start the connection again.',
  'exchange-failed': 'The provider did not accept the sign-in. Start the connection again.',
  'access-denied': 'Access was not granted.',
};
/** The plugin whose icon is being changed. */
type Styling = {
  key: string;
  name: string;
  defaultName: string;
  icon?: string | null | undefined;
  custom: boolean;
};
type History = { item: Integration; title: string; key: string };

const customStyling = (plugin: PluginProfile): Styling => ({
  key: plugin.key,
  name: plugin.name,
  defaultName: plugin.name,
  icon: plugin.icon,
  custom: true,
});
const builtinStyling = (item: Integration): Styling => ({
  key: item.provider,
  name: item.name,
  defaultName: builtInNames[item.provider] ?? item.name,
  icon: item.icon,
  custom: false,
});

type Section = 'plugins' | 'channels' | 'connectors' | 'developers';
const isSection = (id: string): id is Section =>
  ['plugins', 'channels', 'connectors', 'developers'].includes(id);

/** A notice left by a provider's sign-in page when it sends the person back here (?connected or ?error). */
function useReturnNotice(setNotice: (message: string) => void) {
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const error = query.get('error');
    const connected = query.get('connected');
    if (error) setNotice(returnMessages[error] ?? 'The connection could not be completed.');
    else if (connected) setNotice('Account connected.');
    if (error || connected) window.history.replaceState(null, '', window.location.pathname);
  }, [setNotice]);
}

/** The dialogs the tiles open: Add or Configure, Change icon, Sync history and Move to Trash. */
function PluginOverlays({
  target,
  setTarget,
  styling,
  setStyling,
  history,
  setHistory,
  trashing,
  setTrashing,
  act,
  lists,
  groups,
  onNotice,
}: {
  target: PluginTarget | null;
  setTarget: (target: PluginTarget | null) => void;
  styling: Styling | null;
  setStyling: (styling: Styling | null) => void;
  history: History | null;
  setHistory: (history: History | null) => void;
  trashing: { key: string; name: string } | null;
  setTrashing: (value: { key: string; name: string } | null) => void;
  act: ReturnType<typeof usePluginActions>;
  lists: ReturnType<typeof usePluginLists>;
  groups: Array<{ value: string; label: string }>;
  onNotice: (message: string) => void;
}) {
  const { integrations } = useServices();
  const lookFor = (open: PluginTarget) =>
    open.kind === 'custom'
      ? customStyling(open.profile)
      : open.kind === 'builtin'
        ? builtinStyling(open.item)
        : null;
  return (
    <>
      <LookDialog
        open={Boolean(styling)}
        title={styling ? 'Icon for ' + styling.name : 'Icon'}
        withName={false}
        name={styling?.name ?? ''}
        defaultName={styling?.defaultName ?? ''}
        icon={styling?.icon}
        clues={styling ? [styling.key] : []}
        busy={act.look.isPending}
        {...(act.look.error ? { error: act.look.error.message } : {})}
        onClose={() => {
          if (!act.look.isPending) setStyling(null);
        }}
        onSave={(value) => {
          if (styling)
            act.look.mutate(
              { key: styling.key, custom: styling.custom, look: value },
              { onSuccess: () => setStyling(null) },
            );
        }}
      />
      <Presence>
        {target && (
          <PluginDialog
            key="plugin"
            target={target}
            groups={groups}
            available={lists.available}
            scopeHelp={target.kind === 'builtin' ? scopeHelp[target.item.provider] : ''}
            onClose={() => setTarget(null)}
            onSaved={(message) => {
              setTarget(null);
              onNotice(message);
            }}
            onLook={
              target.kind === 'custom' || (target.kind === 'builtin' && integrations?.setLook)
                ? () => {
                    act.look.reset();
                    setTarget(null);
                    setStyling(lookFor(target));
                  }
                : undefined
            }
          />
        )}
      </Presence>
      <Presence>
        {integrations && history && (
          <PluginHistory
            key="sync-history"
            title={history.title}
            item={
              (lists.result.data ?? []).find((item) => item.provider === history.item.provider) ??
              history.item
            }
            service={integrations}
            onClose={() => setHistory(null)}
            retrying={act.syncNow.isPending}
            onRetry={() =>
              act.syncNow.mutate({ provider: history.item.provider, key: history.key })
            }
          />
        )}
      </Presence>
      <ActionConfirmDialog
        open={trashing !== null}
        title="Move plugin to Trash?"
        description="You can restore it from Trash at any time."
        subject={trashing?.name ?? ''}
        confirmLabel="Move to Trash"
        busy={act.toTrash.isPending}
        error={act.toTrash.error && <ServiceFailure error={act.toTrash.error} />}
        onClose={() => setTrashing(null)}
        onConfirm={() => {
          if (trashing) act.toTrash.mutate(trashing, { onSuccess: () => setTrashing(null) });
        }}
      />
    </>
  );
}

/** The Plugins page: Plugins (added, then available to add), Channels, Connectors (administrators) and Developers, last. */
export function IntegrationsPage() {
  const { access, plugins, connectors } = useServices();
  const { user } = useSession();
  const admin = user?.role === 'ADMIN';
  const [target, setTarget] = useState<PluginTarget | null>(null);
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState('');
  const [history, setHistory] = useState<History | null>(null);
  const [styling, setStyling] = useState<Styling | null>(null);
  const [trashing, setTrashing] = useState<{ key: string; name: string } | null>(null);
  const [tab, setTab] = useState<Section>('plugins');
  const navigate = useNavigate();
  const showTrash = useLocation().pathname === '/plugins/trash';
  const act = usePluginActions(setNotice);
  const lists = usePluginLists(admin, filter, !showTrash);
  useReturnNotice(setNotice);
  const sections: Array<{ id: Section; label: string }> = [
    { id: 'plugins', label: 'Plugins' },
    { id: 'channels', label: 'Channels' },
    ...(admin && connectors ? [{ id: 'connectors' as const, label: 'Connectors' }] : []),
    { id: 'developers', label: 'Developers' },
  ];
  const configure = (next: PluginTarget) => {
    setNotice('');
    setTarget(next);
  };
  usePageAction({
    chat: () => setTab('channels'),
    assistants: () => setTab('developers'),
    developers: () => setTab('developers'),
    ...(admin && connectors ? { connectors: () => setTab('connectors') } : {}),
    ...(admin && plugins
      ? {
          add: () => {
            if (showTrash) void navigate('/plugins');
            configure({ kind: 'create' });
          },
          trash: () => {
            setTarget(null);
            void navigate('/plugins/trash');
          },
        }
      : {}),
  });
  const groups = useQuery({
    queryKey: ['integration-groups', user?.id],
    enabled: !showTrash && admin && Boolean(access),
    queryFn: ({ signal }) => (access ? access.groups(signal) : Promise.resolve([])),
  });
  const groupName = (id: string | null | undefined) =>
    id ? (groups.data?.find((entry) => entry.id === id)?.name ?? id) : null;
  const open: TileRequests = {
    configure,
    history: (item, title, key) => setHistory({ item, title, key }),
    look: (entry) => {
      act.look.reset();
      setStyling(
        entry.kind === 'custom' ? customStyling(entry.plugin) : builtinStyling(entry.item),
      );
    },
    trash: (key, name) => {
      act.toTrash.reset();
      setTrashing({ key, name });
    },
  };
  if (showTrash)
    return admin && plugins ? (
      <PluginTrash
        service={plugins}
        onClose={() => {
          void navigate('/plugins');
        }}
        onNotice={setNotice}
      />
    ) : (
      <div className="page-stack">
        <PageHeader title="Plugins in Trash" />
        <p className="muted">Plugin administration is not connected for this workspace.</p>
      </div>
    );
  return (
    <div className="page-stack plugins-page">
      <PageHeader
        eyebrow="Workspace plugins"
        title="Plugins"
        description="Bring company knowledge from your existing tools."
        action={
          admin && plugins ? (
            <div className="page-actions">
              <Button onClick={() => configure({ kind: 'create' })}>
                <Add20Regular aria-hidden="true" />
                Add plugin
              </Button>
              <Button
                variant="secondary"
                className="is-trash"
                onClick={() => {
                  void navigate('/plugins/trash');
                }}
              >
                <Delete20Regular aria-hidden="true" />
                Trash
              </Button>
            </div>
          ) : undefined
        }
      />
      <Tabs
        label="Plugin sections"
        tabs={sections}
        value={tab}
        onChange={(id) => {
          if (isSection(id)) setTab(id);
        }}
      />
      <TabGuide key={tab} guide={pluginGuides[tab]} />
      {notice && (
        <p role="status" className="success-notice">
          {notice}
        </p>
      )}
      {tab === 'plugins' && (
        <PluginsTab
          admin={admin}
          filter={filter}
          onFilter={setFilter}
          lists={lists}
          act={act}
          groupName={groupName}
          open={open}
        />
      )}
      {tab === 'channels' && <ChannelsPanel />}
      {tab === 'connectors' && admin && connectors && <ConnectorsPanel />}
      {tab === 'developers' && (
        <Suspense fallback={<LoadingState label="Loading…" />}>
          <DevelopersPanel />
        </Suspense>
      )}
      <PluginOverlays
        target={target}
        setTarget={setTarget}
        styling={styling}
        setStyling={setStyling}
        history={history}
        setHistory={setHistory}
        trashing={trashing}
        setTrashing={setTrashing}
        act={act}
        lists={lists}
        onNotice={setNotice}
        groups={(groups.data ?? []).map((group) => ({ value: group.id, label: group.name }))}
      />
    </div>
  );
}
