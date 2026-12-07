import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoServices } from '../src/mocks/services';
import { createTrashService } from '../src/services/trashService';
import { trashStateSchema } from '../src/domain/trash';

const admin = { email: 'admin@knowledgebridge.example', password: 'knowledgebridge' };
const day = 86_400_000;
afterEach(() => vi.restoreAllMocks());

describe('Trash lifecycle and permissions', () => {
  it('validates stored deadlines independently of the policy for new entries', () => {
    const entry = {
      id: 'stored',
      title: 'Stored',
      hidden: false,
      files: [],
      trashedAt: '2026-10-01T00:00:00.000Z',
      purgeAt: '2026-10-31T00:00:00.000Z',
    };
    expect(trashStateSchema.safeParse({ retentionDays: 7, entries: [entry] }).success).toBe(true);
    expect(
      trashStateSchema.safeParse({
        retentionDays: 7,
        entries: [{ ...entry, purgeAt: entry.trashedAt }],
      }).success,
    ).toBe(false);
    expect(trashStateSchema.safeParse({ retentionDays: 30, entries: [entry, entry] }).success).toBe(
      false,
    );
  });
  it('expires each item thirty days after its own Trash date', async () => {
    const services = createDemoServices();
    const trash = services.trash;
    if (!trash) throw new Error('Trash adapter required');
    await services.session.signIn(admin);
    const first = await services.knowledge.create(
      { title: 'First', content: 'quartzfact' },
      'first',
    );
    const second = await services.knowledge.create(
      { title: 'Second', content: 'laterfact' },
      'second',
    );
    const initial = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(initial);
    await trash.move(first.id);
    clock.mockReturnValue(initial + 5 * day);
    await trash.move(second.id);
    await expect(services.knowledge.get(first.id)).rejects.toMatchObject({ code: 'not-found' });
    expect(
      (await services.knowledge.list()).some(
        (value) => value.id === first.id || value.id === second.id,
      ),
    ).toBe(false);
    expect(
      (await services.knowledge.query({ question: 'quartzfact', mode: 'search' })).sources,
    ).toEqual([]);
    clock.mockReturnValue(initial + 30 * day);
    const state = await trash.list();
    expect(state.retentionDays).toBe(30);
    expect(state.entries.map((entry) => entry.id)).toEqual([second.id]);
    expect(Date.parse(state.entries[0]!.purgeAt) - (initial + 30 * day)).toBe(5 * day);
    await expect(trash.restore(first.id)).rejects.toMatchObject({ code: 'not-found' });
    await trash.restore(second.id);
    expect((await services.knowledge.get(second.id)).content).toBe('laterfact');
  }, 15_000);

  it('preserves PIN locks when restored and denies USER Trash access', async () => {
    const services = createDemoServices();
    const trash = services.trash;
    if (!trash) throw new Error('Trash adapter required');
    await services.session.signIn(admin);
    const source = await services.knowledge.create(
      { title: 'Locked', content: 'secret' },
      'locked',
    );
    await services.knowledge.softDelete(source.id, '123456');
    await trash.move(source.id);
    await trash.restore(source.id);
    await expect(services.knowledge.get(source.id)).rejects.toMatchObject({ code: 'not-found' });
    await expect(services.knowledge.restore(source.id, '654321')).rejects.toMatchObject({
      code: 'validation',
    });
    await services.knowledge.restore(source.id, '123456');
    await services.session.signOut();
    await services.session.signIn({
      email: 'user@knowledgebridge.example',
      password: 'knowledgebridge',
    });
    await expect(trash.list()).rejects.toMatchObject({ code: 'forbidden' });
    await expect(trash.move(source.id)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(trash.empty('DELETE')).rejects.toMatchObject({ code: 'forbidden' });
  }, 15_000);

  it('keeps existing deadlines when policy changes and uses the new policy for future entries', async () => {
    const services = createDemoServices();
    const trash = services.trash;
    if (!trash) throw new Error('Trash adapter required');
    await services.session.signIn(admin);
    const source = await services.knowledge.create({ title: 'Aging', content: 'content' }, 'aging');
    const newer = await services.knowledge.create({ title: 'Newer', content: 'later' }, 'newer');
    const initial = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(initial);
    await trash.move(source.id);
    clock.mockReturnValue(initial + 2 * day);
    const changed = await trash.setRetention(7);
    expect(changed.retentionDays).toBe(7);
    expect(Date.parse(changed.entries[0]!.purgeAt)).toBe(initial + 30 * day);
    await trash.move(newer.id);
    const mixed = await trash.list();
    expect(Date.parse(mixed.entries.find((entry) => entry.id === newer.id)!.purgeAt)).toBe(
      initial + 9 * day,
    );
    clock.mockReturnValue(initial + 9 * day);
    expect((await trash.list()).entries.map((entry) => entry.id)).toEqual([source.id]);
    await expect(trash.restore(newer.id)).rejects.toMatchObject({ code: 'not-found' });
    clock.mockReturnValue(initial + 30 * day);
    expect((await trash.list()).entries).toEqual([]);
    await expect(trash.restore(source.id)).rejects.toMatchObject({ code: 'not-found' });
  }, 10_000);

  it('validates confirmation, days and live responses before accepting success', async () => {
    const transport = {
      list: vi.fn(async () => ({ retentionDays: 7, entries: [] })),
      move: vi.fn(async () => {}),
      restore: vi.fn(async () => {}),
      delete: vi.fn(async () => {}),
      deleteFile: vi.fn(async () => {}),
      empty: vi.fn(async () => {}),
      setRetention: vi.fn(async () => ({ retentionDays: 7, entries: [] })),
    };
    const trash = createTrashService(transport);
    await expect(trash.empty('delete' as 'DELETE')).rejects.toMatchObject({ code: 'validation' });
    await expect(trash.setRetention(0)).rejects.toMatchObject({ code: 'validation' });
    expect(transport.empty).not.toHaveBeenCalled();
    expect(transport.setRetention).not.toHaveBeenCalled();
    await trash.empty('DELETE');
    expect(transport.empty).toHaveBeenCalledWith('DELETE');
    transport.list.mockResolvedValueOnce({ retentionDays: 0, entries: [] });
    await expect(trash.list()).rejects.toMatchObject({ code: 'invalid-response' });
  });
});
