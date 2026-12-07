import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createDemoModels, demoModelStorageKey } from '../src/mocks/models';
import { createDemoKnowledgeService } from '../src/mocks/knowledge';
import { createModelAdminService, modelWriteSchema } from '../src/services/modelAdminService';
import type { ModelWrite } from '../src/services/modelAdminService';
import type { SessionUser } from '../src/domain/session';
import { ServiceError } from '../src/services/errors';

beforeEach(() => localStorage.removeItem(demoModelStorageKey));
afterEach(() => vi.restoreAllMocks());
const configuration: ModelWrite = {
  name: 'Workspace API',
  providerModel: 'provider-model',
  hosting: 'api',
  protocol: 'openai-compatible',
  endpoint: 'https://provider.example/v1',
  apiKey: 'synthetic-secret-only',
  enabled: true,
  availableToUsers: true,
  temperature: 0.3,
  maxOutputTokens: 4096,
};

describe('model administration boundary', () => {
  it('never offers an embedding profile for generation or as the default', async () => {
    const services = createDemoModels(() => ({ id: 'admin', name: 'Admin', role: 'ADMIN' }));
    const saved = await services.modelAdmin.save({
      name: 'Embedding model',
      providerModel: 'embeddinggemma-2:270m',
      purpose: 'embedding',
      hosting: 'local',
      protocol: 'ollama',
      endpoint: 'http://127.0.0.1:11434',
      authentication: 'none',
      enabled: true,
      availableToUsers: true,
      temperature: 0,
      maxOutputTokens: 512,
    });
    expect((await services.models.list()).map((model) => model.id)).not.toContain(saved.id);
    await expect(
      services.modelAdmin.setDefaultPolicy!({
        strategy: 'manual',
        modelId: saved.id,
        lookbackDays: 30,
        minimumSamples: 5,
        currency: 'USD',
      }),
    ).rejects.toMatchObject({ code: 'validation' });
  });
  it('cleans legacy seeded metadata without changing identities, availability or custom names', async () => {
    const identity: SessionUser = { id: 'admin', name: 'Admin', role: 'ADMIN' };
    const seeds = await createDemoModels(() => identity).modelAdmin.list();
    localStorage.setItem(
      demoModelStorageKey,
      JSON.stringify(
        seeds.map((record) => ({
          ...record,
          name: record.id === 'demo-local' ? 'Local model · demo slot' : 'My custom model',
          providerModel: record.id,
          deploymentRef: record.id === 'demo-local' ? record.id : undefined,
          enabled: false,
          availableToUsers: false,
        })),
      ),
    );
    const restored = await createDemoModels(() => identity).modelAdmin.list();
    expect(restored.map((record) => record.id)).toEqual(seeds.map((record) => record.id));
    expect(restored[0]).toMatchObject({
      name: 'Local model',
      providerModel: 'local-model',
      deploymentRef: 'local-model',
      enabled: false,
      availableToUsers: false,
      credentialConfigured: false,
    });
    expect(restored[1]).toMatchObject({
      name: 'My custom model',
      providerModel: 'api-model',
      enabled: false,
      availableToUsers: false,
    });
    localStorage.setItem(
      demoModelStorageKey,
      JSON.stringify(
        seeds.map((record) => ({
          ...record,
          name: 'Custom label',
          providerModel: 'custom-provider-id',
          deploymentRef: record.hosting === 'local' ? 'custom-deployment' : undefined,
        })),
      ),
    );
    const custom = await createDemoModels(() => identity).modelAdmin.list();
    expect(custom[0]).toMatchObject({
      name: 'Custom label',
      providerModel: 'custom-provider-id',
      deploymentRef: 'custom-deployment',
    });
  });
  it('restores metadata across reloads, discards keys and keeps failed writes atomic', async () => {
    const identity: SessionUser = { id: 'admin', name: 'Admin', role: 'ADMIN' };
    const first = createDemoModels(() => identity);
    const saved = await first.modelAdmin.save(configuration);
    const stored = localStorage.getItem(demoModelStorageKey);
    expect(stored).not.toContain(configuration.apiKey);
    const second = createDemoModels(() => identity);
    expect(await second.modelAdmin.list()).toContainEqual(saved);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota', 'QuotaExceededError');
    });
    await expect(second.modelAdmin.remove(saved.id)).rejects.toMatchObject({ code: 'unavailable' });
    expect(await second.modelAdmin.list()).toContainEqual(saved);
    expect(localStorage.getItem(demoModelStorageKey)).toBe(stored);
  });
  it('rejects an invalid saved catalog instead of silently enabling seed models', async () => {
    localStorage.setItem(demoModelStorageKey, '[{"id":"broken"}]');
    const models = createDemoModels(() => ({ id: 'admin', name: 'Admin', role: 'ADMIN' }));
    await expect(models.modelAdmin.list()).rejects.toMatchObject({ code: 'invalid-response' });
    await expect(models.models.list()).rejects.toMatchObject({ code: 'invalid-response' });
  });
  it('shares approved availability with queries and denies nonadmin catalog writes', async () => {
    let identity: SessionUser = { id: 'admin', name: 'Admin', role: 'ADMIN' };
    const services = createDemoModels(() => identity);
    const core = createDemoKnowledgeService(
      () => identity,
      () => services.models.list(),
    );
    const saved = await services.modelAdmin.save(configuration);
    expect(saved.status).toBe('demo');
    expect(saved.credentialConfigured).toBe(false);
    expect(JSON.stringify(await services.modelAdmin.list())).not.toContain(configuration.apiKey);
    expect(await services.models.list()).toContainEqual({
      id: saved.id,
      name: saved.name,
      hosting: 'api',
      isDefault: false,
    });
    await services.modelAdmin.save({ ...configuration, id: saved.id, availableToUsers: false });
    identity = { id: 'user', name: 'User', role: 'USER' };
    expect((await services.models.list()).map((model) => model.id)).not.toContain(saved.id);
    await expect(
      core.knowledge.query({ question: 'Project Phoenix', mode: 'synthesis', modelId: saved.id }),
    ).rejects.toMatchObject({ code: 'validation' });
    await expect(services.modelAdmin.list()).rejects.toMatchObject({ code: 'forbidden' });
    await expect(services.modelAdmin.save(configuration)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(services.modelAdmin.remove(saved.id)).rejects.toMatchObject({ code: 'forbidden' });
    identity = { id: 'admin', name: 'Admin', role: 'ADMIN' };
    await services.modelAdmin.save({ ...configuration, id: saved.id, enabled: false });
    expect((await services.models.list()).map((model) => model.id)).not.toContain(saved.id);
    await services.modelAdmin.remove(saved.id);
    expect((await services.modelAdmin.list()).map((model) => model.id)).not.toContain(saved.id);
    await expect(
      core.knowledge.query({ question: 'Project Phoenix', mode: 'synthesis', modelId: saved.id }),
    ).rejects.toMatchObject({ code: 'validation' });
  });

  it('validates before transport and never reflects a credential in failures', async () => {
    const save = vi.fn(async () => {
      throw new ServiceError('server', 'synthetic-secret-only');
    });
    const service = createModelAdminService({ list: async () => [], save, remove: async () => {} });
    await expect(
      service.save({ ...configuration, endpoint: 'http://provider.example' }),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(save).not.toHaveBeenCalled();
    await expect(service.save(configuration)).rejects.toMatchObject({
      code: 'server',
      message: 'The server could not complete the request.',
    });
    expect(modelWriteSchema.safeParse({ ...configuration, endpoint: 'invalid-url' }).success).toBe(
      false,
    );
    expect(
      modelWriteSchema.safeParse({
        ...configuration,
        endpoint: 'https://user:pass@provider.example',
      }).success,
    ).toBe(false);
    expect(
      modelWriteSchema.safeParse({
        ...configuration,
        endpoint: 'https://provider.example?key=secret',
      }).success,
    ).toBe(false);
    expect(modelWriteSchema.safeParse({ ...configuration, hosting: 'local' }).success).toBe(false);
  });

  it('rejects duplicate catalog identifiers and preserves cancellation', async () => {
    const demo = createDemoModels(() => ({ id: 'admin', name: 'Admin', role: 'ADMIN' }));
    const [record] = await demo.modelAdmin.list();
    if (!record) throw new Error('A demo record is required.');
    const service = createModelAdminService({
      list: async () => [record, record],
      save: async () => record,
      remove: async () => {},
    });
    await expect(service.list()).rejects.toMatchObject({ code: 'invalid-response' });
    const controller = new AbortController();
    controller.abort();
    await expect(demo.modelAdmin.list(controller.signal)).rejects.toMatchObject({
      code: 'cancelled',
    });
  });

  it('keeps neighboring toggles independent and catalog order stable through edits and reload', async () => {
    const identity: SessionUser = { id: 'admin', name: 'Admin', role: 'ADMIN' };
    const services = createDemoModels(() => identity);
    const before = await services.modelAdmin.list();
    const extra = await services.modelAdmin.save({ ...configuration, name: 'Third model' });
    const ids = [...before.map((record) => record.id), extra.id];
    const api = before.find((record) => record.id === 'demo-api');
    if (!api || !services.modelAdmin.setEnabled)
      throw new Error('Demo availability capability required.');
    await services.modelAdmin.setEnabled(api.id, false);
    let records = await services.modelAdmin.list();
    expect(records.map((record) => record.id)).toEqual(ids);
    expect(records.find((record) => record.id === extra.id)?.enabled).toBe(true);
    expect(records.find((record) => record.id === 'demo-local')?.enabled).toBe(true);
    expect(records.find((record) => record.id === api.id)?.enabled).toBe(false);
    await services.modelAdmin.setEnabled(extra.id, false);
    await services.modelAdmin.setEnabled(api.id, true);
    await services.modelAdmin.save({
      ...api,
      name: 'Renamed API',
      enabled: true,
      contextWindow: 16384,
      topP: 0.9,
      timeoutSeconds: 120,
      streaming: true,
    });
    records = await createDemoModels(() => identity).modelAdmin.list();
    expect(records.map((record) => record.id)).toEqual(ids);
    expect(records.find((record) => record.id === api.id)).toMatchObject({
      enabled: true,
      contextWindow: 16384,
      topP: 0.9,
      timeoutSeconds: 120,
      streaming: true,
    });
    expect(records.find((record) => record.id === extra.id)?.enabled).toBe(false);
    expect((await services.models.list()).map((record) => record.id)).toEqual([
      'demo-local',
      'demo-api',
    ]);
  });

  it('validates provider-neutral formats, authenticated local gateways and declared limits', () => {
    for (const protocol of [
      'openai-compatible',
      'anthropic',
      'gemini',
      'ollama',
      'custom',
    ] as const) {
      const value = {
        ...configuration,
        protocol,
        ...(protocol === 'custom' ? { adapterId: 'organization.gateway-v2' } : {}),
      };
      expect(modelWriteSchema.safeParse(value).success).toBe(true);
    }
    expect(
      modelWriteSchema.safeParse({ ...configuration, hosting: 'local', authentication: 'api-key' })
        .success,
    ).toBe(true);
    expect(
      modelWriteSchema.safeParse({
        ...configuration,
        hosting: 'local',
        authentication: 'api-key',
        endpoint: 'http://local.example',
      }).success,
    ).toBe(false);
    const { apiKey: ignored, ...publicConfiguration } = configuration;
    void ignored;
    expect(
      modelWriteSchema.safeParse({
        ...publicConfiguration,
        authentication: 'none',
        protocol: 'ollama',
      }).success,
    ).toBe(true);
    expect(modelWriteSchema.safeParse({ ...publicConfiguration, protocol: 'custom' }).success).toBe(
      false,
    );
    for (const invalid of [
      { topP: 1.1 },
      { timeoutSeconds: 0 },
      { contextWindow: 2048 },
      { adapterId: '../plugin' },
      { hosting: 'api', protocol: 'server-runtime', deploymentRef: 'model' },
    ]) {
      expect(modelWriteSchema.safeParse({ ...configuration, ...invalid }).success).toBe(false);
    }
  });

  it('rejects wrong availability acknowledgments and denied writes without changing stored models', async () => {
    let identity: SessionUser = { id: 'admin', name: 'Admin', role: 'ADMIN' };
    const services = createDemoModels(() => identity);
    const before = await services.modelAdmin.list();
    const [record] = before;
    if (!record || !services.modelAdmin.setEnabled) throw new Error('Demo record required.');
    const patch = vi.fn(async () => record);
    const service = createModelAdminService({
      list: async () => before,
      save: async () => record,
      remove: async () => {},
      setEnabled: patch,
    });
    await expect(service.setEnabled?.(record.id, false)).rejects.toMatchObject({
      code: 'invalid-response',
    });
    await expect(service.setEnabled?.('', true)).rejects.toMatchObject({ code: 'validation' });
    expect(patch).toHaveBeenCalledTimes(1);
    const stored = localStorage.getItem(demoModelStorageKey);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Quota');
    });
    await expect(services.modelAdmin.setEnabled(record.id, false)).rejects.toMatchObject({
      code: 'unavailable',
    });
    expect(await services.modelAdmin.list()).toEqual(before);
    expect(localStorage.getItem(demoModelStorageKey)).toBe(stored);
    identity = { id: 'user', name: 'User', role: 'USER' };
    await expect(services.modelAdmin.setEnabled(record.id, false)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});
