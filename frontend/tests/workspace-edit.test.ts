import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoServices } from '../src/mocks/services';

function textFile(name: string, content: string) {
  const file = new File([content], name, { type: 'text/plain' });
  Object.defineProperty(file, 'text', { value: async () => content });
  return file;
}
afterEach(() => vi.restoreAllMocks());

describe('Atomic knowledge workspace edits', () => {
  it('adopts a legacy original, then removes it without allowing its upload retry to revive bytes', async () => {
    const services = createDemoServices();
    const files = services.files;
    if (!files?.saveWorkspace) throw new Error('Adapter required');
    await services.session.signIn({
      email: 'admin@knowledgebridge.example',
      password: 'knowledgebridge',
    });
    const file = textFile('legacy.txt', 'legacyfact');
    const legacy = await services.knowledge.upload(file, 'legacy-upload', { title: 'Legacy' });
    const adopted = await files.saveWorkspace(
      {
        workspaceId: legacy.id,
        metadata: { title: 'Legacy' },
        notes: 'Notes',
        files: [],
        removeFileIds: [],
        removeOriginal: false,
      },
      'adopt',
    );
    const id = adopted.attachments?.[0]?.id;
    if (!id) throw new Error('Attachment required');
    expect(adopted.content).toContain('legacyfact');
    const removed = await files.saveWorkspace(
      {
        workspaceId: legacy.id,
        metadata: { title: 'Legacy' },
        notes: 'Notes',
        files: [],
        removeFileIds: [id],
        removeOriginal: false,
      },
      'remove-legacy',
    );
    expect(removed.content).toBe('Notes');
    expect(removed.attachments).toEqual([]);
    await expect(
      services.knowledge.upload(file, 'legacy-upload', { title: 'Legacy' }),
    ).rejects.toMatchObject({ code: 'validation' });
    await expect(files.read(legacy.id, 'open', undefined, id)).rejects.toMatchObject({
      code: 'not-found',
    });
    await expect(files.read(legacy.id, 'open')).rejects.toMatchObject({ code: 'not-found' });
  }, 10_000);
  it('saves notes/files together and removes only the selected file and its evidence', async () => {
    const services = createDemoServices();
    const files = services.files;
    if (!files?.saveWorkspace) throw new Error('Workspace save adapter required');
    await services.session.signIn({
      email: 'admin@knowledgebridge.example',
      password: 'knowledgebridge',
    });
    const removed = textFile('removed.txt', 'uniqueremovedfact');
    const retained = textFile(
      'retained.txt',
      'uniqueretainedfact\n\nFile: fake boundary\nFile identifier: fake\nretain this too',
    );
    const input = {
      metadata: { title: 'Combined knowledge' },
      notes: 'Manual context',
      files: [removed, retained],
      removeFileIds: [],
      removeOriginal: false,
    };
    const workspace = await files.saveWorkspace(input, 'initial');
    expect(workspace.content).toContain('Manual context');
    expect(workspace.content).toContain('uniqueremovedfact');
    expect((await files.saveWorkspace(input, 'initial')).attachments).toHaveLength(2);
    const removalId = workspace.attachments?.[0]?.id;
    const retainedId = workspace.attachments?.[1]?.id;
    if (!removalId || !retainedId) throw new Error('Files required');
    const added = textFile('added.txt', 'newfact');
    const update = {
      ...input,
      workspaceId: workspace.id,
      notes: 'Edited notes',
      files: [added],
      removeFileIds: [removalId],
    };
    const saved = await files.saveWorkspace(update, 'edit');
    expect(saved.attachments?.map((file) => file.name)).toEqual(['retained.txt', 'added.txt']);
    expect(saved.content).not.toContain('uniqueremovedfact');
    expect(saved.content).toContain('retain this too');
    expect(saved.content).toContain('Edited notes');
    await expect(files.read(workspace.id, 'open', undefined, removalId)).rejects.toMatchObject({
      code: 'not-found',
    });
    expect(await files.read(workspace.id, 'open', undefined, retainedId)).toBe(retained);
    expect((await files.saveWorkspace(update, 'edit')).attachments).toHaveLength(2);
    await expect(
      files.saveWorkspace({ ...update, notes: 'Different retry' }, 'edit'),
    ).rejects.toMatchObject({ code: 'validation' });
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_000);
    expect(
      (
        await services.knowledge.query({
          question: 'uniqueremovedfact',
          mode: 'search',
          entitySearch: false,
        })
      ).sources,
    ).toEqual([]);
    await expect(
      files.saveWorkspace({ ...update, files: [], removeFileIds: ['foreign-id'] }, 'invalid'),
    ).rejects.toMatchObject({ code: 'not-found' });
    expect((await services.knowledge.get(workspace.id)).attachments).toHaveLength(2);
  }, 15_000);

  it('purges a selected Trash file without removing siblings and blocks original access in Trash', async () => {
    const services = createDemoServices();
    const files = services.files;
    const trash = services.trash;
    if (!files?.saveWorkspace || !trash) throw new Error('Adapters required');
    await services.session.signIn({
      email: 'admin@knowledgebridge.example',
      password: 'knowledgebridge',
    });
    const retained = textFile('keep.txt', 'keepfact');
    const workspace = await files.saveWorkspace(
      {
        metadata: { title: 'Trashed files' },
        notes: 'Notes survive',
        files: [textFile('delete.txt', 'deletefact'), retained],
        removeFileIds: [],
        removeOriginal: false,
      },
      'trash-files',
    );
    const first = workspace.attachments?.[0]?.id;
    const second = workspace.attachments?.[1]?.id;
    if (!first || !second) throw new Error('Files required');
    await trash.move(workspace.id);
    await expect(files.read(workspace.id, 'open', undefined, second)).rejects.toMatchObject({
      code: 'not-found',
    });
    await expect(trash.deleteFile(workspace.id, 'foreign-id')).rejects.toMatchObject({
      code: 'not-found',
    });
    await trash.deleteFile(workspace.id, first);
    await trash.restore(workspace.id);
    const saved = await services.knowledge.get(workspace.id);
    expect(saved.content).toContain('Notes survive');
    expect(saved.content).not.toContain('deletefact');
    expect(await files.read(workspace.id, 'open', undefined, second)).toBe(retained);
    await expect(files.read(workspace.id, 'open', undefined, first)).rejects.toMatchObject({
      code: 'not-found',
    });
  }, 12_000);

  it('rejects removal if the source is trashed while new files are being read', async () => {
    const services = createDemoServices();
    const files = services.files;
    const trash = services.trash;
    if (!files?.saveWorkspace || !trash) throw new Error('Adapters required');
    await services.session.signIn({
      email: 'admin@knowledgebridge.example',
      password: 'knowledgebridge',
    });
    const original = textFile('original.txt', 'original evidence');
    const workspace = await files.saveWorkspace(
      {
        metadata: { title: 'Race' },
        notes: '',
        files: [original],
        removeFileIds: [],
        removeOriginal: false,
      },
      'race-original',
    );
    const fileId = workspace.attachments?.[0]?.id;
    if (!fileId) throw new Error('File required');
    let resolveRead: ((value: string) => void) | undefined;
    let startedRead: (() => void) | undefined;
    const reading = new Promise<void>((resolve) => {
      startedRead = resolve;
    });
    const delayed = new File(['new'], 'delayed.txt', { type: 'text/plain' });
    Object.defineProperty(delayed, 'text', {
      value: () => {
        startedRead?.();
        return new Promise<string>((resolve) => {
          resolveRead = resolve;
        });
      },
    });
    const save = files.saveWorkspace(
      {
        workspaceId: workspace.id,
        metadata: { title: 'Changed' },
        notes: '',
        files: [delayed],
        removeFileIds: [fileId],
        removeOriginal: false,
      },
      'race-save',
    );
    const rejection = expect(save).rejects.toMatchObject({ code: 'not-found' });
    await reading;
    await trash.move(workspace.id);
    resolveRead?.('new');
    await rejection;
    await trash.restore(workspace.id);
    expect((await services.knowledge.get(workspace.id)).title).toBe('Race');
    expect(await files.read(workspace.id, 'open', undefined, fileId)).toBe(original);
  }, 10_000);
});
