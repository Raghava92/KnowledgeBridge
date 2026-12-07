import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft20Regular,
  Building20Regular,
  ChevronRight16Regular,
  Document20Regular,
  Folder24Regular,
  Globe20Regular,
  LockClosed20Regular,
  ShieldLock20Regular,
} from '../../components/ui/appIcons';
import { classificationLabels, classificationLevels } from '../../domain/privacy';
import type { Classification, PolicyDocument } from '../../domain/privacy';
import { matchesSearch } from '../../domain/search';
import { foldersByParent, folderTrail } from '../../services/folderService';
import type { Folder } from '../../services/folderService';
import { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';
import { useSession } from '../auth/SessionProvider';
import { useFolders } from '../knowledge/folders';
import { Button } from '../../components/primitives';
import { ConfirmRow } from '../../components/ui/ConfirmRow';
import { LoadingState } from '../../components/ui/Feedback';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import type { OverflowItem } from '../../components/ui/OverflowMenu';
import { Pager } from '../../components/ui/Pager';
import { SearchField } from '../../components/ui/SearchField';
import { ServiceFailure } from '../../components/ui/ServiceFailure';

/** How many items of each level sit in a folder, its subfolders included. */
export type LevelCounts = Record<Classification, number>;
/** One level for everything inside, "mixed" when they differ, "empty" when there is nothing inside. */
export type FolderLevel = Classification | 'mixed' | 'empty';

const levelIcons: Record<Classification, ReactNode> = {
  public: <Globe20Regular aria-hidden="true" />,
  internal: <Building20Regular aria-hidden="true" />,
  confidential: <ShieldLock20Regular aria-hidden="true" />,
  restricted: <LockClosed20Regular aria-hidden="true" />,
};

/**
 * Counts every item under each folder, walking up from the item's own folder to the top. Items whose folder is not in
 * {@code folders} (a server without folders, or a folder this list does not have) count for no folder.
 */
export function levelsByFolder(
  folders: readonly Folder[],
  items: readonly PolicyDocument[],
): Map<string, LevelCounts> {
  const parents = new Map(folders.map((folder) => [folder.id, folder.parentId ?? null]));
  const counts = new Map<string, LevelCounts>();
  for (const item of items) {
    const seen = new Set<string>();
    for (
      let at = item.folderId ?? null;
      at && parents.has(at) && !seen.has(at);
      at = parents.get(at) ?? null
    ) {
      seen.add(at);
      const row = counts.get(at) ?? { public: 0, internal: 0, confidential: 0, restricted: 0 };
      row[item.classification] += 1;
      counts.set(at, row);
    }
  }
  return counts;
}

/** The one level a folder's items share, or "mixed" / "empty". */
export function folderLevel(counts: LevelCounts | undefined): FolderLevel {
  const present = classificationLevels.filter((level) => (counts?.[level] ?? 0) > 0);
  return present.length === 0 ? 'empty' : present.length === 1 ? present[0]! : 'mixed';
}

function total(counts: LevelCounts | undefined): number {
  return counts ? classificationLevels.reduce((sum, level) => sum + counts[level], 0) : 0;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

const levelTones: Record<FolderLevel, 'good' | 'neutral' | 'warn' | 'bad'> = {
  public: 'good',
  internal: 'neutral',
  confidential: 'warn',
  restricted: 'bad',
  mixed: 'neutral',
  empty: 'neutral',
};

/** A coloured label: green Public, neutral Internal, amber Confidential, red Restricted. */
export function LevelChip({ level }: { level: FolderLevel }) {
  const text =
    level === 'mixed' ? 'Mixed' : level === 'empty' ? 'Empty' : classificationLabels[level];
  return (
    <span className="sensitivity-chip" data-tone={levelTones[level]}>
      {text}
    </span>
  );
}

/** The four levels as menu items; the current one is shown but cannot be chosen again. */
function levelMenu(current: FolderLevel, onPick: (level: Classification) => void): OverflowItem[] {
  return classificationLevels.map((level) => ({
    label: 'Set to ' + classificationLabels[level],
    icon: levelIcons[level],
    disabled: current === level,
    ...(current === level ? { hint: 'Already ' + classificationLabels[level] } : {}),
    onSelect: () => onPick(level),
  }));
}

type Pending = { folder: Folder; level: Classification; count: number };

/**
 * Privacy › Sensitivity, laid out like the Knowledge page: the path, the folders as tiles, then the items in the open folder.
 * Every folder and item has an actions menu with the four levels; a folder's level reaches everything inside it.
 */
export function SensitivityBrowser() {
  const { privacy } = useServices();
  const { user } = useSession();
  const client = useQueryClient();
  const folderQuery = useFolders();
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const key = ['policy-documents', user?.id];
  const query = useQuery<PolicyDocument[], ServiceError>({
    queryKey: key,
    enabled: Boolean(privacy),
    staleTime: 0,
    refetchOnMount: 'always',
    queryFn: ({ signal }) =>
      privacy ? privacy.documents(signal) : Promise.reject(new ServiceError('unavailable')),
  });
  const refresh = () => client.invalidateQueries({ queryKey: key });
  const changeItem = useMutation<
    void,
    ServiceError,
    { item: PolicyDocument; level: Classification }
  >({
    mutationFn: ({ item, level }) =>
      privacy
        ? privacy.setDocument(item.id, level)
        : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async (_, { item, level }) => {
      setNotice(
        `${item.title} is now ${classificationLabels[level]}. It applies from the next question.`,
      );
      await refresh();
    },
  });
  const changeFolder = useMutation<number, ServiceError, Pending>({
    mutationFn: ({ folder, level }) =>
      privacy
        ? privacy.setFolder(folder.id, level)
        : Promise.reject(new ServiceError('unavailable')),
    onSuccess: async (count, { folder, level }) => {
      setPending(null);
      setNotice(
        `${plural(count, 'item')} in ${folder.name} ${count === 1 ? 'is' : 'are'} now ${classificationLabels[level]}. ` +
          'It applies from the next question.',
      );
      await refresh();
    },
  });

  const folders = useMemo(() => folderQuery.data ?? [], [folderQuery.data]);
  const known = useMemo(() => new Set(folders.map((folder) => folder.id)), [folders]);
  const items = useMemo(() => query.data ?? [], [query.data]);
  const counts = useMemo(() => levelsByFolder(folders, items), [folders, items]);
  const searching = filter.trim().length > 0;
  const here = openId && known.has(openId) ? openId : null;
  const placeOf = (item: PolicyDocument) =>
    item.folderId && known.has(item.folderId) ? item.folderId : null;
  const shownFolders = searching
    ? folders.filter((folder) => matchesSearch(folder.path, filter))
    : (foldersByParent(folders).get(here ?? '') ?? []);
  const shownItems = searching
    ? items.filter((item) => matchesSearch(item.title + ' ' + item.groupId, filter))
    : items.filter((item) => placeOf(item) === here);
  const rows = shownItems.slice((page - 1) * size, page * size);
  const trail = folderTrail(folders, here);
  const current = trail[trail.length - 1];
  const busy = changeItem.isPending || changeFolder.isPending;
  const error = changeItem.error ?? changeFolder.error;

  const open = (id: string | null) => {
    setOpenId(id);
    setFilter('');
    setPage(1);
    setPending(null);
  };
  const pickForFolder = (folder: Folder, level: Classification) => {
    setNotice('');
    changeItem.reset();
    changeFolder.reset();
    setPending({ folder, level, count: total(counts.get(folder.id)) });
  };
  const pickForItem = (item: PolicyDocument, level: Classification) => {
    setNotice('');
    setPending(null);
    changeFolder.reset();
    changeItem.mutate({ item, level });
  };

  const loadingFolders = folderQuery.isPending && folderQuery.fetchStatus !== 'idle';
  if (query.isPending || loadingFolders) return <LoadingState label="Loading knowledge…" />;
  if (query.error)
    return (
      <ServiceFailure
        error={query.error}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );

  return (
    <div className="sensitivity-browser">
      <div className="knowledge-filters page-search">
        <SearchField
          label="Search knowledge"
          placeholder="Search folders and items"
          value={filter}
          onChange={(value) => {
            setFilter(value);
            setPage(1);
          }}
        />
      </div>
      <div className="sensitivity-toolbar">
        {here && (
          <Button
            variant="ghost"
            className="folder-back"
            onClick={() => open(current?.parentId ?? null)}
          >
            <ArrowLeft20Regular aria-hidden="true" />
            {current?.parentId
              ? 'Back to ' +
                (folders.find((folder) => folder.id === current.parentId)?.name ?? 'folder')
              : 'Back to all knowledge'}
          </Button>
        )}
        <nav className="folder-breadcrumbs" aria-label="Folder path">
          <ol>
            <li>
              {here ? (
                <button type="button" onClick={() => open(null)}>
                  All knowledge
                </button>
              ) : (
                <span aria-current="page">All knowledge</span>
              )}
            </li>
            {trail.map((folder, index) => (
              <li key={folder.id}>
                <ChevronRight16Regular aria-hidden="true" />
                {index === trail.length - 1 ? (
                  <span aria-current="page">{folder.name}</span>
                ) : (
                  <button type="button" onClick={() => open(folder.id)}>
                    {folder.name}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </nav>
      </div>
      {notice && (
        <p role="status" className="sec-status">
          {notice}
        </p>
      )}
      {error && <ServiceFailure error={error} />}
      {pending && (
        <ConfirmRow
          confirmLabel={'Set to ' + classificationLabels[pending.level]}
          busy={changeFolder.isPending}
          message={
            `Set ${pending.count === 1 ? 'the 1 item' : 'all ' + plural(pending.count, 'item')} in ${pending.folder.name}` +
            ` and its subfolders to ${classificationLabels[pending.level]}?`
          }
          onConfirm={() => changeFolder.mutate(pending)}
          onCancel={() => setPending(null)}
        />
      )}

      {(shownFolders.length > 0 || (!searching && !here)) && (
        <section className="folder-grid-section" aria-labelledby="sensitivity-folders">
          <div className="folder-grid-heading">
            <h2 id="sensitivity-folders">
              {searching ? 'Matching folders' : here ? 'Subfolders' : 'Folders'}
            </h2>
          </div>
          {shownFolders.length === 0 ? (
            <p className="muted">No folders. Items outside folders are listed below.</p>
          ) : (
            <ul className="folder-grid">
              {shownFolders.map((folder) => {
                const inside = counts.get(folder.id);
                const level = folderLevel(inside);
                return (
                  <li key={folder.id} className="folder-grid-item">
                    <button
                      type="button"
                      className="folder-tile"
                      title={folder.path}
                      onClick={() => open(folder.id)}
                    >
                      <span className="folder-tile-icon" aria-hidden="true">
                        <Folder24Regular />
                      </span>
                      <span className="folder-tile-text">
                        <strong>{folder.name}</strong>
                        <small>
                          {searching && folder.path !== folder.name ? folder.path + ' · ' : ''}
                          {plural(total(inside), 'item')}
                        </small>
                        <LevelChip level={level} />
                      </span>
                    </button>
                    <div className="folder-tile-menu">
                      <OverflowMenu
                        variant="ghost"
                        label={'Sensitivity of folder ' + folder.name}
                        disabled={busy || level === 'empty'}
                        items={levelMenu(level, (next) => pickForFolder(folder, next))}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <section className="sensitivity-items" aria-labelledby="sensitivity-items">
        <div className="folder-grid-heading">
          <h2 id="sensitivity-items">
            {searching
              ? 'Matching items'
              : current
                ? 'Items in ' + current.name
                : 'Items outside folders'}
          </h2>
          <span className="muted">{plural(shownItems.length, 'item')}</span>
        </div>
        {shownItems.length === 0 ? (
          <p className="muted">
            {searching
              ? 'No items match.'
              : here
                ? 'No items directly in this folder.'
                : 'No items outside folders.'}
          </p>
        ) : (
          <>
            {shownItems.length > size && (
              <div className="list-pager list-pager-top">
                <Pager
                  total={shownItems.length}
                  page={page}
                  size={size}
                  onPage={setPage}
                  onSize={(next) => {
                    setSize(next);
                    setPage(1);
                  }}
                  newer="Previous"
                  older="Next"
                />
              </div>
            )}
            <div className="table-scroll">
              <table className="knowledge-table sensitivity-table">
                <caption className="sr-only">Sensitivity of knowledge items</caption>
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col">Group</th>
                    <th scope="col">Sensitivity</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((item) => {
                    const place = placeOf(item);
                    return (
                      <tr key={item.id}>
                        <td>
                          <span className="sensitivity-item">
                            <Document20Regular aria-hidden="true" />
                            <span>{item.title}</span>
                          </span>
                          {searching && (
                            <p className="source-meta">
                              {place
                                ? folders.find((folder) => folder.id === place)?.path
                                : 'Outside folders'}
                            </p>
                          )}
                        </td>
                        <td>{item.groupId}</td>
                        <td>
                          <LevelChip level={item.classification} />
                        </td>
                        <td>
                          <div className="table-actions">
                            <OverflowMenu
                              variant="ghost"
                              label={'Sensitivity of ' + item.title}
                              disabled={busy}
                              items={levelMenu(item.classification, (next) =>
                                pickForItem(item, next),
                              )}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
