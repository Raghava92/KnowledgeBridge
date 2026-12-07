import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createKnowledgeService } from '../src/services/knowledgeService';
import { createSessionService } from '../src/services/sessionService';
import { createHttpClient } from '../src/services/httpClient';
import { normalizeServiceError } from '../src/services/errors';
import { createDemoServices } from '../src/mocks/services';
import { validateKnowledgeFile } from '../src/domain/knowledge';
import { createUiServices } from './workspace-fixtures';

describe('input and transport safety', () => {
  it.each([
    { name: 'notes.exe', content: 'unsupported' },
    { name: 'empty.txt', content: '' },
  ])('rejects $name before calling upload transport', async ({ name, content }) => {
    const transport = createUiServices('ADMIN').knowledge;
    const upload = vi.spyOn(transport, 'upload');
    const service = createKnowledgeService(transport);
    await expect(service.upload(new File([content], name), 'retry-key')).rejects.toMatchObject({
      code: 'validation',
    });
    expect(upload).not.toHaveBeenCalled();
  });

  it.each(['txt', 'pdf', 'docx', 'md', 'csv'])(
    'accepts a nonempty %s file without the old size cap',
    (extension) => {
      expect(
        validateKnowledgeFile(new File(['x'.repeat(100_001)], 'knowledge.' + extension)),
      ).toBeNull();
    },
  );

  it('rejects invalid manual content before mutation transport', async () => {
    const transport = createUiServices('ADMIN').knowledge;
    const create = vi.spyOn(transport, 'create');
    await expect(
      createKnowledgeService(transport).create({ title: ' ', content: ' ' }, 'retry-key'),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(create).not.toHaveBeenCalled();
  });

  it('does not insert duplicate notes when an unchanged request is retried', async () => {
    const services = createDemoServices();
    await services.session.signIn({
      email: 'admin@knowledgebridge.example',
      password: 'knowledgebridge',
    });
    const note = { title: 'Retry example', content: 'A single document.' };
    const first = await services.knowledge.create(note, 'same-request');
    const second = await services.knowledge.create(note, 'same-request');
    expect(second.id).toBe(first.id);
    expect(
      (await services.knowledge.list()).filter((item) => !item.hidden && item.title === note.title),
    ).toHaveLength(1);
  });

  it('rejects unknown session roles at the response boundary', async () => {
    const service = createSessionService({
      getSession: async () => ({ id: 'unknown', name: 'Unknown', role: 'SUPERADMIN' }),
      signIn: async () => null,
      signOut: async () => {},
    });
    await expect(service.getSession()).rejects.toMatchObject({ code: 'invalid-response' });
  });

  it.each([
    [401, 'unauthenticated'],
    [403, 'forbidden'],
    [404, 'not-found'],
    [422, 'validation'],
    [429, 'unavailable'],
    [500, 'server'],
    [503, 'unavailable'],
  ])('maps HTTP %s without exposing raw error content', (status, code) => {
    const error = normalizeServiceError({
      isAxiosError: true,
      response: { status, data: 'private payload' },
      message: 'private credentials',
    });
    expect(error.code).toBe(code);
    expect(error.message).not.toMatch(/private/);
  });

  it('does not expose unknown exception text', () => {
    const error = normalizeServiceError(new Error('private credentials'));
    expect(error.code).toBe('unexpected');
    expect(error.message).not.toContain('private credentials');
  });

  it('blocks cross-origin requests before sending them', async () => {
    const client = createHttpClient({
      springBootBaseUrl: 'https://spring.example/',
      timeoutMs: 1000,
      withCredentials: false,
    });
    await expect(
      client.request({ url: 'https://other.example/private' }, z.string()),
    ).rejects.toMatchObject({ code: 'validation' });
  });
});
