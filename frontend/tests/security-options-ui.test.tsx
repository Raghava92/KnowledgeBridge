import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { axiosFailure } from './security-fixtures';
import { SecurityFlowDialog } from '../src/features/auth/SecurityFlowDialog';
import { ModernSignIn } from '../src/features/auth/ModernSignIn';
import { SecurityReminder } from '../src/features/security/SecurityReminder';
import { SidebarFooter } from '../src/components/layout/SidebarFooter';
import { passwordProblem, PASSWORD_SYMBOLS } from '../src/domain/passwordPolicy';
import { normalizeServiceError } from '../src/services/errors';
import { securityFlowSchema, securityProfileSchema } from '../src/domain/security';
import type { SecurityService } from '../src/services/securityService';
import { SessionProvider } from '../src/features/auth/SessionProvider';
import { ServicesProvider } from '../src/services/ServicesProvider';
import { createUiServices, prepareWorkspace, renderWorkspace } from './workspace-fixtures';

/** The providers the sign-in and sidebar pieces read from. */
function Providers({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <ServicesProvider services={createUiServices('USER')}>
        <SessionProvider>
          <MemoryRouter>{children}</MemoryRouter>
        </SessionProvider>
      </ServicesProvider>
    </QueryClientProvider>
  );
}

const profile = (over: Record<string, unknown> = {}) =>
  securityProfileSchema.parse({
    ownerId: 'test-user',
    revision: '1',
    passwordEnabled: true,
    emailCodeEnabled: false,
    mfa: 'totp',
    phone: null,
    recoveryEmail: null,
    totpEnabled: true,
    passkeys: [],
    setupMissing: ['passkey', 'recovery-email', 'phone', 'backup-codes'],
    setupComplete: false,
    remindersEnabled: true,
    policy: {
      revision: '1',
      forceEmailMfa: false,
      allowSyncedPasskeys: true,
      allowHardwareKeys: true,
    },
    ...over,
  });

describe('error wording', () => {
  it('names what was wrong and counts code attempts out of ten', () => {
    expect(
      normalizeServiceError(
        axiosFailure(401, { code: 'unauthenticated', attemptsLeft: 9, proof: 'code' }),
      ).message,
    ).toBe('Incorrect code. 9 attempts left before this account is locked.');
    expect(
      normalizeServiceError(
        axiosFailure(401, { code: 'unauthenticated', attemptsLeft: 4, proof: 'password' }),
      ).message,
    ).toBe('Incorrect email or password. 4 attempts left before this account is locked.');
    expect(
      normalizeServiceError(
        axiosFailure(401, { code: 'unauthenticated', attemptsLeft: 1, proof: 'backup-code' }),
      ).message,
    ).toBe('Incorrect backup code. 1 attempt left before this account is locked.');
    expect(
      normalizeServiceError(
        axiosFailure(401, { code: 'unauthenticated', attemptsLeft: 3, proof: 'passkey' }),
      ).message,
    ).toMatch(/passkey could not be verified/);
    expect(normalizeServiceError(axiosFailure(401, { code: 'locked' })).message).toMatch(
      /administrator/,
    );
    expect(
      normalizeServiceError(axiosFailure(400, { code: 'validation', reason: 'needs-symbol' }))
        .message,
    ).toBe('Add a symbol, for example ! or #.');
  });
});

describe('password rules', () => {
  it('requires 12 to 75 characters with lower, upper, number and an accepted symbol', () => {
    expect(passwordProblem('Short1!')).toMatch(/at least 12/);
    expect(passwordProblem('Abcdefgh1!xy'.padEnd(76, 'a'))).toMatch(/75 characters or fewer/);
    expect(passwordProblem('ABCDEFGH1!XY')).toBe('Add a lower-case letter.');
    expect(passwordProblem('abcdefgh1!xy')).toBe('Add an upper-case letter.');
    expect(passwordProblem('Abcdefgh!!xy')).toBe('Add a number.');
    expect(passwordProblem('Abcdefgh1234')).toBe('Add a symbol, for example ! or #.');
    expect(passwordProblem('Abcdefgh1! xy')).toMatch(/Use only letters/);
    expect(passwordProblem('Abcdefgh1!xy')).toBeNull();
    for (const symbol of PASSWORD_SYMBOLS)
      expect(passwordProblem('Abcdefgh1' + symbol + 'xyz'), symbol).toBeNull();
  });
});

describe('Choose a new password step', () => {
  it('checks the rules and the repeat, then sends the password once', async () => {
    const advance = vi.fn(async () => undefined);
    const flow = securityFlowSchema.parse({
      step: 'new-password',
      flowId: 'f1',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    });
    render(
      <SecurityFlowDialog
        flow={flow}
        busy={false}
        error={null}
        advance={advance}
        close={async () => undefined}
      />,
    );
    await userEvent.type(screen.getByLabelText('New password'), 'alllowercase1!');
    await userEvent.type(screen.getByLabelText('Repeat the new password'), 'alllowercase1!');
    await userEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Add an upper-case letter.');
    expect(advance).not.toHaveBeenCalled();
    await userEvent.clear(screen.getByLabelText('New password'));
    await userEvent.clear(screen.getByLabelText('Repeat the new password'));
    await userEvent.type(screen.getByLabelText('New password'), 'Brand-New-Pass-9!');
    await userEvent.type(screen.getByLabelText('Repeat the new password'), 'Brand-New-Pass-9!');
    await userEvent.click(screen.getByRole('button', { name: 'Set new password' }));
    expect(advance).toHaveBeenCalledWith({ kind: 'new-password', value: 'Brand-New-Pass-9!' });
  });
});

describe('Confirm it is you', () => {
  const expiresAt = () => new Date(Date.now() + 60_000).toISOString();
  const choices = () =>
    screen
      .getAllByRole('button', { pressed: true })
      .concat(screen.getAllByRole('button', { pressed: false }))
      .map((button) => button.textContent);

  it('asks for the password or an email code first, and names the second factor as the next step', () => {
    const flow = securityFlowSchema.parse({
      step: 'password',
      flowId: 'f',
      expiresAt: expiresAt(),
      alternatives: ['email-code'],
    });
    render(
      <SecurityFlowDialog
        flow={flow}
        busy={false}
        error={null}
        advance={vi.fn()}
        close={async () => undefined}
      />,
    );
    expect(screen.getByText(/First, confirm with your password or an email code/)).toBeVisible();
    expect(choices()).toEqual(['Password', 'Email code']);
  });

  it('then offers the authenticator and passkey as the second step', () => {
    const flow = securityFlowSchema.parse({
      step: 'code',
      flowId: 'f',
      expiresAt: expiresAt(),
      method: 'totp',
      purpose: 'confirm-change',
      alternatives: ['passkey'],
    });
    render(
      <SecurityFlowDialog
        flow={flow}
        busy={false}
        error={null}
        advance={vi.fn()}
        close={async () => undefined}
      />,
    );
    expect(screen.getByText('Now confirm with your second factor.')).toBeVisible();
    expect(choices()).toEqual(['Authenticator', 'Passkey']);
  });
});

describe('Sign-in page options', () => {
  function show(config: Record<string, unknown>) {
    const service = {
      publicConfiguration: vi.fn(async () => config),
      begin: vi.fn(),
      advance: vi.fn(),
      cancel: vi.fn(async () => undefined),
    } as unknown as SecurityService;
    render(
      <Providers>
        <ModernSignIn service={service} />
      </Providers>,
    );
    return service;
  }

  it('always lists the email code option and says when this server cannot send codes', async () => {
    show({
      methods: ['password', 'email-code', 'passkey'],
      unavailable: ['email-code'],
      recovery: ['backup-code'],
    });
    await userEvent.click(await screen.findByRole('radio', { name: 'Email code' }));
    expect(screen.getByRole('note')).toHaveTextContent(
      /Email code sign-in is not available on this server yet/,
    );
    expect(screen.getByRole('button', { name: 'Send sign-in code' })).toBeDisabled();
  });

  it('offers the single sign-on providers an administrator switched on', async () => {
    show({
      methods: ['password'],
      unavailable: [],
      recovery: [],
      sso: [{ id: 'okta', name: 'Okta' }],
    });
    expect(await screen.findByRole('link', { name: 'Continue with Okta' })).toHaveAttribute(
      'href',
      '/api/security/sso/okta/start',
    );
  });

  it('continues with the step single sign-on left, or explains why it stopped', async () => {
    window.history.replaceState(null, '', '/?sso=no-account');
    show({ methods: ['password'], unavailable: [], recovery: [] });
    expect(
      await screen.findByText('No account matches that address. Ask an administrator for access.'),
    ).toBeVisible();
    expect(window.location.search).toBe('');
  });

  it('sends the email-code and the forgot-password routes to the server', async () => {
    const service = show({
      methods: ['password', 'email-code', 'passkey'],
      unavailable: [],
      recovery: [],
    });
    (service.begin as ReturnType<typeof vi.fn>).mockResolvedValue({
      step: 'code',
      flowId: 'f',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      method: 'email',
      purpose: 'sign-in',
    });
    await userEvent.click(await screen.findByRole('radio', { name: 'Email code' }));
    await userEvent.type(screen.getByLabelText('Work email'), 'a@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Send sign-in code' }));
    await waitFor(() =>
      expect(service.begin).toHaveBeenCalledWith(
        { action: 'login', email: 'a@example.com', method: 'email-code' },
        expect.anything(),
      ),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    await userEvent.click(screen.getByRole('button', { name: 'Forgot your password?' }));
    await userEvent.type(screen.getByLabelText('Work email'), 'a@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
    await waitFor(() =>
      expect(service.begin).toHaveBeenLastCalledWith(
        { action: 'login', email: 'a@example.com', method: 'password-reset' },
        expect.anything(),
      ),
    );
  });
});

describe('Security reminders', () => {
  it('shows what is missing with a way to open Security and a way to be reminded later', async () => {
    const dismiss = vi.fn();
    render(
      <MemoryRouter>
        <SecurityReminder missing={['passkey', 'backup-codes']} onDismiss={dismiss} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('a passkey, saved backup codes');
    expect(screen.getByRole('link', { name: 'Open security settings' })).toHaveAttribute(
      'href',
      '/settings?section=security',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remind me later' }));
    expect(dismiss).toHaveBeenCalled();
  });

  it('marks Settings in the sidebar only while setup is unfinished', () => {
    const { rerender } = render(
      <Providers>
        <SidebarFooter onNavigate={() => undefined} collapsed={false} attention />
      </Providers>,
    );
    expect(screen.getByRole('link', { name: /Settings/ })).toHaveClass('has-attention');
    expect(screen.getByText(/security setup unfinished/)).toBeInTheDocument();
    rerender(
      <Providers>
        <SidebarFooter onNavigate={() => undefined} collapsed={false} attention={false} />
      </Providers>,
    );
    expect(screen.getByRole('link', { name: /Settings/ })).not.toHaveClass('has-attention');
  });
});

describe('Security settings screen', () => {
  beforeEach(prepareWorkspace);
  afterEach(() => window.localStorage.clear());

  function open(data: ReturnType<typeof profile>) {
    const services = createUiServices('USER');
    const security = {
      profile: vi.fn(async () => data),
      publicConfiguration: vi.fn(),
      begin: vi.fn(async () => ({
        step: 'password',
        flowId: 'f',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      })),
      advance: vi.fn(),
      cancel: vi.fn(async () => undefined),
    };
    Object.assign(services, { security });
    return { ...renderWorkspace(services, '/settings?section=security'), security };
  }

  it('shows setup progress and keeps reminders on until everything is done', async () => {
    open(profile());
    expect(await screen.findByText(/1 of 5 done/)).toBeVisible();
    expect(screen.getByRole('switch', { name: 'Hourly security setup reminders' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Hourly security setup reminders' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('lets reminders be switched off once setup is complete', async () => {
    const { user, security } = open(profile({ setupMissing: [], setupComplete: true }));
    const toggle = await screen.findByRole('switch', { name: 'Hourly security setup reminders' });
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    await waitFor(() =>
      expect(security.begin).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'preferences', remindersEnabled: false }),
        expect.anything(),
      ),
    );
  });

  it('puts the reminders switch back when the identity check is closed without confirming', async () => {
    const { user, security } = open(profile({ setupMissing: [], setupComplete: true }));
    const toggle = await screen.findByRole('switch', { name: 'Hourly security setup reminders' });
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(security.cancel).toHaveBeenCalledWith('f'));
    expect(screen.getByRole('switch', { name: 'Hourly security setup reminders' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('greys reminders out for good once they are off after setup', async () => {
    open(profile({ setupMissing: [], setupComplete: true, remindersEnabled: false }));
    expect(await screen.findByText('Setup is complete and reminders are off.')).toBeVisible();
    const toggle = screen.getByRole('switch', { name: 'Hourly security setup reminders' });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  it('lets a person switch the second factor off per method, and locks the switches when the workspace requires it', async () => {
    const { user, security } = open(profile());
    await user.click(await screen.findByRole('button', { name: '2FA' }));
    const passkeySwitch = await screen.findByRole('switch', {
      name: 'Second factor after email code sign-in',
    });
    await waitFor(() => expect(passkeySwitch).toBeEnabled());
    await user.click(passkeySwitch);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() =>
      expect(security.begin).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'preferences',
          secondFactorEmail: false,
          secondFactorPassword: true,
          secondFactorPasskey: true,
        }),
        expect.anything(),
      ),
    );
  });

  it('shows the switches as locked when the workspace requires a second factor', async () => {
    const { user } = open(profile({ secondFactorLocked: true }));
    await user.click(await screen.findByRole('button', { name: '2FA' }));
    expect(
      await screen.findByText(/Your workspace requires a second factor for every method/),
    ).toBeVisible();
    expect(
      screen.getByRole('switch', { name: 'Second factor after password sign-in' }),
    ).toBeDisabled();
  });

  it('offers a password change with the old password or an email code', async () => {
    const { user, security } = open(profile({ emailAvailable: true }));
    await user.click(await screen.findByRole('button', { name: 'Sign-in' }));
    expect(await screen.findByRole('button', { name: 'Forgot it? Email me a code' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Forgot it? Email me a code' }));
    await waitFor(() =>
      expect(security.begin).toHaveBeenCalledWith(
        { action: 'password-by-email' },
        expect.anything(),
      ),
    );
  });
});

describe('Reminder timing', () => {
  it('shows at most once an hour', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    try {
      const { useSecurityReminder } = await import('../src/features/security/useSecurityReminder');
      const services = createUiServices('USER');
      Object.assign(services, { security: { profile: vi.fn(async () => profile()) } });
      const { SessionProvider } = await import('../src/features/auth/SessionProvider');
      const { ServicesProvider } = await import('../src/services/ServicesProvider');
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={new QueryClient()}>
          <ServicesProvider services={services}>
            <SessionProvider>{children}</SessionProvider>
          </ServicesProvider>
        </QueryClientProvider>
      );
      const { result } = renderHook(() => useSecurityReminder(), { wrapper });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(result.current.attention).toBe(true);
      expect(result.current.due).toBe(true);
      act(() => result.current.dismiss());
      expect(result.current.due).toBe(false);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30 * 60_000);
      });
      expect(result.current.due).toBe(false);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(31 * 60_000);
      });
      expect(result.current.due).toBe(true);
      expect(result.current.attention).toBe(true);
    } finally {
      vi.useRealTimers();
      window.localStorage.clear();
    }
  });
});
