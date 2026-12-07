import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowLeft20Regular,
  Folder20Regular,
  FolderAdd20Regular,
  ChevronRight16Regular,
} from '../../components/ui/appIcons';
import { Button } from '../../components/primitives';
import { Dialog } from '../../components/primitives';
import { SearchField } from '../../components/ui/SearchField';
import { ServiceFailure } from '../../components/ui/ServiceFailure';
import { rankSearch, searchable } from '../../domain/search';
import { folderInputSchema, folderTrail, foldersByParent } from '../../services/folderService';
import type { Folder, FolderInput } from '../../services/folderService';
import type { ServiceError } from '../../services/errors';
import { useServices } from '../../services/ServicesProvider';

/** Browses permitted destinations and creates a destination only after explicit submission; moving stays with the caller. */
export function FolderDestinationDialog({
  open,
  title,
  folders,
  value,
  onChange,
  onClose,
  onMove,
  onCreated,
  busy,
  error,
  moveDisabled = false,
  actionLabel = 'Move',
  allowRoot = true,
  description,
}: {
  open: boolean;
  title: string;
  folders: Folder[];
  value: string | null;
  onChange: (id: string | null) => void;
  onClose: () => void;
  onMove: () => void;
  onCreated: () => Promise<unknown>;
  busy: boolean;
  error: ServiceError | null;
  moveDisabled?: boolean;
  actionLabel?: string;
  allowRoot?: boolean;
  description?: string;
}) {
  const { folders: service } = useServices();
  const [search, setSearch] = useState('');
  const [all, setAll] = useState(false);
  const [created, setCreated] = useState<Folder[]>([]);
  const [creating, setCreating] = useState<{ parentId: string | null } | null>(null);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState('');
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) {
      setSearch('');
      setAll(false);
      setCreated([]);
      setCreating(null);
      setProblem('');
    }
  }, [open]);
  const available = useMemo(
    () => [...new Map([...folders, ...created].map((folder) => [folder.id, folder])).values()],
    [folders, created],
  );
  const children = useMemo(() => foldersByParent(available), [available]);
  const trail = useMemo(() => folderTrail(available, value), [available, value]);
  const current = trail.at(-1);
  const indexed = useMemo(
    () =>
      available.map((folder) => ({
        folder,
        search: searchable(folder.name, folder.path + ' ' + folder.name),
      })),
    [available],
  );
  const shown = useMemo(
    () =>
      search.trim()
        ? indexed
            .map((entry) => ({ ...entry, score: rankSearch(entry.search, search) }))
            .filter((entry) => entry.score > 0)
            .sort((a, b) => b.score - a.score || a.folder.path.localeCompare(b.folder.path))
            .map((entry) => entry.folder)
        : all
          ? [...available].sort((a, b) => a.path.localeCompare(b.path))
          : (children.get(value ?? '') ?? []),
    [search, all, available, indexed, children, value],
  );
  const create = useMutation<Folder, ServiceError, FolderInput>({
    mutationFn: (input) => service!.create(input),
    onSuccess: async (folder) => {
      setCreated((previous) => [...previous, folder]);
      onChange(folder.id);
      setCreating(null);
      setName('');
      setSearch('');
      setAll(false);
      await onCreated();
    },
    retry: false,
  });
  const working = busy || create.isPending;
  function choose(id: string | null) {
    onChange(id);
    setSearch('');
    setAll(false);
    root.current
      ?.querySelector<HTMLInputElement>('input[type="search"]')
      ?.focus({ preventScroll: true });
  }
  function newFolder(parentId: string | null) {
    create.reset();
    setProblem('');
    setName('');
    setCreating({ parentId });
  }
  return (
    <Dialog
      open={open}
      title={title}
      className="composer-panel folder-destination-dialog"
      lightDismiss
      busy={working}
      onClose={onClose}
    >
      <div
        ref={root}
        className="folder-destination-content"
        onKeyDown={(event) => {
          if (
            !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) ||
            event.altKey ||
            event.ctrlKey ||
            event.metaKey
          )
            return;
          const rows = [
            ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-folder-option]'),
          ];
          if (
            !rows.length ||
            (event.target instanceof HTMLInputElement && event.key !== 'ArrowDown')
          )
            return;
          const index = rows.indexOf(document.activeElement as HTMLButtonElement);
          const next =
            event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? rows.length - 1
                : event.key === 'ArrowDown'
                  ? (index + 1) % rows.length
                  : (index - 1 + rows.length) % rows.length;
          event.preventDefault();
          rows[next]?.focus();
        }}
      >
        {description && <p className="muted">{description}</p>}
        <SearchField
          autoFocus
          label="Search destination folders"
          placeholder="Search folders"
          value={search}
          onChange={setSearch}
        />
        <nav className="folder-destination-path" aria-label="Destination path">
          <Button variant="ghost" disabled={working} onClick={() => choose(null)}>
            Company knowledge
          </Button>
          {trail.map((folder) => (
            <span key={folder.id}>
              <ChevronRight16Regular aria-hidden="true" />
              <Button
                variant="ghost"
                disabled={working}
                aria-current={folder.id === value ? 'location' : undefined}
                onClick={() => choose(folder.id)}
              >
                {folder.name}
              </Button>
            </span>
          ))}
        </nav>
        <div className="folder-destination-tools">
          {value && (
            <Button
              variant="ghost"
              disabled={working}
              onClick={() => choose(current?.parentId ?? null)}
            >
              <ArrowLeft20Regular aria-hidden="true" />
              Parent folder
            </Button>
          )}
          <Button
            variant="ghost"
            aria-pressed={all}
            onClick={() => setAll((previous) => !previous)}
            disabled={working}
          >
            All folders
          </Button>
          {service && (
            <>
              <Button variant="secondary" disabled={working} onClick={() => newFolder(null)}>
                <FolderAdd20Regular aria-hidden="true" />
                New folder
              </Button>
              <Button
                variant="secondary"
                disabled={working || !value}
                onClick={() => newFolder(value)}
              >
                <FolderAdd20Regular aria-hidden="true" />
                New subfolder
              </Button>
            </>
          )}
        </div>
        <div
          className="folder-destination-list"
          data-dialog-scroll
          role="group"
          aria-label="Available destination folders"
        >
          {allowRoot && (
            <button
              type="button"
              data-folder-option
              disabled={working}
              aria-pressed={value === null}
              onClick={() => choose(null)}
            >
              <Folder20Regular aria-hidden="true" />
              <span>
                <strong>Top level (no folder)</strong>
                <small>Company knowledge</small>
              </span>
            </button>
          )}
          {shown.map((folder) => (
            <button
              type="button"
              key={folder.id}
              data-folder-option
              disabled={working}
              aria-label={'Choose folder ' + folder.path}
              onClick={() => choose(folder.id)}
            >
              <Folder20Regular aria-hidden="true" />
              <span>
                <strong>{folder.name}</strong>
                <small>{folder.path}</small>
              </span>
              <ChevronRight16Regular aria-hidden="true" />
            </button>
          ))}
          {!shown.length && (
            <p className="muted" role="status">
              {search.trim()
                ? 'No folders match.'
                : 'No subfolders here. Move here or create a folder.'}
            </p>
          )}
        </div>
        {creating && (
          <form
            className="folder-destination-create"
            onSubmit={(event) => {
              event.preventDefault();
              const parsed = folderInputSchema.safeParse({ name, parentId: creating.parentId });
              if (!parsed.success) {
                setProblem(parsed.error.issues[0]?.message ?? 'Enter a folder name.');
                return;
              }
              setProblem('');
              create.mutate(parsed.data);
            }}
          >
            <label className="form-field">
              Folder name
              <input
                autoFocus
                required
                maxLength={120}
                value={name}
                disabled={working}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <p className="muted">
              Create in{' '}
              {creating.parentId
                ? available.find((folder) => folder.id === creating.parentId)?.path
                : 'Company knowledge'}
              .
            </p>
            {problem && (
              <p className="field-error" role="alert">
                {problem}
              </p>
            )}
            {create.error && <ServiceFailure error={create.error} />}
            <div className="page-actions">
              <Button variant="ghost" disabled={working} onClick={() => setCreating(null)}>
                Cancel new folder
              </Button>
              <Button type="submit" busy={create.isPending}>
                Create folder
              </Button>
            </div>
          </form>
        )}
        <p className="folder-destination-selected" role="status">
          Destination: <strong>{current?.path ?? 'Company knowledge'}</strong>
        </p>
        {error && <ServiceFailure error={error} />}
        <div className="dialog-actions">
          <Button variant="secondary" disabled={working} onClick={onClose}>
            Cancel
          </Button>
          <Button
            busy={busy}
            disabled={working || creating !== null || moveDisabled || (!allowRoot && !value)}
            onClick={onMove}
          >
            {actionLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
