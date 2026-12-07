import type { PickedFile } from './uploadFolder';

/** Archives opened in the browser. */
const LOCAL = /\.(?:zip|tar|tar\.gz|tgz|gz)$/i;
/** Archives the server opens and returns as a ZIP. */
const REMOTE = /\.(?:7z|tar\.xz|txz|tar\.bz2|tbz2?)$/i;
/** Archive formats that cannot be opened here, with what to do instead. */
const CLOSED = /\.(?:rar|cab|arj|lzh|ace|iso|dmg)$/i;

/** The most files one archive may hold; the server applies the same limit. */
export const MAX_ARCHIVE_FILES = 5000;
/** The most an archive may expand to, in bytes (2 GB, the largest single upload). */
export const MAX_EXPANDED_BYTES = 2 * 1024 ** 3;
/** Past this size, the expanded files may be at most {@link MAX_RATIO} times the archive: beyond that it is an archive bomb. */
const RATIO_FLOOR = 100 * 1024 ** 2;
const MAX_RATIO = 200;

/** Opened in the browser, opened by the server, or not openable here. */
export type ArchiveKind = 'local' | 'remote' | 'closed';

/** Whether a file is an archive, and who can open it. */
export function archiveKind(name: string): ArchiveKind | null {
  if (REMOTE.test(name)) return 'remote';
  if (LOCAL.test(name)) return 'local';
  if (CLOSED.test(name)) return 'closed';
  return null;
}

/** "Q3 reports.tar.gz" → "Q3 reports": the archive's name without its archive extensions. */
export function archiveBase(name: string): string {
  return (
    name.replace(/\.(?:tar\.(?:gz|xz|bz2)|tgz|txz|tbz2?|zip|tar|gz|7z|rar)$/i, '').trim() ||
    'Archive'
  );
}

/**
 * The path of an entry inside the archive with forward slashes and no empty or "." parts; null when it would climb out
 * ("..", a drive letter) or names nothing, so such an entry is never added.
 */
export function safeEntryPath(name: string): string | null {
  const kept: string[] = [];
  for (const part of name.replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..' || part.includes(':') || part.includes('\0')) return null;
    kept.push(part);
  }
  return kept.length ? kept.join('/') : null;
}

class Budget {
  files = 0;
  bytes = 0;
  constructor(private readonly archiveSize: number) {}
  take(size: number) {
    this.files += 1;
    this.bytes += size;
    if (this.files > MAX_ARCHIVE_FILES) {
      throw new Error(
        'This archive has more than ' +
          MAX_ARCHIVE_FILES.toLocaleString() +
          ' files. Split it into smaller archives.',
      );
    }
    if (this.bytes > MAX_EXPANDED_BYTES)
      throw new Error('This archive expands to more than 2 GB. Split it into smaller archives.');
    if (this.bytes > RATIO_FLOOR && this.bytes > this.archiveSize * MAX_RATIO) {
      throw new Error('This archive expands far beyond its own size, so it was not opened.');
    }
  }
}

/** A file from the archive, with its path inside the archive; hidden system entries (macOS "__MACOSX") are left out. */
function entry(path: string, data: Uint8Array, budget: Budget, size: number): PickedFile | null {
  const safe = safeEntryPath(path);
  if (!safe || safe.split('/').some((part) => part === '__MACOSX')) return null;
  budget.take(size);
  const name = safe.split('/').pop()!;
  return { file: new File([data as Uint8Array<ArrayBuffer>], name), path: safe };
}

async function readZip(source: Blob, budget: Budget): Promise<PickedFile[]> {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(source);
  const out: PickedFile[] = [];
  for (const item of Object.values(zip.files)) {
    if (item.dir) continue;
    const data = await item.async('uint8array');
    const picked = entry(item.name, data, budget, data.byteLength);
    if (picked) out.push(picked);
  }
  return out;
}

function field(bytes: Uint8Array, start: number, length: number): string {
  const slice = bytes.subarray(start, start + length);
  const end = slice.indexOf(0);
  return new TextDecoder().decode(end === -1 ? slice : slice.subarray(0, end));
}

/** Reads a TAR (ustar, GNU long names and pax paths): regular files only, links and devices skipped. */
export function readTar(
  bytes: Uint8Array,
  budget: Budget = new Budget(bytes.byteLength),
): PickedFile[] {
  const out: PickedFile[] = [];
  let offset = 0;
  let longName: string | null = null;
  while (offset + 512 <= bytes.length) {
    const header = bytes.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const size = parseInt(field(header, 124, 12).trim() || '0', 8);
    if (!Number.isFinite(size) || size < 0) throw new Error('This archive is damaged.');
    const type = String.fromCharCode(header[156] ?? 0);
    const start = offset + 512;
    const data = bytes.subarray(start, start + size);
    offset = start + Math.ceil(size / 512) * 512;
    if (type === 'L') {
      longName = field(data, 0, data.length);
      continue;
    }
    if (type === 'x') {
      longName =
        /(?:^|\n)\d+ path=([^\n]*)\n/.exec(new TextDecoder().decode(data))?.[1] ?? longName;
      continue;
    }
    if (type !== '0' && type !== '\0') {
      longName = null;
      continue;
    }
    const prefix = field(header, 345, 155);
    const path = longName ?? (prefix ? prefix + '/' : '') + field(header, 0, 100);
    longName = null;
    const picked = entry(path, data.slice(), budget, size);
    if (picked) out.push(picked);
  }
  return out;
}

async function gunzip(file: Blob): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined')
    throw new Error('This browser cannot open .gz files. Use ZIP instead.');
  return new Uint8Array(
    await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
  );
}

const isTar = (bytes: Uint8Array) => bytes.length >= 262 && field(bytes, 257, 5) === 'ustar';

/**
 * Every file inside {@code file}, with its path inside the archive ("Q3/summary.pdf"). ZIP, TAR and gzip open in the browser;
 * 7z, tar.xz and tar.bz2 go to {@code remote} (the server), which returns them as a ZIP. Throws an Error with a message
 * a person can act on when the archive cannot be opened.
 */
export async function expandArchive(
  file: File,
  remote?: (file: File) => Promise<Blob>,
): Promise<PickedFile[]> {
  const kind = archiveKind(file.name);
  const budget = new Budget(file.size);
  if (kind === 'closed')
    throw new Error(
      'RAR and similar archives cannot be opened here. Save it as ZIP or 7z and add it again.',
    );
  if (kind === 'remote') {
    if (!remote)
      throw new Error(
        '7z archives are opened by the server, which is not connected. Use ZIP instead.',
      );
    let zip: Blob;
    try {
      zip = await remote(file);
    } catch {
      throw new Error(
        'This archive could not be opened. It may be encrypted, damaged, or larger than 2 GB or 5,000 files.',
      );
    }
    return readZip(zip, budget);
  }
  try {
    if (/\.zip$/i.test(file.name)) return await readZip(file, budget);
    if (/\.tar$/i.test(file.name)) return readTar(new Uint8Array(await file.arrayBuffer()), budget);
    const bytes = await gunzip(file);
    if (isTar(bytes)) return readTar(bytes, budget);
    const inner = file.name.replace(/\.gz$/i, '');
    const single = entry(inner, bytes, budget, bytes.byteLength);
    return single ? [single] : [];
  } catch (error) {
    if (error instanceof Error && /archive|browser/i.test(error.message)) throw error;
    throw new Error('This archive could not be opened. It may be encrypted or damaged.');
  }
}
