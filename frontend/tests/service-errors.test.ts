import { AxiosError } from 'axios';
import { describe, expect, it } from 'vitest';
import { normalizeServiceError } from '../src/services/errors';

const failure = (status: number, data: unknown) =>
  new AxiosError('x', 'ERR_BAD_RESPONSE', undefined, undefined, {
    status,
    data,
    statusText: '',
    headers: {},
    config: { headers: {} } as never,
  });

describe('service error wording', () => {
  it('names why the AI provider failed instead of a generic outage', () => {
    expect(normalizeServiceError(failure(503, { code: 'provider-request-rejected' })).code).toBe(
      'provider-request-rejected',
    );
    expect(normalizeServiceError(failure(503, { code: 'provider-credits-exhausted' })).code).toBe(
      'provider-credits-exhausted',
    );
    expect(normalizeServiceError(failure(503, { code: 'unavailable' })).code).toBe('unavailable');
  });
  it('says the server is not reachable when the proxy answers 500 without a body', () => {
    expect(normalizeServiceError(failure(500, '')).code).toBe('network');
    expect(normalizeServiceError(failure(500, { code: 'server' })).code).toBe('server');
  });
  it('names the group whose monthly AI spending limit was reached', () => {
    const named = normalizeServiceError(
      failure(429, { code: 'group-budget-reached', group: 'Engineering' }),
    );
    expect(named.code).toBe('group-budget-reached');
    expect(named.message).toContain('Engineering');
    expect(normalizeServiceError(failure(429, { code: 'group-budget-reached' })).code).toBe(
      'group-budget-reached',
    );
    expect(normalizeServiceError(failure(429, {})).code).toBe('unavailable');
  });
});
