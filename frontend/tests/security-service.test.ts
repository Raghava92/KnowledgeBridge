import { describe, expect, it, vi } from 'vitest';
import { createSecurityService } from '../src/services/securityService';
import type { SecurityTransport } from '../src/services/securityService';

function transport(): SecurityTransport {
  return {
    publicConfiguration: vi.fn(async () => ({ methods: ['email-code'] })),
    profile: vi.fn(async () => null),
    begin: vi.fn(async () => ({ step: 'complete', result: 'updated' })),
    advance: vi.fn(async () => ({ step: 'complete', result: 'signed-in' })),
    cancel: vi.fn(async () => {}),
  };
}
describe('security adapter boundaries', () => {
  it('does not send a password request with missing credentials', async () => {
    const raw = transport();
    await expect(
      createSecurityService(raw).begin({
        action: 'login',
        email: 'person@example.com',
        method: 'password',
      }),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(raw.begin).not.toHaveBeenCalled();
  });
  it('does not send an invalid phone or empty passkey removal', async () => {
    const raw = transport();
    const service = createSecurityService(raw);
    await expect(
      service.begin({ action: 'phone', revision: 'r1', value: '2025550123' }),
    ).rejects.toMatchObject({ code: 'validation' });
    await expect(
      service.begin({ action: 'remove-method', revision: 'r1', method: 'passkey' }),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(raw.begin).not.toHaveBeenCalled();
  });
  it('rejects remotely hosted enrollment images and setup secrets in email challenges', async () => {
    const raw = transport();
    raw.begin = vi.fn(async () => ({
      step: 'code',
      flowId: 'flow',
      expiresAt: '2030-01-01T00:00:00Z',
      method: 'totp',
      purpose: 'verify-authenticator',
      qrImage: 'https://tracking.example/qr.png',
    }));
    await expect(
      createSecurityService(raw).begin({ action: 'totp', revision: 'r1' }),
    ).rejects.toMatchObject({ code: 'invalid-response' });
    raw.begin = vi.fn(async () => ({
      step: 'code',
      flowId: 'flow',
      expiresAt: '2030-01-01T00:00:00Z',
      method: 'email',
      purpose: 'sign-in',
      setupKey: 'ABCDEFGH',
    }));
    await expect(
      createSecurityService(raw).begin({ action: 'totp', revision: 'r1' }),
    ).rejects.toMatchObject({ code: 'invalid-response' });
  });
  it('rejects incomplete credential proofs before reaching the server', async () => {
    const raw = transport();
    await expect(
      createSecurityService(raw).advance('flow', {
        kind: 'credential',
        id: 'YWJj',
        rawId: 'YWJj',
        type: 'public-key',
        clientDataJSON: 'YWJj',
      }),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(raw.advance).not.toHaveBeenCalled();
  });
  it('does not disguise failed authentication as success or expose raw secrets', async () => {
    const raw = transport();
    raw.advance = vi.fn(async () => {
      throw new Error('private-code');
    });
    await expect(
      createSecurityService(raw).advance('flow', { kind: 'code', value: '123456' }),
    ).rejects.toMatchObject({ code: 'unexpected' });
    await expect(
      createSecurityService(raw).advance('flow', { kind: 'code', value: '123456' }),
    ).rejects.not.toThrow('private-code');
  });
});
