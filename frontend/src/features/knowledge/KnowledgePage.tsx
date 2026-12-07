import { Presence } from '../../motion/Presence';
import { openMetadata } from '../../components/ui/MetadataDialog';
import { lazy, Suspense, useCallback, useDeferredValue, useMemo, useState } from 'react';
import {
  Add20Regular,
  ArrowLeft20Regular,
  Chat20Regular,
  Delete20Regular,
  Edit20Regular,
  FolderArrowRight20Regular,
  Merge20Regular,
  Info20Regular,
} from '../../components/ui/appIcons';
import {
  DeleteFolderDialog,
  FolderBreadcrumbs,
  FolderDialog,
  FolderGrid,
  KnowledgeBulkActions,
  MergeFolderDialog,
  MoveDialog,
  MoveFolderDialog,
} from './FolderBrowser';
import { Pager } from '../../components/ui/Pager';
import { useFolders } from './folders';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import type { KnowledgeListItem } from '../../domain/knowledge';
import type { Folder } from '../../services/folderService';
import { ServiceError as RequestError } from '../../services/errors';
import type { ServiceError } from '../../services/errors';
import type { IndexStatus } from '../../services/knowledgeService';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { PageHeader } from '../../components/ui/PageHeader';
import { SearchField } from '../../components/ui/SearchField';
import { Select } from '../../components/ui/Select';
import { Surface } from '../../components/ui/Surface';
import { Dialog } from '../../components/primitives';
import { Button } from '../../components/primitives';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import { LoadingState } from '../../components/ui/Feedback';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { Tabs } from '../../components/primitives';
import { MaintenanceTab } from './MaintenanceTab';
import { TextMatches } from './TextMatches';
import { usePageAction } from '../search/usePageAction';
import { KnowledgeTable } from './KnowledgeTable';
import type { KnowledgeAction } from './KnowledgeTable';
import { useRefreshKnowledge } from './queries';
import { matchesSearch } from '../../domain/search';

const DuplicatesPanel = lazy(() =>
  import('./DuplicatesPanel').then((module) => ({ default: module.DuplicatesPanel })),
);
const PrivacyPanel = lazy(() =>
  import('../privacy/PrivacyPanel').then((module) => ({ default: module.PrivacyPanel })),
);
type View = 'knowledge' | 'maintenance' | 'duplicates' | 'privacy';

/** A knowledge folder's own page: the same list, limited to that folder, with its subfolders. */
export function FolderPage() {
  const { id = '' } = useParams();
  return <KnowledgePage key={id} folderId={id} />;
}

/**
 * Company knowledge. At the top level it shows folders first and the items filed in none; inside a folder, its
 * subfolders and items. Searching or filtering looks across every folder.
 */
const statusOptions = [
  { value: 'all', label: 'All statuses' },
  { value: 'completed', label: 'Completed' },
  { value: 'pending', label: 'Pending' },
  { value: 'processing', label: 'Processing' },
  { value: 'failed', label: 'Failed' },
];
const retrievalOptions = [
  { value: 'all', label: 'All sources' },
  { value: 'unlocked', label: 'Unlocked' },
  { value: 'locked', label: 'Locked' },
];
const isStatus = (value: string): value is 'all' | KnowledgeListItem['status'] =>
  value === 'all' ||
  value === 'completed' ||
  value === 'pending' ||
  value === 'processing' ||
  value === 'failed';

/** Company knowledge, or one folder of it: search (folders and items), folder tiles, then the item table. */
export function KnowledgePage({ folderId = null }: { folderId?: string | null }) {
  const { knowledge, trash, access, duplicates, privacy, folders: folderService } = useServices();
  const folderList = useFolders();
  const allFolders = useMemo(() => folderList.data ?? [], [folderList.data]);
  const here = folderId ? (allFolders.find((folder) => folder.id === folderId) ?? null) : null;
  const navigate = useNavigate();
  const [editingFolder, setEditingFolder] =
    useState<Parameters<typeof FolderDialog>[0]['editing']>(null);
  const [deletingFolder, setDeletingFolder] = useState(false);
  const [mergingFolder, setMergingFolder] = useState(false);
  const [movingFolder, setMovingFolder] = useState(false);
  const [moving, setMoving] = useState<KnowledgeListItem | null>(null);
  const pathOf = useCallback(
    (id: string) => allFolders.find((folder) => folder.id === id)?.path ?? 'a folder',
    [allFolders],
  );
  // The top level has tabs (?tab=…): the list, Index & search, Duplicates and Privacy, each shown when its service is connected.
  const [params, setParams] = useSearchParams();
  const views: Array<{ id: View; label: string }> = folderId
    ? []
    : [
        { id: 'knowledge', label: 'Knowledge' },
        ...(access ? [{ id: 'maintenance' as const, label: 'Index & search' }] : []),
        ...(duplicates ? [{ id: 'duplicates' as const, label: 'Duplicates' }] : []),
        ...(privacy ? [{ id: 'privacy' as const, label: 'Privacy' }] : []),
      ];
  const view: View = views.find((item) => item.id === params.get('tab'))?.id ?? 'knowledge';
  const setView = useCallback(
    (next: View) =>
      setParams(
        (current) => {
          const out = new URLSearchParams(current);
          out.delete('action');
          if (next === 'knowledge') out.delete('tab');
          else out.set('tab', next);
          return out;
        },
        { replace: true },
      ),
    [setParams],
  );
  usePageAction(
    !folderId && access
      ? { index: () => setView('maintenance'), roster: () => setView('knowledge') }
      : {},
  );
  const { user } = useSession();
  const indexQuery = useQuery<IndexStatus, ServiceError>({
    queryKey: ['gbrain-index', user?.id],
    queryFn: ({ signal }) => knowledge.indexStatus!(signal),
    enabled: Boolean(knowledge.indexStatus),
    refetchInterval: (query) => (query.state.data?.enabled === false ? false : 3000),
    refetchIntervalInBackground: false,
  });
  const probe = useMutation<void, ServiceError>({
    mutationFn: () => knowledge.probeIndex!(),
    retry: false,
  });
  const synchronize = useMutation<void, ServiceError>({
    mutationFn: () => knowledge.syncIndex!(),
    onSuccess: () => {
      void indexQuery.refetch();
    },
    retry: false,
  });
  const refresh = useRefreshKnowledge();
  const client = useQueryClient();
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState<'all' | KnowledgeListItem['status']>('all');
  const [retrieval, setRetrieval] = useState<'all' | 'locked' | 'unlocked'>('all');
  const deferredFilter = useDeferredValue(filter);
  // One page of the list at a time, with arrows, like Activity and Analytics.
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [pickedItems, setPickedItems] = useState<ReadonlySet<string>>(new Set());
  const [pickedFolders, setPickedFolders] = useState<ReadonlySet<string>>(new Set());
  const toggle =
    (set: (update: (current: ReadonlySet<string>) => ReadonlySet<string>) => void) =>
    (id: string) =>
      set((current) => {
        const next = new Set(current);
        if (!next.delete(id)) next.add(id);
        return next;
      });
  const clearPicks = () => {
    setPickedItems(new Set());
    setPickedFolders(new Set());
  };
  const [action, setAction] = useState<KnowledgeAction | null>(null);
  const location = useLocation();
  const [notice, setNotice] = useState(() => {
    const result = z.object({ notice: z.string() }).safeParse(location.state);
    return result.success ? result.data.notice : '';
  });
  const query = useQuery<KnowledgeListItem[], ServiceError>({
    queryKey: ['knowledge', user?.id, 'list'],
    queryFn: ({ signal }) => knowledge.list(signal),
    refetchOnMount: 'always',
    staleTime: 0,
    refetchInterval: (state) =>
      state.state.status !== 'error' &&
      state.state.data?.some((item) => ['pending', 'processing'].includes(item.status))
        ? 2000
        : false,
    refetchIntervalInBackground: false,
  });
  const mutation = useMutation<void, ServiceError, { kind: KnowledgeAction['kind']; id: string }>({
    mutationFn: async (value) => {
      if (value.kind === 'lock' || value.kind === 'unlock') {
        if (!knowledge.setLocked)
          throw new RequestError('unavailable', 'Retrieval locks are not connected.');
        await knowledge.setLocked(value.id, value.kind === 'lock');
      } else if (value.kind === 'delete') {
        if (!trash) throw new RequestError('unavailable', 'Trash is not connected.');
        await trash.move(value.id);
      } else await knowledge.retryIngestion(value.id);
    },
    onSuccess: async (_value, operation) => {
      if (operation.kind !== 'retry') {
        await client.cancelQueries({ queryKey: ['knowledge'] });
        client.setQueryData<KnowledgeListItem[]>(['knowledge', user?.id, 'list'], (current) =>
          current?.flatMap<KnowledgeListItem>((item) =>
            item.id !== operation.id
              ? [item]
              : operation.kind === 'delete'
                ? []
                : operation.kind === 'lock'
                  ? [{ ...item, hidden: true as const }]
                  : [item],
          ),
        );
        client.removeQueries({
          predicate: (query) =>
            query.queryKey[0] === 'knowledge' &&
            query.queryKey[2] === 'item' &&
            query.queryKey[3] === operation.id,
        });
        client.removeQueries({ queryKey: ['ask'] });
        client.removeQueries({ queryKey: ['entities'] });
      }
      setAction(null);
      setNotice(
        operation.kind === 'delete'
          ? 'Knowledge moved to Trash.'
          : operation.kind === 'lock'
            ? 'Retrieval locked. Admins can still edit this source.'
            : operation.kind === 'unlock'
              ? 'Retrieval unlocked. Completed knowledge is available again.'
              : 'Ingestion retry started.',
      );
      await refresh({ sourceIds: [operation.id] });
    },
    retry: false,
  });
  const { isPending: mutationBusy, reset, mutate } = mutation;
  const choose = useCallback(
    (value: KnowledgeAction) => {
      if (mutationBusy) return;
      reset();
      setNotice('');
      if (value.kind === 'move') setMoving(value.item);
      else if (value.kind === 'delete') setAction(value);
      else mutate({ kind: value.kind, id: value.item.id });
    },
    [mutationBusy, reset, mutate],
  );
  function closeDialog() {
    if (!mutation.isPending) {
      setAction(null);
      mutation.reset();
    }
  }
  const index = useMemo(
    () =>
      query.data?.map((item) => ({
        item,
        text: `${item.title} ${item.fileName ?? ''} ${item.owner} ${
          item.entities
            ?.flatMap((tag) => [tag.name, tag.email, tag.phone, ...(tag.aliases ?? [])])
            .filter(Boolean)
            .join(' ') ?? ''
        }`.toLowerCase(),
      })) ?? [],
    [query.data],
  );
  const items = useMemo(() => {
    const term = deferredFilter.trim();
    const searching = Boolean(term || status !== 'all' || retrieval !== 'all');
    // Without a search, a level lists only what is filed directly in it; a search looks in every folder.
    return index
      .filter(
        (entry) =>
          (searching || (entry.item.folderId ?? null) === folderId) &&
          matchesSearch(entry.text, term) &&
          (status === 'all' || entry.item.status === status) &&
          (retrieval === 'all' || entry.item.hidden === (retrieval === 'locked')),
      )
      .map((entry) => entry.item);
  }, [index, deferredFilter, status, retrieval, folderId]);
  const filtered = Boolean(filter.trim() || status !== 'all' || retrieval !== 'all');
  // A search also finds folders (inside the current one when browsing a folder) by name, path, description or entity.
  const folderMatches = useMemo(() => {
    const term = deferredFilter.trim();
    if (!term) return undefined;
    const prefix = (here?.path ?? '') + ' › ';
    const inside = (folder: Folder) =>
      !folderId || (folder.id !== folderId && folder.path.startsWith(prefix));
    const words = (folder: Folder) =>
      [
        folder.name,
        folder.path,
        folder.description ?? '',
        ...(folder.entities ?? []).flatMap((tag) => [tag.name, ...(tag.aliases ?? [])]),
      ].join(' ');
    return allFolders.filter((folder) => inside(folder) && matchesSearch(words(folder), term));
  }, [allFolders, deferredFilter, folderId, here?.path]);
  const filters = (
    <div className="knowledge-filters">
      <SearchField
        label="Find knowledge"
        value={filter}
        onChange={(value) => {
          setFilter(value);
          setPage(0);
        }}
      />
      <label className="knowledge-filter-control">
        <span>Ingestion status</span>
        <Select
          compact
          label="Ingestion status"
          value={status}
          options={statusOptions}
          onChange={(value) => {
            if (isStatus(value)) {
              setStatus(value);
              setPage(0);
            }
          }}
        />
      </label>
      <label className="knowledge-filter-control">
        <span>Retrieval access</span>
        <Select
          compact
          label="Retrieval access"
          value={retrieval}
          options={retrievalOptions}
          onChange={(value) => {
            if (value === 'all' || value === 'locked' || value === 'unlocked') {
              setRetrieval(value);
              setPage(0);
            }
          }}
        />
      </label>
    </div>
  );
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const currentPage = Math.min(page, pages - 1);
  const visibleItems = useMemo(
    () => items.slice(currentPage * pageSize, currentPage * pageSize + pageSize),
    [items, currentPage, pageSize],
  );
  const isAdmin = user?.role === 'ADMIN';
  const childFolderIds = useMemo(
    () =>
      new Set(
        allFolders
          .filter((folder) => (folder.parentId ?? null) === folderId)
          .map((folder) => folder.id),
      ),
    [allFolders, folderId],
  );
  // Only what is still on screen stays ticked.
  const tickedItems = items.filter((item) => pickedItems.has(item.id));
  const tickedFolders = [...pickedFolders].filter((id) => childFolderIds.has(id));
  // Permission and malformed-response failures must never reveal cached roster data.
  const retainedRoster = Boolean(
    query.data &&
    query.error &&
    ['network', 'timeout', 'server', 'unavailable'].includes(query.error.code),
  );
  return (
    <div className="page-stack">
      {knowledge.indexStatus && indexQuery.data?.enabled === true && (
        <div className="surface">
          {knowledge.probeIndex && (
            <>
              <Button variant="secondary" busy={probe.isPending} onClick={() => probe.mutate()}>
                Test GBrain connection
              </Button>
              {probe.isSuccess && <p role="status">The GBrain connection works.</p>}
              {probe.error && <ServiceFailure error={probe.error} />}
            </>
          )}
          <p>
            GBrain {indexQuery.data?.enabled ? 'enabled' : 'disabled'} · queued jobs:{' '}
            {indexQuery.data?.jobs.filter((job) => job.status === 'queued').length ?? 'unknown'} ·
            failed:{' '}
            {indexQuery.data?.jobs.filter((job) => job.status === 'failed').length ?? 'unknown'} ·
            processing:{' '}
            {indexQuery.data?.jobs.filter((job) => job.status === 'processing').length ?? 'unknown'}
          </p>
          <Button
            variant="secondary"
            busy={synchronize.isPending}
            disabled={!indexQuery.data?.enabled || !knowledge.syncIndex}
            onClick={() => synchronize.mutate()}
          >
            Process pending index jobs
          </Button>
          <p className="muted">Processes up to 3 jobs per click.</p>
          {indexQuery.data?.jobs.some((job) => job.status === 'failed') && (
            <ul>
              {indexQuery.data.jobs
                .filter((job) => job.status === 'failed')
                .map((job) => (
                  <li key={job.id}>
                    {query.data?.find((item) => item.id === job.source_id)?.title ??
                      'Source ' + (job.source_id ?? job.id)}{' '}
                    · revision {job.revision ?? 'unknown'} · {job.action ?? 'index'} · attempts{' '}
                    {job.attempts ?? 'unknown'} ·{' '}
                    <code>{job.error_code ?? 'unknown-index-error'}</code>
                  </li>
                ))}
            </ul>
          )}
          {indexQuery.error && <ServiceFailure error={indexQuery.error} />}
          {synchronize.error && <ServiceFailure error={synchronize.error} />}
        </div>
      )}
      {knowledge.indexStatus && indexQuery.data?.enabled === false && (
        <p role="alert">
          The search index (GBrain) is off. Answers are unavailable until it is enabled on the
          server.
        </p>
      )}
      {folderId && (
        <div className="folder-nav">
          <Link
            className="button button-ghost folder-back"
            to={here?.parentId ? '/knowledge/folders/' + here.parentId : '/knowledge'}
          >
            <ArrowLeft20Regular aria-hidden="true" />
            {here?.parentId
              ? 'Back to ' +
                (allFolders.find((folder) => folder.id === here.parentId)?.name ?? 'folder')
              : 'Back to knowledge'}
          </Link>
          <FolderBreadcrumbs folders={allFolders} id={folderId} />
        </div>
      )}
      {folderId ? (
        <PageHeader
          eyebrow="Folder"
          title={here?.name ?? 'Folder'}
          description={here?.description ?? 'Ask about this folder to search only inside it.'}
          action={
            <div className="page-actions">
              <Link className="button button-primary" to={'/knowledge/new?folder=' + folderId}>
                <Add20Regular aria-hidden="true" />
                Add
              </Link>
              <Link className="button button-secondary" to={'/?folder=' + folderId}>
                <Chat20Regular aria-hidden="true" />
                Ask
              </Link>
              <Link className="button button-secondary is-trash" to="/knowledge/trash">
                <Delete20Regular aria-hidden="true" />
                Trash
              </Link>
              {here && (
                <OverflowMenu
                  label={'Actions for ' + here.name}
                  items={[
                    {
                      label: 'Edit',
                      icon: <Edit20Regular aria-hidden="true" />,
                      onSelect: () => setEditingFolder({ mode: 'edit', folder: here }),
                    },
                    {
                      label: 'Details',
                      icon: <Info20Regular aria-hidden="true" />,
                      onSelect: () => openMetadata('folder', here.id),
                    },
                    {
                      label: 'Move to…',
                      icon: <FolderArrowRight20Regular aria-hidden="true" />,
                      onSelect: () => setMovingFolder(true),
                    },
                    ...(folderService?.merge
                      ? [
                          {
                            label: 'Merge into…',
                            icon: <Merge20Regular aria-hidden="true" />,
                            onSelect: () => setMergingFolder(true),
                          },
                        ]
                      : []),
                    {
                      label: 'Move folder to Trash',
                      icon: <Delete20Regular aria-hidden="true" />,
                      danger: true,
                      onSelect: () => setDeletingFolder(true),
                    },
                  ]}
                />
              )}
            </div>
          }
        />
      ) : (
        <PageHeader
          eyebrow="Admin · workspace"
          title="Company knowledge"
          description="Add and organise company knowledge."
          action={
            <div className="page-actions">
              <Link className="button button-primary" to="/knowledge/new">
                <Add20Regular aria-hidden="true" />
                Add knowledge
              </Link>
              <Link className="button button-secondary is-trash" to="/knowledge/trash">
                <Delete20Regular aria-hidden="true" />
                Trash
              </Link>
            </div>
          }
        />
      )}
      {views.length > 1 && (
        <Tabs
          label="Knowledge sections"
          tabs={views}
          value={view}
          onChange={(id) => {
            setView(id);
            setNotice('');
          }}
        />
      )}
      {view === 'duplicates' || view === 'privacy' ? (
        <Suspense fallback={<LoadingState label="Loading…" />}>
          {view === 'duplicates' ? <DuplicatesPanel /> : <PrivacyPanel />}
        </Suspense>
      ) : view === 'maintenance' && access ? (
        <>
          {notice && (
            <p className="success-notice" role="status">
              {notice}
            </p>
          )}
          <MaintenanceTab onNotice={setNotice} />
        </>
      ) : (
        <>
          {filters}
          {folderService && !folderList.isPending && (!filtered || folderMatches) && (
            <FolderGrid
              folders={allFolders}
              parentId={folderId}
              {...(folderMatches
                ? { matches: folderMatches }
                : { onCreate: () => setEditingFolder({ mode: 'create', parentId: folderId }) })}
              {...(isAdmin
                ? {
                    selected: pickedFolders,
                    onToggle: toggle(setPickedFolders),
                    onToggleAll: (on: boolean, ids: string[]) =>
                      setPickedFolders((current) => {
                        const next = new Set(current);
                        for (const id of ids) {
                          if (on) next.add(id);
                          else next.delete(id);
                        }
                        return next;
                      }),
                  }
                : {})}
            />
          )}
          {isAdmin && (
            <KnowledgeBulkActions
              items={tickedItems}
              folderIds={tickedFolders}
              folders={allFolders}
              busy={mutation.isPending}
              onClear={clearPicks}
              onEditFolder={(folder) => setEditingFolder({ mode: 'edit', folder })}
              onDone={async (message) => {
                setNotice(message);
                await refresh('mutation');
              }}
            />
          )}
          {folderId && !folderList.isPending && !here && (
            <p role="alert" className="field-error">
              This folder no longer exists.
            </p>
          )}
          <Surface className="management-panel">
            {query.data && (!query.error || retainedRoster) && (
              <div className="knowledge-filter-summary">
                <p className="muted" role="status">
                  {filtered
                    ? items.length + ' of ' + query.data.length + ' sources match'
                    : items.length +
                      (items.length === 1 ? ' item' : ' items') +
                      (folderId ? ' in this folder' : allFolders.length ? ' outside folders' : '')}
                  {filter !== deferredFilter ? ' · Updating…' : ''}
                </p>
                {filtered && (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setFilter('');
                      setStatus('all');
                      setRetrieval('all');
                      setPage(0);
                    }}
                  >
                    Clear filters
                  </Button>
                )}
                {/* Rows per page and the page arrows sit at the top right of the list, as on every list page. */}
                {items.length > 0 && (
                  <div className="knowledge-pager">
                    <Pager
                      total={items.length}
                      page={currentPage}
                      size={pageSize}
                      onPage={setPage}
                      onSize={(size) => {
                        setPageSize(size);
                        setPage(0);
                      }}
                      newer="Previous page"
                      older="Next page"
                    />
                  </div>
                )}
              </div>
            )}
            {!knowledge.setLocked && (
              <p className="muted">Locking needs the full server. It is off in this demo.</p>
            )}
            {notice && (
              <p className="success-notice" role="status">
                {notice}
              </p>
            )}
            {mutation.error && !action && <ServiceFailure error={mutation.error} />}
            {retainedRoster && query.error && (
              <div className="refresh-notice">
                <p className="muted">Could not refresh. Showing the last loaded list.</p>
                <ServiceFailure
                  error={query.error}
                  onRetry={() => {
                    void query.refetch();
                  }}
                />
              </div>
            )}
            {query.isPending ? (
              <LoadingState label="Loading company knowledge…" />
            ) : query.error && !retainedRoster ? (
              <ServiceFailure
                error={query.error}
                onRetry={() => {
                  void query.refetch();
                }}
              />
            ) : items.length > 0 ? (
              <KnowledgeTable
                items={visibleItems}
                busy={mutation.isPending || Boolean(query.error)}
                lockAvailable={Boolean(knowledge.setLocked)}
                onAction={choose}
                canMove={Boolean(folderService)}
                folderPath={(id) => (id === folderId ? '' : pathOf(id))}
                {...(isAdmin
                  ? {
                      selected: pickedItems,
                      onToggle: toggle(setPickedItems),
                      onToggleAll: (on: boolean) =>
                        setPickedItems((current) => {
                          const next = new Set(current);
                          for (const item of visibleItems) {
                            if (on) next.add(item.id);
                            else next.delete(item.id);
                          }
                          return next;
                        }),
                    }
                  : {})}
              />
            ) : (
              <p className="empty-list">
                {filtered
                  ? 'No items match these filters. Clear filters to see all sources.'
                  : folderId
                    ? 'Nothing is filed directly in this folder yet.'
                    : allFolders.length
                      ? 'Every item is inside a folder.'
                      : 'No knowledge yet. Add a note or upload a document.'}
              </p>
            )}
            <TextMatches term={deferredFilter} />
          </Surface>
        </>
      )}
      <Presence>
        {editingFolder && (
          <FolderDialog
            key="edit-folder"
            editing={editingFolder}
            folders={allFolders}
            onClose={() => setEditingFolder(null)}
            onSaved={(folder) => {
              // The list stays where it is: the new or edited folder appears among the tiles here.
              setNotice(
                'Folder ' +
                  folder.name +
                  (editingFolder.mode === 'create' ? ' created.' : ' saved.'),
              );
              setEditingFolder(null);
            }}
          />
        )}
        {movingFolder && here && (
          <MoveFolderDialog
            key="move-folder"
            folder={here}
            folders={allFolders}
            onClose={() => setMovingFolder(false)}
            onMoved={(folder) => {
              setMovingFolder(false);
              setNotice(folder.name + ' moved.');
            }}
          />
        )}
        {mergingFolder && (
          <MergeFolderDialog
            key="merge-folder"
            folder={here ?? null}
            folders={allFolders}
            onClose={() => setMergingFolder(false)}
            onMerged={(target) => {
              setMergingFolder(false);
              navigate('/knowledge/folders/' + target.id, {
                state: {
                  notice: (here?.name ?? 'The folder') + ' was merged into ' + target.name + '.',
                },
              });
            }}
          />
        )}
        {deletingFolder && (
          <DeleteFolderDialog
            key="trash-folder"
            folder={here}
            onClose={() => setDeletingFolder(false)}
            onDeleted={() => {
              setDeletingFolder(false);
              navigate(here?.parentId ? '/knowledge/folders/' + here.parentId : '/knowledge', {
                state: {
                  notice: 'Folder moved to Trash with everything inside. Restore it from Trash.',
                },
              });
            }}
          />
        )}
        {moving && (
          <MoveDialog
            key="move-file"
            item={moving}
            folders={allFolders}
            onClose={() => setMoving(null)}
            onMoved={(target) => {
              setMoving(null);
              setNotice(
                moving.title + ' moved to ' + (target ? pathOf(target) : 'the top level') + '.',
              );
            }}
          />
        )}
      </Presence>
      <Dialog
        open={Boolean(action)}
        title="Move knowledge to Trash?"
        description="It leaves answers now. You can restore it from Trash."
        busy={mutation.isPending}
        onClose={closeDialog}
      >
        {action && (
          <div className="dialog-body">
            <p>
              <strong>{action.item.title}</strong>
            </p>
            {mutation.error && <ServiceFailure error={mutation.error} />}
            <div className="dialog-actions">
              <Button variant="secondary" disabled={mutation.isPending} onClick={closeDialog}>
                Cancel
              </Button>
              <Button
                variant="danger"
                busy={mutation.isPending}
                onClick={() => mutation.mutate({ kind: 'delete', id: action.item.id })}
              >
                Move to Trash
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
