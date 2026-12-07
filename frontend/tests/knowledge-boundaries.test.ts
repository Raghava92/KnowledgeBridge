import { describe, expect, it, vi } from 'vitest';
import { createDemoServices } from '../src/mocks/services';
import { entityName, entitySchema } from '../src/domain/entities';
import { knowledgeListItemSchema, queryResultSchema } from '../src/domain/knowledge';
import { createUsageService } from '../src/services/usageService';

const admin = { email: 'admin@knowledgebridge.example', password: 'knowledgebridge' };
const user = { email: 'user@knowledgebridge.example', password: 'knowledgebridge' };
const question = 'Who coordinates onboarding?';

describe('cross-feature knowledge boundaries', () => {
  it('hides and restores a source in both retrieval modes and entity relationships', async () => {
    const services = createDemoServices();
    await services.session.signIn(admin);
    const original = await services.knowledge.get('onboarding');
    await services.knowledge.softDelete('onboarding', '135790');
    const locked = (await services.knowledge.list()).find((item) => item.id === 'onboarding');
    expect(locked).toMatchObject({
      id: 'onboarding',
      title: original.title,
      owner: original.owner,
      createdAt: original.createdAt,
      type: original.type,
      status: 'completed',
      hidden: true,
    });
    expect(locked).not.toHaveProperty('content');
    await expect(services.knowledge.get('onboarding')).rejects.toMatchObject({ code: 'not-found' });
    await expect(services.knowledge.restore('onboarding', '000000')).rejects.toMatchObject({
      code: 'validation',
    });
    for (const mode of ['search', 'synthesis'] as const) {
      const result = await services.knowledge.query({ question, mode });
      expect(result.sources.map((source) => source.id)).not.toContain('onboarding');
      if (mode === 'synthesis') expect(result.kind).toBe('gap');
    }
    expect(await services.entities.forSource('onboarding')).toEqual([]);
    await services.knowledge.restore('onboarding', '135790');
    for (const mode of ['search', 'synthesis'] as const) {
      const result = await services.knowledge.query({ question, mode });
      expect(result.sources.map((source) => source.id)).toContain('onboarding');
      if (mode === 'synthesis') expect(result.kind).toBe('answer');
    }
    expect((await services.entities.forSource('onboarding')).map((entity) => entity.id)).toContain(
      'morgan-lee',
    );
  }, 10_000);

  it('stores integration drafts without claiming a connection and restricts them to ADMIN', async () => {
    const services = createDemoServices();
    await services.session.signIn(admin);
    if (!services.integrations) throw new Error('Demo integration service is required.');
    const saved = await services.integrations.saveDraft({
      provider: 'github',
      scopes: ['acme/platform'],
      syncPolicy: 'hourly',
    });
    expect(saved).toMatchObject({
      status: 'not-connected',
      lastSyncedAt: null,
      scopes: ['acme/platform'],
    });
    expect(
      (await services.integrations.list()).find((item) => item.provider === 'github')?.scopes,
    ).toEqual(['acme/platform']);
    await services.session.signOut();
    await services.session.signIn(user);
    const visible = await services.integrations.list();
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.every((item) => item.enabled && item.scopes.length === 0)).toBe(true);
    await expect(
      services.integrations.saveDraft({ provider: 'github', scopes: [], syncPolicy: 'manual' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  }, 10_000);

  it('round-trips optional description and connects explicit tags after ingestion', async () => {
    const services = createDemoServices();
    await services.session.signIn(admin);
    const created = await services.knowledge.create(
      {
        title: 'Delivery note',
        content: 'A decision about delivery.',
        description: 'Release context',
        entities: [
          { name: 'Priya Rao', kind: 'person' },
          { name: 'Atlas', kind: 'project' },
          { name: 'Delivery', kind: 'team' },
        ],
      },
      'tagged-source',
    );
    expect(created.description).toBe('Release context');
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 4000);
    try {
      const entities = await services.entities.forSource(created.id);
      expect(entities.map((entity) => entity.name)).toEqual(
        expect.arrayContaining(['Priya Rao', 'Atlas', 'Delivery']),
      );
      const person = entities.find((entity) => entity.name === 'Priya Rao');
      expect(person).toBeDefined();
      if (!person) throw new Error('Tagged person is required.');
      await services.knowledge.softDelete(created.id, '135790');
      expect(await services.entities.forSource(created.id)).toEqual([]);
    } finally {
      clock.mockRestore();
    }
  }, 10_000);

  it('retains identifying metadata but strips locked content at the boundary', () => {
    expect(
      knowledgeListItemSchema.parse({
        id: 'private',
        status: 'completed',
        hidden: true,
        title: 'Private name',
        owner: 'Private owner',
        createdAt: '2026-01-01T00:00:00.000Z',
        content: 'Private content',
        type: 'note',
      }),
    ).toEqual({
      id: 'private',
      status: 'completed',
      hidden: true,
      title: 'Private name',
      owner: 'Private owner',
      createdAt: '2026-01-01T00:00:00.000Z',
      type: 'note',
    });
  });

  it('keeps locked items identifiable and applies each PIN only to its source', async () => {
    const services = createDemoServices();
    await services.session.signIn(admin);
    await services.knowledge.softDelete('onboarding', '135790');
    await services.knowledge.softDelete('adr-017', '246802');
    const locked = (await services.knowledge.list()).filter((item) => item.hidden);
    expect(locked.map((item) => item.title)).toEqual(
      expect.arrayContaining([
        'New hire · First-week checklist',
        'Project Phoenix · Architecture Decision #17',
      ]),
    );
    await expect(services.knowledge.restore('adr-017', '135790')).rejects.toMatchObject({
      code: 'validation',
    });
    await services.knowledge.restore('onboarding', '135790');
    await expect(services.knowledge.get('adr-017')).rejects.toMatchObject({ code: 'not-found' });
    await services.knowledge.restore('adr-017', '246802');
    expect((await services.knowledge.get('adr-017')).hidden).toBe(false);
  }, 10_000);

  it('rejects malformed PINs and pauses restoration after five wrong attempts', async () => {
    const services = createDemoServices();
    await services.session.signIn(admin);
    await expect(services.knowledge.softDelete('onboarding', '123')).rejects.toMatchObject({
      code: 'validation',
    });
    expect((await services.knowledge.get('onboarding')).hidden).toBe(false);
    await services.knowledge.softDelete('onboarding', '135790');
    for (let attempt = 0; attempt < 5; attempt += 1)
      await expect(services.knowledge.restore('onboarding', '000000')).rejects.toMatchObject({
        code: 'validation',
        message: 'Incorrect PIN.',
      });
    await expect(services.knowledge.restore('onboarding', '135790')).rejects.toMatchObject({
      code: 'validation',
      message: 'Too many attempts. Wait one minute.',
    });
    await expect(services.knowledge.get('onboarding')).rejects.toMatchObject({ code: 'not-found' });
  }, 10_000);

  it('protects hidden sources, restoration, and usage from the USER role', async () => {
    const services = createDemoServices();
    await services.session.signIn(admin);
    await services.knowledge.softDelete('onboarding', '135790');
    await services.session.signOut();
    await services.session.signIn(user);
    await expect(services.knowledge.get('onboarding')).rejects.toMatchObject({ code: 'not-found' });
    await expect(services.knowledge.restore('onboarding', '135790')).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(services.usage.get()).rejects.toMatchObject({ code: 'forbidden' });
  }, 10_000);

  it('reports operation counts without making up tokens or prices', async () => {
    const services = createDemoServices();
    await services.session.signIn(admin);
    await services.knowledge.query({ question, mode: 'search' });
    const report = await services.usage.get();
    expect(report.rows.find((row) => row.operation === 'Search')?.count).toBe(1);
    expect(
      report.rows.every((row) => row.estimatedTokens === null && row.estimatedCost === null),
    ).toBe(true);
  });

  it('handles missing names and unrecognized entity kinds explicitly', () => {
    const entity = entitySchema.parse({ id: 'incomplete', name: null, kind: 'unexpected' });
    expect(entityName(entity)).toBe('Unnamed entity');
    expect(entity.kind).toBe('unknown');
  });

  it('rejects answers with citations outside supplied evidence', () => {
    expect(
      queryResultSchema.safeParse({
        kind: 'answer',
        answer: 'Unsubstantiated',
        sources: [],
        citations: [{ sourceId: 'missing', snippet: 'Evidence' }],
      }).success,
    ).toBe(false);
  });

  it('rejects invalid usage values at the service boundary', async () => {
    const usage = createUsageService(async () => ({
      description: 'Malformed',
      rows: [{ operation: 'Search', count: -1, estimatedTokens: null, estimatedCost: null }],
    }));
    await expect(usage.get()).rejects.toMatchObject({ code: 'invalid-response' });
  });
});
