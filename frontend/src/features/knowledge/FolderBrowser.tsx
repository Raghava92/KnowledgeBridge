import { Presence } from '../../motion/Presence';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ChevronRight16Regular,
  Delete20Regular,
  Dismiss20Regular,
  Edit20Regular,
  Folder24Regular,
  FolderAdd20Regular,
  FolderArrowRight20Regular,
  Merge20Regular,
} from '../../components/ui/appIcons';
import { ActionLink } from '../../components/ui/ActionLink';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import type { ServiceError } from '../../services/errors';
import {
  excludeFolderTrees,
  folderInputSchema,
  foldersByParent,
  folderTrail,
} from '../../services/folderService';
import type { Folder } from '../../services/folderService';
import { useServices } from '../../services/ServicesProvider';
import { FolderEntities } from '../entities/FolderEntities';
import { FolderSelect, useRefreshFolders } from './folders';
import { FolderDestinationDialog } from './FolderDestinationDialog';

/** "Company knowledge › HR › Policies": every level links back up. */
export function FolderBreadcrumbs({ folders, id }: { folders: Folder[]; id: string }) {
  const trail = folderTrail(folders, id);
  return (
    <nav className="folder-breadcrumbs" aria-label="Folder path">
      <ol>
        <li>
          <Link to="/knowledge">Company knowledge</Link>
        </li>
        {trail.map((folder, index) => (
          <li key={folder.id}>
            <ChevronRight16Regular aria-hidden="true" />
            {index === trail.length - 1 ? (
              <span aria-current="page">{folder.name}</span>
            ) : (
              <Link to={'/knowledge/folders/' + folder.id}>{folder.name}</Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * The folders directly inside {@code parentId} (null: top level) as tiles; admins also get "New folder". With
 * {@code matches} (a search is running) it shows those folders from anywhere in the tree instead, each with its path.
 */
export function FolderGrid({
  folders,
  parentId,
  onCreate,
  selected,
  onToggle,
  onToggleAll,
  matches,
}: {
  folders: Folder[];
  parentId: string | null;
  onCreate?: () => void;
  selected?: ReadonlySet<string>;
  onToggle?: (id: string) => void;
  /** Ticks or clears every folder shown; without it there is no "Select all folders" box. */
  onToggleAll?: (on: boolean, ids: string[]) => void;
  matches?: readonly Folder[];
}) {
  const children = matches ?? foldersByParent(folders).get(parentId ?? '') ?? [];
  const nested = foldersByParent(folders);
  if (matches && !matches.length) return null;
  if (!children.length && !onCreate) return null;
  const ids = children.map((folder) => folder.id);
  const allTicked = ids.length > 0 && ids.every((id) => selected?.has(id));
  const someTicked = ids.some((id) => selected?.has(id));
  return (
    <section className="folder-grid-section" aria-labelledby="folder-grid-heading">
      <div className="folder-grid-heading">
        {onToggleAll && ids.length > 0 && (
          <input
            type="checkbox"
            className="row-check"
            aria-label="Select all folders"
            checked={allTicked}
            ref={(element) => {
              if (element) element.indeterminate = someTicked && !allTicked;
            }}
            onChange={(event) => onToggleAll(event.target.checked, ids)}
          />
        )}
        <h2 id="folder-grid-heading">
          {matches ? 'Matching folders' : parentId ? 'Subfolders' : 'Folders'}
        </h2>
        {onCreate && (
          <Button variant="secondary" onClick={onCreate}>
            <FolderAdd20Regular aria-hidden="true" />
            {parentId ? 'New subfolder' : 'New folder'}
          </Button>
        )}
      </div>
      {children.length ? (
        <ul className="folder-grid">
          {children.map((folder) => {
            const sub = nested.get(folder.id)?.length ?? 0;
            return (
              <li
                key={folder.id}
                className="folder-grid-item"
                data-selected={selected?.has(folder.id) || undefined}
              >
                {onToggle && (
                  <input
                    type="checkbox"
                    className="row-check folder-tile-check"
                    aria-label={'Select folder ' + folder.name}
                    checked={selected?.has(folder.id) ?? false}
                    onChange={() => onToggle(folder.id)}
                  />
                )}
                <Link
                  className="folder-tile"
                  title={folder.name}
                  to={'/knowledge/folders/' + folder.id}
                >
                  <span className="folder-tile-icon" aria-hidden="true">
                    <Folder24Regular />
                  </span>
                  <span className="folder-tile-text">
                    <strong>{folder.name}</strong>
                    <small>
                      {matches && folder.path !== folder.name ? folder.path + ' · ' : ''}
                      {folder.items} item{folder.items === 1 ? '' : 's'}
                      {sub ? ` · ${sub} folder${sub === 1 ? '' : 's'}` : ''}
                    </small>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">
          {parentId
            ? 'No subfolders.'
            : 'No folders yet. Group related knowledge, such as a policy set or a project, into a folder.'}
        </p>
      )}
    </section>
  );
}

type Editing = { mode: 'create'; parentId: string | null } | { mode: 'edit'; folder: Folder };

/** Create, rename, describe or move a folder. */
export function FolderDialog({
  editing,
  folders,
  onClose,
  onSaved,
}: {
  editing: Editing | null;
  folders: Folder[];
  onClose: () => void;
  onSaved: (folder: Folder) => void;
}) {
  const service = useServices().folders;
  const refresh = useRefreshFolders();
  const start = editing?.mode === 'edit' ? editing.folder : null;
  const [name, setName] = useState(start?.name ?? '');
  const [description, setDescription] = useState(start?.description ?? '');
  const [parentId, setParentId] = useState<string | null>(
    editing?.mode === 'edit' ? (editing.folder.parentId ?? null) : (editing?.parentId ?? null),
  );
  const [entities, setEntities] = useState(start?.entities ?? []);
  const [problem, setProblem] = useState('');
  const save = useMutation<Folder, ServiceError>({
    mutationFn: () => {
      const input = { name, parentId, entities, ...(description.trim() ? { description } : {}) };
      return start ? service!.update(start.id, input) : service!.create(input);
    },
    onSuccess: async (folder) => {
      await refresh();
      onSaved(folder);
    },
  });
  if (!editing || !service) return null;
  return (
    <Dialog
      open
      title={start ? 'Edit folder' : parentId ? 'New subfolder' : 'New folder'}
      description={
        start
          ? 'Changes to the name, location or entities re-index the items inside.'
          : 'Items keep their own access groups.'
      }
      busy={save.isPending}
      onClose={onClose}
    >
      <form
        className="login-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = folderInputSchema.safeParse({ name, parentId, description });
          if (!parsed.success) {
            setProblem(parsed.error.issues[0]?.message ?? 'Check the folder name.');
            return;
          }
          setProblem('');
          save.mutate();
        }}
      >
        <label className="form-field">
          Name
          <input
            value={name}
            maxLength={120}
            autoFocus
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="form-field">
          <span>
            Description <span className="muted">(optional)</span>
          </span>
          <textarea
            rows={2}
            maxLength={500}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        <div className="form-field">
          <span className="field-label">Inside</span>
          <FolderSelect
            label="Inside folder"
            value={parentId}
            onChange={setParentId}
            folders={folders}
            {...(start ? { exclude: start.id } : {})}
          />
        </div>
        <FolderEntities tags={entities} onChange={setEntities} />
        {problem && (
          <p className="field-error" role="alert">
            {problem}
          </p>
        )}
        {save.error && <ServiceFailure error={save.error} />}
        <div className="dialog-actions">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={save.isPending}>
            {start ? 'Save' : 'Create folder'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * Merges a folder into another chosen from a searchable list (never itself or one of its own subfolders): everything
 * inside moves there and same-named subfolders combine. The merged folder is then gone, so the caller navigates away.
 */
export function MergeFolderDialog({
  folder,
  folders,
  onClose,
  onMerged,
}: {
  folder: Folder | null;
  folders: Folder[];
  onClose: () => void;
  onMerged: (target: Folder) => void;
}) {
  const service = useServices().folders;
  const refresh = useRefreshFolders();
  const [target, setTarget] = useState<string | null>(null);
  const merge = useMutation<Folder, ServiceError, string>({
    mutationFn: (id) => service!.merge!(folder!.id, id),
    onSuccess: async (merged) => {
      await refresh();
      onMerged(merged);
    },
  });
  if (!folder || !service?.merge) return null;
  const choices = excludeFolderTrees(folders, [folder.id]);
  return (
    <FolderDestinationDialog
      open
      title={'Merge ' + folder.name + ' into…'}
      folders={choices}
      value={target}
      onChange={setTarget}
      description="Everything inside moves to the folder you choose. Subfolders with the same name are combined."
      actionLabel="Merge"
      allowRoot={false}
      busy={merge.isPending}
      error={merge.error}
      onClose={onClose}
      onMove={() => {
        if (target) merge.mutate(target);
      }}
      onCreated={refresh}
    />
  );
}

/** Move the folder itself without opening its metadata editor. */
export function MoveFolderDialog({
  folder,
  folders,
  onClose,
  onMoved,
}: {
  folder: Folder;
  folders: Folder[];
  onClose: () => void;
  onMoved: (folder: Folder) => void;
}) {
  const service = useServices().folders;
  const refresh = useRefreshFolders();
  const [target, setTarget] = useState<string | null>(folder.parentId ?? null);
  const move = useMutation<Folder, ServiceError>({
    mutationFn: () =>
      service!.update(folder.id, {
        name: folder.name,
        description: folder.description ?? '',
        entities: folder.entities ?? [],
        parentId: target,
      }),
    onSuccess: async (moved) => {
      await refresh();
      onMoved(moved);
    },
  });
  return (
    <FolderDestinationDialog
      open
      title={'Move ' + folder.name}
      folders={excludeFolderTrees(folders, [folder.id])}
      value={target}
      onChange={setTarget}
      onClose={onClose}
      onCreated={refresh}
      onMove={() => move.mutate()}
      moveDisabled={target === (folder.parentId ?? null)}
      busy={move.isPending}
      error={move.error}
    />
  );
}

/** Deletes a folder after confirmation; its items (and those of its subfolders) move to the top level. */
export function DeleteFolderDialog({
  folder,
  onClose,
  onDeleted,
}: {
  folder: Folder | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const service = useServices().folders;
  const refresh = useRefreshFolders();
  const remove = useMutation<void, ServiceError>({
    mutationFn: () => service!.remove(folder!.id),
    onSuccess: async () => {
      await refresh();
      onDeleted();
    },
  });
  if (!folder || !service) return null;
  return (
    <Dialog
      open
      title={'Move ' + folder.name + ' to Trash?'}
      busy={remove.isPending}
      onClose={onClose}
      description="The folder and everything inside move to Trash. Restore it to bring it all back."
    >
      <div className="dialog-body">
        {remove.error && <ServiceFailure error={remove.error} />}
        <div className="dialog-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
            Move to Trash
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Moves one item to another folder (or the top level). */
export function MoveDialog({
  item,
  folders,
  onClose,
  onMoved,
}: {
  item: { id: string; title: string; folderId?: string | undefined } | null;
  folders: Folder[];
  onClose: () => void;
  onMoved: (target: string | null) => void;
}) {
  const service = useServices().folders;
  const refresh = useRefreshFolders();
  const [target, setTarget] = useState<string | null>(item?.folderId ?? null);
  const move = useMutation<number, ServiceError>({
    mutationFn: () => service!.move([item!.id], target),
    onSuccess: async () => {
      await refresh();
      onMoved(target);
    },
  });
  const itemId = item?.id;
  const folderId = item?.folderId;
  const resetMove = move.reset;
  useEffect(() => {
    if (itemId) {
      setTarget(folderId ?? null);
      resetMove();
    }
  }, [itemId, folderId, resetMove]);
  return (
    <FolderDestinationDialog
      open={Boolean(item && service)}
      title="Move to folder"
      folders={folders}
      value={target}
      onChange={setTarget}
      onClose={onClose}
      busy={move.isPending}
      error={move.error}
      moveDisabled={target === (folderId ?? null)}
      onMove={() => move.mutate()}
      onCreated={refresh}
    />
  );
}

/**
 * The selection dock: a floating bar of labelled actions for the ticked items and folders. Edit opens
 * the one ticked item or folder; Merge combines the ticked folders into one you choose; Move puts everything in a folder
 * (or the top level); Trash removes them, folders with their contents, as a single folder delete does.
 */
export function KnowledgeBulkActions({
  items,
  folderIds,
  folders,
  busy,
  onDone,
  onClear,
  onEditFolder,
}: {
  items: Array<{ id: string; title: string }>;
  folderIds: string[];
  folders: Folder[];
  busy: boolean;
  onDone: (notice: string) => Promise<void> | void;
  onClear: () => void;
  onEditFolder?: (folder: Folder) => void;
}) {
  const { folders: service, trash } = useServices();
  const refresh = useRefreshFolders();
  const [moving, setMoving] = useState(false);
  const [trashing, setTrashing] = useState(false);
  const [merging, setMerging] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const folderById = useMemo(
    () => new Map(folders.map((folder) => [folder.id, folder])),
    [folders],
  );
  const choices = useMemo(() => excludeFolderTrees(folders, folderIds), [folders, folderIds]);
  const count = items.length + folderIds.length;
  const label = [
    items.length ? items.length + ' item' + (items.length === 1 ? '' : 's') : '',
    folderIds.length ? folderIds.length + ' folder' + (folderIds.length === 1 ? '' : 's') : '',
  ]
    .filter(Boolean)
    .join(' and ');
  const move = useMutation<void, ServiceError>({
    mutationFn: async () => {
      if (!service) return;
      if (items.length)
        await service.move(
          items.map((item) => item.id),
          target,
        );
      for (const id of folderIds) {
        const folder = folderById.get(id);
        if (folder && folder.id !== target)
          await service.update(id, {
            name: folder.name,
            parentId: target,
            ...(folder.description ? { description: folder.description } : {}),
          });
      }
    },
    onSuccess: async () => {
      setMoving(false);
      await refresh();
      onClear();
      await onDone(
        label +
          ' moved to ' +
          (target
            ? (folders.find((f) => f.id === target)?.path ?? 'the folder')
            : 'the top level') +
          '.',
      );
    },
  });
  const toTrash = useMutation<void, ServiceError>({
    mutationFn: async () => {
      for (const item of items) await trash?.move(item.id);
      for (const id of folderIds) await service?.remove(id);
    },
    onSuccess: async () => {
      setTrashing(false);
      await refresh();
      onClear();
      await onDone(label + ' moved to Trash. Restore from Trash at any time.');
    },
  });
  const merge = useMutation<void, ServiceError>({
    mutationFn: async () => {
      if (!service?.merge || !target) return;
      for (const id of folderIds) if (id !== target) await service.merge(id, target);
    },
    onSuccess: async () => {
      setMerging(false);
      await refresh();
      onClear();
      await onDone(
        label +
          ' merged into ' +
          (folders.find((f) => f.id === target)?.path ?? 'the folder') +
          '.',
      );
    },
  });
  if (!count) return null;
  // A folder cannot move into itself or one of its own subfolders.
  const blocked = new Set(folderIds);
  const single = count === 1;
  const oneFolder =
    single && folderIds.length === 1
      ? folders.find((folder) => folder.id === folderIds[0])
      : undefined;
  // Merging needs a target outside every ticked folder's own tree, and is only offered for folders.
  const mergeTargets = choices.filter((folder) => !blocked.has(folder.id));
  const dock = (
    <div
      className="bulk-bar knowledge-bulk selection-dock"
      role="toolbar"
      aria-label="Actions for the selected knowledge"
    >
      <span className="selection-dock-count">
        <strong>{label}</strong> selected
      </span>
      <div className="bulk-actions">
        {single && items.length === 1 && (
          <ActionLink
            to={'/knowledge/' + encodeURIComponent(items[0]!.id) + '/edit'}
            title="Edit"
            iconOnly={false}
            tooltip={false}
            aria-label={'Edit ' + items[0]!.title}
            disabled={busy}
          >
            <Edit20Regular aria-hidden="true" />
            <span>Edit</span>
          </ActionLink>
        )}
        {oneFolder && onEditFolder && (
          <Button
            variant="ghost"
            title="Edit folder"
            aria-label={'Edit folder ' + oneFolder.name}
            disabled={busy}
            onClick={() => onEditFolder(oneFolder)}
          >
            <Edit20Regular aria-hidden="true" />
            <span>Edit</span>
          </Button>
        )}
        {service?.merge && folderIds.length > 0 && items.length === 0 && (
          <Button
            variant="ghost"
            title="Merge into…"
            aria-label="Merge into another folder"
            disabled={busy}
            onClick={() => {
              setTarget(null);
              merge.reset();
              setMerging(true);
            }}
          >
            <Merge20Regular aria-hidden="true" />
            <span>Merge</span>
          </Button>
        )}
        {service && (
          <Button
            variant="ghost"
            title="Move to folder"
            aria-label="Move to folder"
            disabled={busy}
            onClick={() => {
              setTarget(null);
              move.reset();
              setMoving(true);
            }}
          >
            <FolderArrowRight20Regular aria-hidden="true" />
            <span>Move to folder</span>
          </Button>
        )}
        <Button
          variant="ghost"
          className="destructive-action"
          title="Move to Trash"
          aria-label="Move to Trash"
          disabled={busy || (!trash && items.length > 0)}
          onClick={() => {
            toTrash.reset();
            setTrashing(true);
          }}
        >
          <Delete20Regular aria-hidden="true" />
          <span>Move to Trash</span>
        </Button>
        <span className="selection-dock-divider" aria-hidden="true" />
        <Button
          iconOnly
          variant="ghost"
          title="Clear selection"
          aria-label="Clear selection"
          disabled={busy}
          onClick={onClear}
        >
          <Dismiss20Regular aria-hidden="true" />
        </Button>
      </div>
      <FolderDestinationDialog
        open={merging}
        title={'Merge ' + label + ' into…'}
        folders={mergeTargets}
        value={target}
        onChange={setTarget}
        description="Everything inside moves to the folder you choose. Subfolders with the same name are combined."
        actionLabel="Merge"
        allowRoot={false}
        busy={merge.isPending}
        error={merge.error}
        onClose={() => setMerging(false)}
        onMove={() => merge.mutate()}
        onCreated={refresh}
      />
      <FolderDestinationDialog
        open={moving}
        title={'Move ' + label}
        folders={choices}
        value={target}
        onChange={setTarget}
        busy={move.isPending}
        error={move.error}
        onClose={() => setMoving(false)}
        onMove={() => move.mutate()}
        onCreated={refresh}
      />
      <Presence>
        {trashing && (
          <Dialog
            key="trash"
            open
            title={'Move ' + label + ' to Trash?'}
            busy={toTrash.isPending}
            onClose={() => setTrashing(false)}
            description="They leave search now. You can restore them from Trash."
          >
            <div className="dialog-body">
              {toTrash.error && <ServiceFailure error={toTrash.error} />}
              <div className="dialog-actions">
                <Button variant="secondary" onClick={() => setTrashing(false)}>
                  Cancel
                </Button>
                <Button variant="danger" busy={toTrash.isPending} onClick={() => toTrash.mutate()}>
                  Move to Trash
                </Button>
              </div>
            </div>
          </Dialog>
        )}
      </Presence>
    </div>
  );
  const slot = document.getElementById('knowledge-selection-slot');
  return slot ? createPortal(dock, slot) : dock;
}
