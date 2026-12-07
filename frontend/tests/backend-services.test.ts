import { describe, expect, it, vi } from 'vitest';
import { createBackendServices } from '../src/services/backendServices';
import type { BackendTransports } from '../src/services/backendServices';

function transports(): BackendTransports {
  return {
    session: {
      getSession: vi.fn(async () => null),
      signIn: vi.fn(async () => ({ id: 'u1', name: 'User', role: 'USER' })),
      signOut: vi.fn(async () => {}),
    },
    knowledge: {
      query: vi.fn(async () => ({ kind: 'search', sources: [] })),
      list: vi.fn(async () => []),
      get: vi.fn(),
      create: vi.fn(),
      upload: vi.fn(),
      update: vi.fn(),
      retryIngestion: vi.fn(),
      softDelete: vi.fn(async () => {}),
      restore: vi.fn(async () => {}),
      delete: vi.fn(async () => {}),
    },
    entities: { forSource: vi.fn(async () => []) },
    usage: vi.fn(async () => ({ rows: [], description: 'Measured report' })),
  };
}

describe('backend service composition', () => {
  it('enables security only through a supplied validated adapter', async () => {
    const adapter = transports();
    expect(createBackendServices(adapter).security).toBeUndefined();
    adapter.security = {
      publicConfiguration: vi.fn(async () => ({ methods: ['email-code'] })),
      profile: vi.fn(async () => null),
      begin: vi.fn(async () => ({ step: 'complete', result: 'signed-in' })),
      advance: vi.fn(async () => null),
      cancel: vi.fn(async () => {}),
    };
    const security = createBackendServices(adapter).security;
    if (!security) throw new Error('Supplied security adapter must be exposed.');
    await expect(security.publicConfiguration()).resolves.toMatchObject({
      methods: ['email-code'],
    });
    await expect(security.profile()).rejects.toMatchObject({ code: 'invalid-response' });
  });
  it('exposes retrieval locks only for supplied adapters and validates before transport', async () => {
    const adapter = transports();
    expect(createBackendServices(adapter).knowledge.setLocked).toBeUndefined();
    adapter.knowledge.setLocked = vi.fn(async () => {});
    const setLocked = createBackendServices(adapter).knowledge.setLocked;
    if (!setLocked) throw new Error('Supplied retrieval-lock adapter must be exposed.');
    await expect(setLocked('', true)).rejects.toMatchObject({ code: 'validation' });
    await expect(setLocked('source', 'true' as unknown as boolean)).rejects.toMatchObject({
      code: 'validation',
    });
    expect(adapter.knowledge.setLocked).not.toHaveBeenCalled();
    await setLocked('source', true);
    expect(adapter.knowledge.setLocked).toHaveBeenCalledWith('source', true);
    expect(adapter.knowledge.softDelete).not.toHaveBeenCalled();
    expect(adapter.knowledge.restore).not.toHaveBeenCalled();
  });
  it('uses supplied transports, preserves cancellation and does not add demo providers', async () => {
    const adapter = transports();
    const services = createBackendServices(adapter);
    const signal = new AbortController().signal;
    const input = { question: 'Project decision', mode: 'search' as const };
    expect(services.mode).toBe('backend');
    expect(services.models).toBeUndefined();
    expect(services.modelAdmin).toBeUndefined();
    expect(services.integrations).toBeUndefined();
    expect(services.trash).toBeUndefined();
    await expect(services.knowledge.query(input, signal)).resolves.toEqual({
      kind: 'search',
      sources: [],
    });
    expect(adapter.knowledge.query).toHaveBeenCalledWith(input, signal);
  });

  it('rejects malformed live responses rather than returning demo success', async () => {
    const adapter = transports();
    adapter.knowledge.query = vi.fn(async () => ({ kind: 'answer', answer: 'Missing evidence' }));
    await expect(
      createBackendServices(adapter).knowledge.query({ question: 'Decision?', mode: 'synthesis' }),
    ).rejects.toMatchObject({ code: 'invalid-response' });
  });
});
