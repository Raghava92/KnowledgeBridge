import { validateKnowledgeFile } from '../../domain/knowledge';
import type { KnowledgeMetadata } from '../../domain/knowledge';
import { endActivity, putActivity } from '../../services/activity';
import type { FolderService } from '../../services/folderService';
import type { KnowledgeService } from '../../services/knowledgeService';

/** A file chosen as part of a folder, with its path inside that folder ("Specs/2025/plan.pdf", root folder first). */
export type PickedFile = { file: File; path: string };

/**
 * What was chosen to add: any number of folders (paths "Specs/2025/a.pdf") and separate files (paths with no folder, "a.pdf"),
 * with a short name for the batch, the files that can be added and the ones that cannot (with the reason).
 */
export type FolderPick = {
  name: string;
  files: PickedFile[];
  skipped: Array<PickedFile & { reason: string }>;
};

/** The top-level folders of a batch, in the order they were chosen. */
export function topFolders(files: readonly PickedFile[]): string[] {
  return [
    ...new Set(
      files.filter((file) => file.path.includes('/')).map((file) => file.path.split('/')[0]!),
    ),
  ];
}

/** "Specs", "3 folders", "Specs and 2 files", "4 files": a short name for what a batch holds. */
export function batchName(files: readonly PickedFile[]): string {
  const tops = topFolders(files);
  const loose = files.filter((file) => !file.path.includes('/')).length;
  const folders = tops.length === 1 ? tops[0]! : tops.length ? tops.length + ' folders' : '';
  const separate = loose ? loose + (loose === 1 ? ' file' : ' files') : '';
  return [folders, separate].filter(Boolean).join(' and ') || 'Nothing chosen';
}

/** Splits picked files into addable and skipped. A file already in the batch (same path and size) is not added twice. */
export function folderPick(files: PickedFile[], previous?: FolderPick): FolderPick {
  const out: FolderPick = {
    name: '',
    files: [...(previous?.files ?? [])],
    skipped: [...(previous?.skipped ?? [])],
  };
  const seen = new Set(out.files.map((file) => file.path + ':' + file.file.size));
  for (const picked of files) {
    if (seen.has(picked.path + ':' + picked.file.size)) continue;
    seen.add(picked.path + ':' + picked.file.size);
    // Hidden system files (".DS_Store", "Thumbs.db") are never knowledge.
    const base = picked.path.split('/').pop() ?? '';
    if (
      base.startsWith('.') ||
      base.toLowerCase() === 'thumbs.db' ||
      base.toLowerCase() === 'desktop.ini'
    )
      continue;
    const problem = validateKnowledgeFile(picked.file);
    if (problem) out.skipped.push({ ...picked, reason: problem });
    else out.files.push(picked);
  }
  out.name = batchName([...out.files, ...out.skipped]);
  return out;
}

/** Files from a folder input (webkitdirectory): each carries its own relative path. */
export function fromFolderInput(list: FileList | null): PickedFile[] {
  return Array.from(list ?? []).map((file) => ({
    file,
    path: file.webkitRelativePath || file.name,
  }));
}

async function walk(entry: FileSystemEntry, out: PickedFile[]): Promise<void> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject),
    );
    out.push({ file, path: entry.fullPath.replace(/^[/]/, '') });
    return;
  }
  if (!entry.isDirectory) return;
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // readEntries returns at most about a hundred entries per call; read until it returns none.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (!batch.length) break;
    for (const child of batch) await walk(child, out);
  }
}

/**
 * The files and folders dropped on the page. Returns null when nothing dropped was a folder (plain files keep the
 * ordinary file path), otherwise every file inside, with paths.
 */
export async function fromDrop(transfer: DataTransfer): Promise<PickedFile[] | null> {
  const entries: FileSystemEntry[] = [];
  for (const item of Array.from(transfer.items)) {
    const entry = item.webkitGetAsEntry();
    if (entry) entries.push(entry);
  }
  if (!entries.some((entry) => entry.isDirectory)) return null;
  const out: PickedFile[] = [];
  for (const entry of entries) await walk(entry, out);
  return out;
}

/** What a folder upload did: items added, files that failed and the folder created for the top level. */
export type FolderResult = {
  added: number;
  failed: Array<{ path: string; message: string }>;
  folderId: string | null;
};

/**
 * Adds every file of {@code pick} as its own item inside a matching folder tree under {@code parentId}: "Specs/2025/a.pdf"
 * lands in Specs › 2025. Files go one at a time so large ones never compete; progress shows in the activity panel.
 * {@code stopped} is checked between files.
 */
export async function uploadFolder(
  pick: FolderPick,
  options: {
    knowledge: KnowledgeService;
    folders: FolderService;
    parentId: string | null;
    metadata: Pick<KnowledgeMetadata, 'accessGroup' | 'downloadAllowed'>;
    stopped: () => boolean;
  },
): Promise<FolderResult> {
  const task = 'folder-' + crypto.randomUUID();
  const folderIds = new Map<string, string>();
  const failed: FolderResult['failed'] = pick.skipped.map((item) => ({
    path: item.path,
    message: item.reason,
  }));
  let added = 0;
  const show = (current?: string) =>
    putActivity({
      id: task,
      kind: 'folder',
      label: 'Adding ' + pick.name,
      done: added + failed.length - pick.skipped.length,
      total: pick.files.length,
      unit: 'items',
      failed: failed.length,
      ...(current ? { detail: current } : {}),
    });
  try {
    show();
    // Each top folder first, so the result can link to the first one even when every file sits in a subfolder.
    const tops = topFolders(pick.files);
    for (const top of tops)
      folderIds.set(top, (await options.folders.ensurePath(top, options.parentId)).id);
    for (const { file, path } of pick.files) {
      if (options.stopped()) break;
      // A separate file (no folder in its path) goes straight into the chosen destination.
      const directory = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : null;
      show(path);
      try {
        let folderId =
          directory === null ? (options.parentId ?? undefined) : folderIds.get(directory);
        if (directory !== null && !folderId) {
          folderId = (await options.folders.ensurePath(directory, options.parentId)).id;
          folderIds.set(directory, folderId);
        }
        const title = file.name.replace(/\.[^./]+$/, '').slice(0, 120) || file.name.slice(0, 120);
        await options.knowledge.upload(file, crypto.randomUUID(), {
          title,
          ...(folderId ? { folderId } : {}),
          ...options.metadata,
        });
        added++;
      } catch (error) {
        failed.push({ path, message: error instanceof Error ? error.message : 'Upload failed' });
      }
    }
  } finally {
    endActivity(task);
  }
  const tops = topFolders(pick.files);
  return {
    added,
    failed,
    folderId: tops.length === 1 ? (folderIds.get(tops[0]!) ?? null) : options.parentId,
  };
}

/** One row of a batch as the person sees it: a chosen top folder or a separate file, with what it brings. */
export type BatchEntry = {
  key: string;
  kind: 'folder' | 'file';
  name: string;
  files: number;
  bytes: number;
};

/** The rows of a batch, in the order they were chosen: each top folder once, then each separate file. */
export function batchEntries(pick: FolderPick): BatchEntry[] {
  const rows = new Map<string, BatchEntry>();
  for (const { file, path } of [...pick.files, ...pick.skipped]) {
    const folder = path.includes('/') ? path.split('/')[0]! : null;
    const key = folder === null ? 'file:' + path : 'folder:' + folder;
    const row = rows.get(key) ?? {
      key,
      kind: folder === null ? 'file' : 'folder',
      name: folder ?? path,
      files: 0,
      bytes: 0,
    };
    row.files += 1;
    row.bytes += file.size;
    rows.set(key, row);
  }
  return [...rows.values()];
}

/** The batch without one of its rows (a whole top folder or one separate file); null when nothing is left. */
export function withoutEntry(pick: FolderPick, key: string): FolderPick | null {
  const keep = (path: string) =>
    key.startsWith('folder:')
      ? !path.startsWith(key.slice('folder:'.length) + '/')
      : 'file:' + path !== key;
  const files = pick.files.filter((file) => keep(file.path));
  const skipped = pick.skipped.filter((file) => keep(file.path));
  if (!files.length && !skipped.length) return null;
  return { name: batchName([...files, ...skipped]), files, skipped };
}
