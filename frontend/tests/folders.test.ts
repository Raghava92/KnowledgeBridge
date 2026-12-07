import { afterEach, describe, expect, it, vi } from 'vitest';
import { activityTasks, endActivity, putActivity, trackUpload } from '../src/services/activity';
import { folderInputSchema, foldersByParent, folderTrail } from '../src/services/folderService';
import type { Folder } from '../src/services/folderService';
import { flattenFolders } from '../src/features/knowledge/folders';
import { folderPick, uploadFolder } from '../src/features/knowledge/uploadFolder';

const folder = (id: string, name: string, parentId: string | null = null, items = 0): Folder => ({
  id,
  name,
  parentId,
  path: name,
  items,
});
const hr = folder('00000000-0000-4000-8000-000000000001', 'HR');
const policies = folder('00000000-0000-4000-8000-000000000002', 'Policies', hr.id);
const finance = folder('00000000-0000-4000-8000-000000000003', 'Finance');

describe('knowledge folders', () => {
  it('builds the tree, the trail and the picker order', () => {
    const all = [policies, finance, hr];
    expect(
      foldersByParent(all)
        .get('')
        ?.map((item) => item.name),
    ).toEqual(['Finance', 'HR']);
    expect(folderTrail(all, policies.id).map((item) => item.name)).toEqual(['HR', 'Policies']);
    expect(flattenFolders(all).map((entry) => [entry.folder.name, entry.depth])).toEqual([
      ['Finance', 0],
      ['HR', 0],
      ['Policies', 1],
    ]);
    // A folder cannot be moved into itself or below itself, so the picker leaves its branch out.
    expect(flattenFolders(all, hr.id).map((entry) => entry.folder.name)).toEqual(['Finance']);
  });

  it('rejects blank names and slashes', () => {
    expect(folderInputSchema.safeParse({ name: '  ' }).success).toBe(false);
    expect(folderInputSchema.safeParse({ name: 'a/b' }).success).toBe(false);
    expect(folderInputSchema.safeParse({ name: 'Runbooks' }).success).toBe(true);
  });

  it('splits a picked folder into files to add and files to skip', () => {
    const file = (name: string, size = 10) => new File([new Uint8Array(size)], name);
    const pick = folderPick([
      { file: file('plan.md'), path: 'Specs/plan.md' },
      { file: file('notes.txt'), path: 'Specs/2025/notes.txt' },
      { file: file('tool.exe'), path: 'Specs/tool.exe' },
      { file: file('.DS_Store'), path: 'Specs/.DS_Store' },
    ]);
    expect(pick.name).toBe('Specs');
    expect(pick.files.map((item) => item.path)).toEqual(['Specs/plan.md', 'Specs/2025/notes.txt']);
    expect(pick.skipped.map((item) => item.path)).toEqual(['Specs/tool.exe']);
  });

  it('recreates the folder tree, uploads each file into its folder and reports failures', async () => {
    const made = new Map<string, string>();
    const folders = {
      ensurePath: vi.fn(async (path: string) => {
        if (!made.has(path)) made.set(path, crypto.randomUUID());
        return { ...folder(made.get(path)!, path) };
      }),
    };
    const uploads: Array<{ name: string; folderId?: string | undefined }> = [];
    const knowledge = {
      upload: vi.fn(async (file: File, _key: string, meta?: { folderId?: string }) => {
        if (file.name === 'broken.txt') throw new Error('Unsupported content');
        uploads.push({ name: file.name, folderId: meta?.folderId });
        return {};
      }),
    };
    const pick = folderPick([
      { file: new File(['a'], 'a.md'), path: 'Specs/a.md' },
      { file: new File(['b'], 'b.md'), path: 'Specs/2025/b.md' },
      { file: new File(['c'], 'broken.txt'), path: 'Specs/2025/broken.txt' },
    ]);
    const result = await uploadFolder(pick, {
      knowledge: knowledge as never,
      folders: folders as never,
      parentId: null,
      metadata: {},
      stopped: () => false,
    });
    expect(result.added).toBe(2);
    expect(result.failed.map((item) => item.path)).toEqual(['Specs/2025/broken.txt']);
    expect(result.folderId).toBe(made.get('Specs'));
    expect(uploads).toEqual([
      { name: 'a.md', folderId: made.get('Specs') },
      { name: 'b.md', folderId: made.get('Specs/2025') },
    ]);
    expect(activityTasks()).toEqual([]);
  });
});

describe('activity panel store', () => {
  afterEach(() => {
    for (const task of activityTasks()) endActivity(task.id);
  });

  it('keeps the newest task first and removes finished uploads', () => {
    putActivity({ id: 'one', kind: 'folder', label: 'A', done: 0, total: 2, unit: 'items' });
    const progress = trackUpload(new File([new Uint8Array(100)], 'big.mp4')).onUploadProgress;
    progress({ loaded: 40, total: 100 });
    expect(activityTasks().map((task) => task.label)).toEqual(['big.mp4', 'A']);
    progress({ loaded: 100, total: 100 });
    expect(activityTasks().map((task) => task.label)).toEqual(['A']);
  });
});
