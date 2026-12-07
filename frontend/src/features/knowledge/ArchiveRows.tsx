import { Button } from '../../components/primitives';
import { Dismiss20Regular, Folder20Regular } from '../../components/ui/appIcons';
import { validateKnowledgeFile } from '../../domain/knowledge';
import { archiveBase } from './archives';
import type { FolderPick, PickedFile } from './uploadFolder';

/**
 * An archive chosen for the batch: its files once opened (paths inside the archive), and where they go — a folder named
 * after the archive file, or a new folder named by the person.
 */
export type ArchivePick = {
  id: string;
  name: string;
  size: number;
  folder: 'archive' | 'new';
  newName: string;
  files: PickedFile[];
  status: 'opening' | 'ready' | 'failed';
  error?: string;
};

/** The folder an archive's files are added in. Slashes are replaced so the name stays one folder, never a path. */
export function archiveFolder(archive: ArchivePick): string {
  const own =
    archive.folder === 'new'
      ? archive.newName
          .replace(/[/\\]+/g, ' ')
          .trim()
          .slice(0, 120)
      : '';
  return own || archiveBase(archive.name);
}

const supportedCache = new WeakMap<PickedFile[], number>();
/** How many of an opened archive's files can be added (the others are skipped with a reason). */
function supported(archive: ArchivePick): number {
  const known = supportedCache.get(archive.files);
  if (known !== undefined) return known;
  const count = archive.files.filter((entry) => !validateKnowledgeFile(entry.file)).length;
  supportedCache.set(archive.files, count);
  return count;
}

/** Files the batch will add: the chosen ones that can be added, and those inside opened archives. */
export function addCount(picked: FolderPick | null, archives: readonly ArchivePick[]): number {
  const opened = archives.filter((archive) => archive.status === 'ready');
  return (picked?.files.length ?? 0) + opened.reduce((sum, archive) => sum + supported(archive), 0);
}

/** "Specs and 2 files · 1 archive": a short heading for everything chosen. */
export function batchSummary(picked: FolderPick | null, archives: readonly ArchivePick[]): string {
  const parts = [
    picked?.name ?? '',
    archives.length ? archives.length + (archives.length === 1 ? ' archive' : ' archives') : '',
  ];
  return parts.filter(Boolean).join(' · ') || 'Nothing chosen';
}

/** "120 KB", "4.2 MB": a file size a person reads at a glance. */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return (
    value.toLocaleString(undefined, { maximumFractionDigits: value < 10 ? 1 : 0 }) +
    ' ' +
    units[unit]
  );
}

/** One row per chosen archive: its state while it opens, then how many files it brings and which folder they go in. */
export function ArchiveRows({
  archives,
  disabled,
  onChange,
}: {
  archives: readonly ArchivePick[];
  disabled: boolean;
  onChange: (update: (current: ArchivePick[]) => ArchivePick[]) => void;
}) {
  const set = (id: string, change: Partial<ArchivePick>) =>
    onChange((current) =>
      current.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)),
    );
  return (
    <>
      {archives.map((archive) => {
        const usable = archive.status === 'ready' ? supported(archive) : 0;
        const skipped = archive.files.length - usable;
        return (
          <li key={archive.id} className="batch-row batch-archive" data-status={archive.status}>
            <Folder20Regular aria-hidden="true" />
            <span className="batch-row-name" title={archive.name}>
              {archive.name}
            </span>
            <span
              className={
                'batch-row-meta ' + (archive.status === 'failed' ? 'field-error' : 'muted')
              }
              role={archive.status === 'failed' ? 'alert' : undefined}
            >
              {archive.status === 'opening'
                ? 'Opening…'
                : archive.status === 'failed'
                  ? archive.error
                  : usable +
                    (usable === 1 ? ' file' : ' files') +
                    (skipped ? ' · ' + skipped + ' not supported' : '') +
                    ' · ' +
                    fileSize(archive.size)}
            </span>
            {!disabled && (
              <Button
                iconOnly
                type="button"
                variant="ghost"
                title="Remove"
                aria-label={'Remove ' + archive.name}
                onClick={() =>
                  onChange((current) => current.filter((entry) => entry.id !== archive.id))
                }
              >
                <Dismiss20Regular aria-hidden="true" />
              </Button>
            )}
            {archive.status === 'ready' && usable > 0 && (
              <fieldset className="archive-folder" disabled={disabled}>
                <legend className="sr-only">{'Where the files of ' + archive.name + ' go'}</legend>
                <label>
                  <input
                    type="radio"
                    name={'archive-folder-' + archive.id}
                    checked={archive.folder === 'archive'}
                    onChange={() => set(archive.id, { folder: 'archive' })}
                  />
                  Folder named after the file: <strong>{archiveBase(archive.name)}</strong>
                </label>
                <label>
                  <input
                    type="radio"
                    name={'archive-folder-' + archive.id}
                    checked={archive.folder === 'new'}
                    onChange={() => set(archive.id, { folder: 'new' })}
                  />
                  New folder
                </label>
                {archive.folder === 'new' && (
                  <input
                    type="text"
                    className="archive-folder-name"
                    aria-label={'New folder name for ' + archive.name}
                    value={archive.newName}
                    maxLength={120}
                    placeholder={archiveBase(archive.name)}
                    onChange={(event) => set(archive.id, { newName: event.target.value })}
                  />
                )}
              </fieldset>
            )}
          </li>
        );
      })}
    </>
  );
}
