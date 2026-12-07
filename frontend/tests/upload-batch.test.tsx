import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import JSZip from 'jszip';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';
import {
  archiveBase,
  archiveKind,
  expandArchive,
  readTar,
  safeEntryPath,
} from '../src/features/knowledge/archives';
import { batchEntries, folderPick, withoutEntry } from '../src/features/knowledge/uploadFolder';

beforeEach(prepareWorkspace);

const text = (name: string, body = 'Some knowledge') =>
  new File([body], name, { type: 'text/plain' });

/** A minimal ustar archive holding the given files. */
function tar(files: Record<string, string>): Uint8Array {
  const blocks: Uint8Array[] = [];
  for (const [name, body] of Object.entries(files)) {
    const header = new Uint8Array(512);
    header.set(new TextEncoder().encode(name), 0);
    header.set(new TextEncoder().encode(body.length.toString(8).padStart(11, '0')), 124);
    header[156] = '0'.charCodeAt(0);
    header.set(new TextEncoder().encode('ustar'), 257);
    const data = new Uint8Array(Math.ceil(body.length / 512) * 512);
    data.set(new TextEncoder().encode(body));
    blocks.push(header, data);
  }
  blocks.push(new Uint8Array(1024));
  const out = new Uint8Array(blocks.reduce((sum, block) => sum + block.length, 0));
  let at = 0;
  for (const block of blocks) {
    out.set(block, at);
    at += block.length;
  }
  return out;
}

describe('archives', () => {
  it('knows which archives open where', () => {
    expect(archiveKind('a.zip')).toBe('local');
    expect(archiveKind('a.tar.gz')).toBe('local');
    expect(archiveKind('a.7z')).toBe('remote');
    expect(archiveKind('a.tar.xz')).toBe('remote');
    expect(archiveKind('a.rar')).toBe('closed');
    expect(archiveKind('a.pdf')).toBeNull();
    expect(archiveBase('Q3 reports.tar.gz')).toBe('Q3 reports');
  });

  it('never lets a path climb out of the archive', () => {
    expect(safeEntryPath('../etc/passwd')).toBeNull();
    expect(safeEntryPath('C:\\Windows\\x.txt')).toBeNull();
    expect(safeEntryPath('./docs//a.txt')).toBe('docs/a.txt');
  });

  it('reads TAR files and skips unsafe entries', () => {
    const files = readTar(tar({ 'docs/a.txt': 'alpha', '../evil.txt': 'no', 'b.md': '# b' }));
    expect(files.map((file) => file.path)).toEqual(['docs/a.txt', 'b.md']);
  });

  it('opens ZIP files in the browser and leaves out macOS metadata', async () => {
    const zip = new JSZip();
    zip.file('Q3/summary.txt', 'Revenue grew');
    zip.file('__MACOSX/Q3/._summary.txt', 'x');
    const blob = await zip.generateAsync({ type: 'blob' });
    const files = await expandArchive(new File([blob], 'reports.zip'));
    expect(files.map((file) => file.path)).toEqual(['Q3/summary.txt']);
    expect(await files[0]!.file.text()).toBe('Revenue grew');
  });

  it('sends 7z to the server and explains RAR', async () => {
    const zip = new JSZip();
    zip.file('a.txt', 'a');
    const remote = vi.fn(async () => zip.generateAsync({ type: 'blob' }));
    expect(
      (await expandArchive(new File(['7z'], 'pack.7z'), remote)).map((file) => file.path),
    ).toEqual(['a.txt']);
    expect(remote).toHaveBeenCalledOnce();
    await expect(expandArchive(new File(['r'], 'pack.rar'))).rejects.toThrow(/ZIP or 7z/);
  });
});

describe('batch rows', () => {
  it('lists each folder and file once and removes one at a time', () => {
    const pick = folderPick([
      { file: text('a.txt'), path: 'Specs/a.txt' },
      { file: text('b.txt'), path: 'Specs/2025/b.txt' },
      { file: text('c.txt'), path: 'c.txt' },
    ]);
    expect(batchEntries(pick).map((row) => [row.name, row.files])).toEqual([
      ['Specs', 2],
      ['c.txt', 1],
    ]);
    const left = withoutEntry(pick, 'folder:Specs');
    expect(left?.files.map((file) => file.path)).toEqual(['c.txt']);
    expect(withoutEntry(left!, 'file:c.txt')).toBeNull();
  });
});

describe('Add knowledge: files, folders and archives', () => {
  function withFolders() {
    const services = createUiServices('ADMIN');
    const folder = {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Reports',
      path: 'Reports',
      items: 0,
    };
    const ensurePath = vi.fn(async () => folder);
    services.folders = {
      list: async () => [],
      create: vi.fn(async () => folder),
      update: vi.fn(async () => folder),
      remove: vi.fn(async () => {}),
      ensurePath,
      move: vi.fn(async () => 1),
    };
    return { services, ensurePath };
  }

  it('shows every chosen file before adding, each removable', async () => {
    const { services } = withFolders();
    const upload = vi.spyOn(services.knowledge, 'upload');
    const { user } = renderWorkspace(services, '/knowledge/new');
    await user.upload(await screen.findByLabelText('Choose files to add'), [
      text('one.txt'),
      text('two.txt'),
    ]);
    const list = screen.getByRole('list', { name: 'Chosen to add' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    await user.click(within(list).getByRole('button', { name: 'Remove one.txt' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Add 1 file' }));
    await waitFor(() => expect(upload).toHaveBeenCalledOnce());
    expect(upload.mock.calls[0]?.[0].name).toBe('two.txt');
  });

  it('opens a chosen ZIP and adds its files inside a new folder the person names', async () => {
    const { services, ensurePath } = withFolders();
    const upload = vi.spyOn(services.knowledge, 'upload');
    const { user } = renderWorkspace(services, '/knowledge/new');
    const zip = new JSZip();
    zip.file('a.txt', 'alpha');
    zip.file('docs/b.txt', 'beta');
    await user.upload(
      await screen.findByLabelText('Choose files to add'),
      new File([await zip.generateAsync({ type: 'blob' })], 'Q3 pack.zip'),
    );
    expect(
      await within(screen.getByRole('list', { name: 'Chosen to add' })).findByText(/^2 files/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('radio', { name: /Folder named after the file: Q3 pack/ }),
    ).toBeChecked();
    await user.click(screen.getByRole('radio', { name: 'New folder' }));
    const name = screen.getByRole('textbox', { name: 'New folder name for Q3 pack.zip' });
    await user.clear(name);
    await user.type(name, 'Quarter three');
    await user.click(screen.getByRole('button', { name: 'Add 2 files' }));
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
    expect(ensurePath.mock.calls.map((call) => (call as unknown[])[0])).toEqual(
      expect.arrayContaining(['Quarter three', 'Quarter three/docs']),
    );
  });
});
