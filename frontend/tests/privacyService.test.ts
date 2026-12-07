import { describe, expect, it, vi } from 'vitest';
import { eraseSummary } from '../src/domain/privacy';
import { createPrivacyService } from '../src/services/privacyService';
import type { PrivacyTransport } from '../src/services/privacyService';
import { ServiceError } from '../src/services/errors';

const id = '3f2b8a9e-1c4d-4e6f-8a7b-9c0d1e2f3a4b';

function transport(overrides: Partial<PrivacyTransport> = {}): PrivacyTransport {
  return {
    documents: vi
      .fn()
      .mockResolvedValue([{ id, title: 'Policy', groupId: 'kb-all', classification: 'internal' }]),
    setDocument: vi.fn().mockResolvedValue({}),
    setFolder: vi.fn().mockResolvedValue({ id, classification: 'restricted', updated: 3 }),
    models: vi
      .fn()
      .mockResolvedValue([{ id, name: 'Gemini', hosting: 'api', zeroRetention: false }]),
    setModel: vi.fn().mockResolvedValue({}),
    people: vi.fn().mockResolvedValue([{ id: 7, email: 'a@b.co', name: 'Ann' }]),
    exportPerson: vi.fn().mockResolvedValue({ person: { id: 7 } }),
    erasePerson: vi.fn().mockResolvedValue({ deleted: { reminders: 2, library_items: 0 } }),
    ...overrides,
  };
}

describe('privacy service', () => {
  it('reads documents, models and people through their schemas', async () => {
    const service = createPrivacyService(transport());
    expect((await service.documents())[0]?.classification).toBe('internal');
    expect((await service.models())[0]?.hosting).toBe('api');
    expect((await service.people())[0]?.email).toBe('a@b.co');
  });

  it('refuses an answer from the server that does not fit', async () => {
    const service = createPrivacyService(
      transport({
        documents: vi
          .fn()
          .mockResolvedValue([{ id, title: 'x', groupId: 'g', classification: 'secret' }]),
      }),
    );
    await expect(service.documents()).rejects.toMatchObject({ code: 'invalid-response' });
  });

  it('checks what it sends before it sends it', async () => {
    const sent = transport();
    const service = createPrivacyService(sent);
    await expect(service.setDocument('not-a-uuid', 'public')).rejects.toBeInstanceOf(ServiceError);
    await expect(service.setDocument(id, 'top-secret' as never)).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(service.erasePerson(0, 'a@b.co')).rejects.toMatchObject({ code: 'validation' });
    await expect(service.erasePerson(7, 'x')).rejects.toMatchObject({ code: 'validation' });
    expect(sent.setDocument).not.toHaveBeenCalled();
    expect(sent.erasePerson).not.toHaveBeenCalled();
    await service.setDocument(id, 'restricted');
    expect(sent.setDocument).toHaveBeenCalledWith(id, 'restricted');
  });

  it('sets a whole folder and returns how many items changed', async () => {
    const sent = transport();
    const service = createPrivacyService(sent);
    await expect(service.setFolder('not-a-uuid', 'public')).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(service.setFolder(id, 'secret' as never)).rejects.toMatchObject({
      code: 'validation',
    });
    expect(sent.setFolder).not.toHaveBeenCalled();
    expect(await service.setFolder(id, 'restricted')).toBe(3);
    expect(sent.setFolder).toHaveBeenCalledWith(id, 'restricted');
  });

  it('keeps the folder of each item, and reads items from servers that do not send one', async () => {
    const folderId = '9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d';
    const service = createPrivacyService(
      transport({
        documents: vi.fn().mockResolvedValue([
          { id, title: 'In a folder', groupId: 'g', classification: 'public', folderId },
          { id, title: 'Top level', groupId: 'g', classification: 'public', folderId: null },
          { id, title: 'Older server', groupId: 'g', classification: 'public' },
        ]),
      }),
    );
    expect((await service.documents()).map((item) => item.folderId ?? null)).toEqual([
      folderId,
      null,
      null,
    ]);
  });

  it('returns the export as text and the erase as counts', async () => {
    const service = createPrivacyService(transport());
    expect(JSON.parse(await service.exportPerson(7))).toEqual({ person: { id: 7 } });
    expect(await service.erasePerson(7, 'a@b.co')).toEqual({ reminders: 2, library_items: 0 });
  });
});

describe('eraseSummary', () => {
  it('names what was removed and leaves out zero counts', () => {
    expect(eraseSummary({ reminders: 2, library_items: 0, usage_events_detached: 5 })).toBe(
      '2 reminders, 5 usage records made anonymous',
    );
  });
  it('says so when nothing was stored', () => {
    expect(eraseSummary({ reminders: 0 })).toBe('nothing was stored for this person');
  });
});
