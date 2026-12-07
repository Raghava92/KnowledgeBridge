import { describe, expect, it, vi } from 'vitest';
import { createDemoServices } from '../src/mocks/services';
import { associatedEntities } from '../src/domain/associatedEntities';
function textFile(name: string, content: string) {
  const file = new File([content], name, { type: 'text/plain' });
  Object.defineProperty(file, 'text', { value: async () => content });
  return file;
}
describe('Multi-file knowledge workspaces', () => {
  it('groups person associations without duplicate teams or projects', () => {
    const entities = associatedEntities([
      { kind: 'person', name: 'Avery', teams: ['Astra', 'Sol'], projects: ['Model X'] },
      { kind: 'team', name: 'astra' },
    ]);
    expect(entities.map((entity) => [entity.kind, entity.name])).toEqual([
      ['person', 'Avery'],
      ['team', 'Astra'],
      ['team', 'Sol'],
      ['project', 'Model X'],
    ]);
  });
  it('keeps 100 files under one source, appends files and enforces original download policy', async () => {
    const services = createDemoServices();
    const files = services.files;
    if (!files?.uploadMany || !files.updateMetadata) throw new Error('Workspace adapter required');
    await services.session.signIn({
      email: 'admin@knowledgebridge.example',
      password: 'knowledgebridge',
    });
    const selected = Array.from({ length: 100 }, (_, index) =>
      textFile('meeting-' + index + '.vtt', 'Meeting context ' + index),
    );
    const workspace = await files.uploadMany(selected, 'workspace-batch', {
      title: 'Model research',
      downloadAllowed: false,
    });
    expect(workspace.attachments).toHaveLength(100);
    expect(
      (await services.knowledge.list()).filter((item) => item.id === workspace.id),
    ).toHaveLength(1);
    const retry = await files.uploadMany(selected, 'workspace-batch', {
      title: 'Model research',
      downloadAllowed: false,
    });
    expect(retry.attachments).toHaveLength(100);
    const binary = new File([new Uint8Array([1, 2, 3])], 'meeting-recording.bin');
    const appended = await files.uploadMany(
      [binary],
      'append-batch',
      { title: 'Model research', downloadAllowed: false },
      workspace.id,
    );
    expect(appended.id).toBe(workspace.id);
    expect(appended.attachments).toHaveLength(101);
    expect(appended.attachments?.at(-1)?.status).toBe('stored');
    const attachment = appended.attachments?.at(-1);
    if (!attachment) throw new Error('Attachment required');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000);
    try {
      await services.session.signOut();
      await services.session.signIn({
        email: 'user@knowledgebridge.example',
        password: 'knowledgebridge',
      });
      expect(await files.read(workspace.id, 'open', undefined, attachment.id)).toBe(binary);
      await expect(
        files.read(workspace.id, 'download', undefined, attachment.id),
      ).rejects.toMatchObject({ code: 'forbidden' });
      await expect(
        files.read(workspace.id, 'open', undefined, 'unknown-file'),
      ).rejects.toMatchObject({ code: 'not-found' });
    } finally {
      clock.mockRestore();
    }
  }, 15000);
  it('stores unsupported content but returns a knowledge gap instead of an empty AI answer', async () => {
    const services = createDemoServices();
    if (!services.files?.uploadMany) throw new Error('Workspace adapter required');
    await services.session.signIn({
      email: 'admin@knowledgebridge.example',
      password: 'knowledgebridge',
    });
    await services.files.uploadMany([new File(['binary'], 'opaque.asset')], 'opaque-batch', {
      title: 'OpaqueAsset',
    });
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5000);
    try {
      expect(
        (
          await services.knowledge.query({
            question: 'OpaqueAsset',
            mode: 'synthesis',
            entitySearch: false,
          })
        ).kind,
      ).toBe('gap');
    } finally {
      clock.mockRestore();
    }
  });
});
