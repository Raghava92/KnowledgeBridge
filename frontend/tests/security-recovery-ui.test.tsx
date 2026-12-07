import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { SecurityFlowDialog } from '../src/features/auth/SecurityFlowDialog';
import { BackupCodesPanel } from '../src/features/security/BackupCodesPanel';
import { ModernSignIn } from '../src/features/auth/ModernSignIn';
import { explainPasskeyFailure, hostMatches } from '../src/features/auth/passkeys';
import {
  securityFlowSchema,
  securityProfileSchema,
  securityProofSchema,
} from '../src/domain/security';
import type { SecurityFlow } from '../src/domain/security';
import type { SecurityService } from '../src/services/securityService';

vi.mock('../src/features/auth/SessionProvider', () => ({
  useSession: () => ({ confirmServerSession: vi.fn(async () => undefined) }),
}));

const soon = new Date(Date.now() + 5 * 60_000).toISOString();
const totpFlow = (over: Record<string, unknown> = {}): SecurityFlow =>
  securityFlowSchema.parse({
    step: 'code',
    flowId: 'f1',
    expiresAt: soon,
    method: 'totp',
    purpose: 'sign-in',
    ...over,
  });
const none = async () => undefined;

describe('Second-factor dialog', () => {
  it('offers the other second factor and sends a switch proof', async () => {
    const advance = vi.fn(none);
    render(
      <SecurityFlowDialog
        flow={totpFlow({ alternatives: ['sms'] })}
        busy={false}
        error={null}
        advance={advance}
        close={none}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Text message' }));
    expect(advance).toHaveBeenCalledWith({ kind: 'switch', to: 'sms' });
  });

  it('clears a code that was pasted and left to expire when its 30-second period ends', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      render(
        <SecurityFlowDialog
          flow={totpFlow()}
          busy={false}
          error={null}
          advance={none}
          close={none}
        />,
      );
      const field = screen.getByLabelText('One-time code') as HTMLInputElement;
      field.value = '123456';
      await act(async () => {
        vi.advanceTimersByTime(31_000);
      });
      expect(field.value).toBe('');
      expect(screen.getByText(/That code expired/)).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks for a backup code during recovery, with a text field and the right words', () => {
    render(
      <SecurityFlowDialog
        flow={totpFlow({ method: 'backup', purpose: 'recover' })}
        busy={false}
        error={null}
        advance={none}
        close={none}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Recover your account' })).toBeVisible();
    expect(screen.getByLabelText('Backup code')).not.toHaveAttribute('inputmode', 'numeric');
    expect(screen.getByText(/Each code works once/)).toBeVisible();
  });
});

describe('Backup codes panel', () => {
  it('shows the codes once with guidance on where to keep them', async () => {
    const done = vi.fn();
    render(<BackupCodesPanel codes={['ABCDE-FGHJK', 'MNPQR-STUVW']} replaced onDone={done} />);
    expect(screen.getByText('ABCDE-FGHJK')).toBeVisible();
    expect(screen.getByText(/old codes were deleted/)).toBeVisible();
    expect(screen.getByText(/shown only once/)).toBeVisible();
    expect(screen.getByText(/Where to keep them/)).toBeVisible();
    await userEvent.click(screen.getByText(/Where to keep them/));
    expect(screen.getByText(/Do not keep them in plain-text notes/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Download .txt' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'I have saved them' }));
    expect(done).toHaveBeenCalled();
  });
});

describe('Recovery entry on the sign-in page', () => {
  it('opens a recovery panel with the backup-code and recovery-email routes', async () => {
    const service = {
      publicConfiguration: vi.fn(async () => ({
        methods: ['password', 'passkey'],
        recovery: ['backup-code', 'recovery-email'],
      })),
    } as unknown as SecurityService;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <ModernSignIn service={service} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: /Recover your account/ }));
    expect(screen.getByRole('button', { name: 'Use a backup code' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Email my recovery address' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
    expect(await screen.findByRole('radiogroup', { name: 'Sign-in method' })).toBeVisible();
  });
});

describe('Passkey diagnostics and schemas', () => {
  it('turns browser errors into messages that say what to do', () => {
    expect(explainPasskeyFailure({ name: 'NotAllowedError' }, true, 'localhost').message).toMatch(
      /cancelled, timed out or declined/,
    );
    expect(explainPasskeyFailure({ name: 'InvalidStateError' }, true, 'localhost').message).toMatch(
      /already exists/,
    );
    expect(explainPasskeyFailure({ name: 'SecurityError' }, true, 'example.com').message).toContain(
      'example.com',
    );
    expect(explainPasskeyFailure({ name: 'NotSupportedError' }, true, 'localhost').message).toMatch(
      /cannot create this kind/,
    );
    expect(explainPasskeyFailure(new TypeError('x'), true, 'localhost').message).toMatch(
      /TypeError/,
    );
    expect(explainPasskeyFailure({ name: 'AbortError' }, false, 'localhost').code).toBe(
      'cancelled',
    );
  });

  it('matches the relying-party id only for the same host or a subdomain', () => {
    expect(hostMatches('example.com', 'example.com')).toBe(true);
    expect(hostMatches('example.com', 'kb.example.com')).toBe(true);
    expect(hostMatches('example.com', 'evilexample.com')).toBe(false);
    expect(hostMatches('localhost', '127.0.0.1')).toBe(false);
  });

  it('accepts the new profile fields, the backup-code proof and the switch proof', () => {
    const profile = securityProfileSchema.parse({
      ownerId: '1',
      revision: '3',
      passwordEnabled: true,
      emailCodeEnabled: false,
      mfa: 'totp',
      phone: null,
      recoveryEmail: null,
      totpEnabled: true,
      passkeys: [],
      backupCodes: 7,
      secondFactors: ['totp'],
      secondFactorRequired: true,
      smsAvailable: false,
      emailAvailable: true,
      passwordOffMissing: ['passkey', 'phone'],
      policy: {
        revision: '1',
        forceEmailMfa: false,
        allowSyncedPasskeys: true,
        allowHardwareKeys: true,
      },
    });
    expect(profile.passwordOffMissing).toEqual(['passkey', 'phone']);
    expect(securityProofSchema.safeParse({ kind: 'code', value: 'ABCDE-FGHJK' }).success).toBe(
      true,
    );
    expect(securityProofSchema.safeParse({ kind: 'switch', to: 'sms' }).success).toBe(true);
    expect(securityProofSchema.safeParse({ kind: 'switch', to: 'passkey' }).success).toBe(true);
    expect(securityProofSchema.safeParse({ kind: 'switch', to: 'carrier-pigeon' }).success).toBe(
      false,
    );
    expect(securityProofSchema.safeParse({ kind: 'resend' }).success).toBe(true);
  });
});
