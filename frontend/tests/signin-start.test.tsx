import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ModernSignIn } from '../src/features/auth/ModernSignIn';
import type { SecurityService } from '../src/services/securityService';

const confirmServerSession = vi.fn(async () => undefined);
vi.mock('../src/features/auth/SessionProvider', () => ({
  useSession: () => ({ confirmServerSession }),
}));

function service(start: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return {
    publicConfiguration: vi.fn(async () => ({ methods: ['password', 'email-code'] })),
    start: vi.fn(async () => ({
      firstAdmin: false,
      setupTokenRequired: false,
      signUp: false,
      demo: [],
      ...start,
    })),
    begin: vi.fn(async () => ({ step: 'complete', result: 'signed-in' })),
    ...extra,
  } as unknown as SecurityService;
}

describe('Ways into a new workspace', () => {
  it('creates the first administrator, then signs in with the same details', async () => {
    const firstAdmin = vi.fn(async () => undefined);
    const security = service({ firstAdmin: true }, { firstAdmin });
    render(<ModernSignIn service={security} />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Create the first administrator' }),
    );
    await userEvent.type(screen.getByLabelText('Work email'), 'owner@example.org');
    const typed = 'Owner-' + crypto.randomUUID();
    await userEvent.type(screen.getByLabelText('Password'), typed);
    await userEvent.type(screen.getByLabelText('Repeat the password'), typed);
    await userEvent.click(screen.getByRole('button', { name: 'Create and sign in' }));
    await waitFor(() =>
      expect(firstAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'owner@example.org' }),
      ),
    );
    await waitFor(() =>
      expect(security.begin).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'login',
          email: 'owner@example.org',
          method: 'password',
        }),
        expect.anything(),
      ),
    );
  });

  it('offers one-click demo accounts on a development server', async () => {
    const demoSignIn = vi.fn(async () => undefined);
    render(
      <ModernSignIn
        service={service(
          {
            demo: [
              { role: 'ADMIN', label: 'Demo administrator' },
              { role: 'USER', label: 'Demo user' },
            ],
          },
          { demoSignIn },
        )}
      />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in as demo user' }));
    await waitFor(() => expect(demoSignIn).toHaveBeenCalledWith('USER'));
    expect(confirmServerSession).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Sign in as demo administrator' })).toBeVisible();
  });

  it('lets people create an account with an email code when sign-up is open', async () => {
    const security = service({ signUp: true });
    render(<ModernSignIn service={security} />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'New here? Create an account' }),
    );
    await userEvent.type(screen.getByLabelText('Work email'), 'new@example.org');
    await userEvent.click(screen.getByRole('button', { name: 'Email me a code' }));
    await waitFor(() =>
      expect(security.begin).toHaveBeenCalledWith(
        { action: 'login', email: 'new@example.org', method: 'email-code' },
        expect.anything(),
      ),
    );
  });

  it('offers none of these when the server does not', async () => {
    render(<ModernSignIn service={service({})} />);
    await screen.findByRole('radiogroup', { name: 'Sign-in method' });
    expect(
      screen.queryByRole('button', { name: /first administrator|demo|Create an account/ }),
    ).toBeNull();
  });
});
