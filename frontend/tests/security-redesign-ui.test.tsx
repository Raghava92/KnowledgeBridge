import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SecurityFlowDialog } from '../src/features/auth/SecurityFlowDialog';
import { PhoneField } from '../src/features/security/PhoneField';
import { splitInternational, toInternational } from '../src/features/security/countries';
import { securityFlowSchema, securityProfileSchema } from '../src/domain/security';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

const soon = () => new Date(Date.now() + 60_000).toISOString();
const none = async () => undefined;

describe('country codes and phone numbers', () => {
  it('builds the international form from a calling code and a national number', () => {
    expect(toInternational('IN', '98765 43210')).toBe('+919876543210');
    expect(toInternational('GB', '07911 123456')).toBe('+447911123456'); // the trunk 0 is dropped
    expect(toInternational('IT', '0612345678')).toBe('+390612345678'); // Italian numbers keep their 0
    expect(toInternational('US', '(202) 555-0123')).toBe('+12025550123');
    expect(toInternational('US', '12')).toBeNull();
    expect(toInternational('ZZ', '2025550123')).toBeNull();
  });

  it('recognises a pasted international number and picks the longest calling code', () => {
    expect(splitInternational('+91 98765 43210')).toEqual({ iso: 'IN', national: '9876543210' });
    expect(splitInternational('+1 202 555 0123')?.national).toBe('2025550123');
    expect(splitInternational('9876543210')).toBeNull();
  });

  it('lets the person choose a country and type only the number', async () => {
    const submit = vi.fn();
    render(<PhoneField disabled={false} submitLabel="Send verification code" onSubmit={submit} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Country code' }));
    await userEvent.click(screen.getByRole('option', { name: /^India/ }));
    expect(screen.getByText('IN +91')).toBeVisible();
    await userEvent.type(screen.getByLabelText('Phone number'), '98765 43210');
    await userEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    expect(submit).toHaveBeenCalledWith('+919876543210');
  });

  it('explains a number that cannot be right instead of sending it', async () => {
    const submit = vi.fn();
    render(<PhoneField disabled={false} submitLabel="Send verification code" onSubmit={submit} />);
    await userEvent.type(screen.getByLabelText('Phone number'), '123');
    await userEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/without the country code/);
    expect(submit).not.toHaveBeenCalled();
  });
});

describe('confirming a change', () => {
  it('offers the other ways to prove it is you and switches on request', async () => {
    const advance = vi.fn(async () => undefined);
    const flow = securityFlowSchema.parse({
      step: 'password',
      flowId: 'f',
      expiresAt: soon(),
      alternatives: ['passkey', 'email-code'],
    });
    render(
      <SecurityFlowDialog flow={flow} busy={false} error={null} advance={advance} close={none} />,
    );
    expect(screen.getByRole('dialog', { name: 'Confirm it is you' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Email code' }));
    expect(advance).toHaveBeenCalledWith({ kind: 'switch', to: 'email-code' });
    await userEvent.click(screen.getByRole('button', { name: 'Passkey' }));
    expect(advance).toHaveBeenCalledWith({ kind: 'switch', to: 'passkey' });
  });

  it('asks for the authenticator code after the first proof', () => {
    const flow = securityFlowSchema.parse({
      step: 'code',
      flowId: 'f',
      expiresAt: soon(),
      method: 'totp',
      purpose: 'confirm-change',
      alternatives: ['sms'],
    });
    render(
      <SecurityFlowDialog flow={flow} busy={false} error={null} advance={none} close={none} />,
    );
    expect(screen.getByRole('dialog', { name: 'Enter your authenticator code' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Text message' })).toBeVisible();
  });
});

describe('delivered codes', () => {
  it('shows the masked destination with drawn dots, a dev-mode note and a resend button that waits a minute', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    try {
      const advance = vi.fn(async () => undefined);
      const flow = securityFlowSchema.parse({
        step: 'code',
        flowId: 'f',
        expiresAt: soon(),
        method: 'sms',
        purpose: 'verify-contact',
        destination: '+•••••••••76',
        devDelivery: true,
      });
      const { container } = render(
        <SecurityFlowDialog flow={flow} busy={false} error={null} advance={advance} close={none} />,
      );
      expect(container.ownerDocument.querySelectorAll('.mask-dot')).toHaveLength(9);
      expect(screen.getByText(/Development mode/)).toBeVisible();
      const resend = screen.getByRole('button', { name: /Send a new code in 60 s/ });
      expect(resend).toBeDisabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('sends a new code on request once the wait is over', async () => {
    const advance = vi.fn(async () => undefined);
    const flow = securityFlowSchema.parse({
      step: 'code',
      flowId: 'f',
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      method: 'email',
      purpose: 'verify-contact',
      destination: 'a•••@example.org',
    });
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    try {
      render(
        <SecurityFlowDialog flow={flow} busy={false} error={null} advance={advance} close={none} />,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(61_000);
      });
      const resend = screen.getByRole('button', { name: 'Send a new code' });
      expect(resend).toBeEnabled();
      await act(async () => {
        resend.click();
      });
      expect(advance).toHaveBeenCalledWith({ kind: 'resend' });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Security page layout', () => {
  beforeEach(prepareWorkspace);
  afterEach(() => window.localStorage.clear());

  const profile = (over: Record<string, unknown> = {}) =>
    securityProfileSchema.parse({
      ownerId: 'test-user',
      revision: '1',
      passwordEnabled: true,
      emailCodeEnabled: false,
      mfa: 'off',
      phone: null,
      recoveryEmail: null,
      totpEnabled: false,
      passkeys: [],
      setupMissing: ['totp', 'passkey', 'recovery-email', 'phone', 'backup-codes'],
      setupComplete: false,
      remindersEnabled: true,
      smsAvailable: true,
      emailAvailable: true,
      policy: {
        revision: '1',
        forceEmailMfa: false,
        allowSyncedPasskeys: true,
        allowHardwareKeys: true,
      },
      ...over,
    });

  function open(data: ReturnType<typeof profile>) {
    const services = createUiServices('USER');
    const security = {
      profile: vi.fn(async () => data),
      publicConfiguration: vi.fn(),
      begin: vi.fn(async () => ({ step: 'password', flowId: 'f', expiresAt: soon() })),
      advance: vi.fn(),
      cancel: vi.fn(async () => undefined),
    };
    Object.assign(services, { security });
    return { ...renderWorkspace(services, '/settings?section=security'), security };
  }

  it('splits the page into short sections, with 2FA apart and the recovery methods together', async () => {
    const { user, security } = open(profile());
    for (const name of ['Overview', 'Sign-in', '2FA', 'Recovery'])
      expect(await screen.findByRole('button', { name })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Recovery' }));
    await user.click(screen.getAllByRole('button', { name: 'Add' })[0]!);
    expect(screen.getByLabelText('Phone number')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create backup codes' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: '2FA' }));
    await user.click(screen.getByRole('button', { name: 'Set up' }));
    await waitFor(() =>
      expect(security.begin).toHaveBeenCalledWith(
        { action: 'totp', revision: '1' },
        expect.anything(),
      ),
    );
  });

  it('puts the new backup codes in the Recovery section and names the button Regenerate codes', async () => {
    const { user } = open(profile({ backupCodes: 4, setupMissing: [] }));
    await user.click(await screen.findByRole('button', { name: 'Recovery' }));
    expect(screen.getByRole('button', { name: 'Regenerate codes' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /Delete old codes/ })).toBeNull();
  });
});
