import axios from 'axios';
import { describe, expect, it } from 'vitest';
import { normalizeServiceError } from '../src/services/errors';

function rejected(status: number, data: unknown) {
  const error = new axios.AxiosError('failed', 'ERR_BAD_REQUEST', undefined, undefined, {
    status,
    data,
    statusText: '',
    headers: {},
    config: {} as never,
  });
  return normalizeServiceError(error);
}

describe('normalizeServiceError reasons', () => {
  it('shows a fixed message for a known 400 reason', () => {
    const error = rejected(400, { code: 'validation', reason: 'email-in-use' });
    expect(error.code).toBe('validation');
    expect(error.message).toBe('That email address is already in use.');
  });

  it('never exposes unknown server text', () => {
    const error = rejected(400, { code: 'validation', reason: 'SELECT * FROM secrets' });
    expect(error.code).toBe('validation');
    expect(error.message).not.toContain('SELECT');
  });

  it('keeps credential-required distinct from validation', () => {
    expect(rejected(400, { code: 'credential-required' }).code).toBe('credential-required');
  });

  it('ignores reasons on other statuses', () => {
    expect(rejected(500, { reason: 'email-in-use' }).code).toBe('server');
  });

  it('tells a person how many sign-in attempts are left', () => {
    expect(rejected(401, { code: 'unauthenticated', attemptsLeft: 4 }).message).toBe(
      'Incorrect email or password. 4 attempts left before this account is locked.',
    );
    expect(rejected(401, { code: 'unauthenticated', attemptsLeft: 1 }).message).toBe(
      'Incorrect email or password. 1 attempt left before this account is locked.',
    );
  });

  it('says to ask an administrator once the account is locked', () => {
    const error = rejected(401, { code: 'locked' });
    expect(error.code).toBe('unauthenticated');
    expect(error.message).toBe(
      'This account is locked after too many failed attempts. Ask an administrator to unlock it (an administrator account unlocks itself after 15 minutes).',
    );
  });

  it('keeps the ordinary message for an expired session and ignores out-of-range counts', () => {
    expect(rejected(401, undefined).message).toBe(
      'Your session is unavailable. Please sign in again.',
    );
    expect(rejected(401, { attemptsLeft: 99 }).message).toBe(
      'Your session is unavailable. Please sign in again.',
    );
    expect(rejected(401, { attemptsLeft: '4' }).message).toBe(
      'Your session is unavailable. Please sign in again.',
    );
  });

  it('explains group and delete rejections with fixed messages', () => {
    expect(rejected(400, { reason: 'group-not-empty' }).message).toMatch(
      /Move or delete the documents/,
    );
    expect(rejected(400, { reason: 'provisioning-unavailable' }).message).toMatch(/not set up/);
    expect(rejected(400, { reason: 'cannot-delete-yourself' }).message).toMatch(/your own account/);
  });
});
