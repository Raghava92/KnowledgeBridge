import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ModernSignIn } from '../src/features/auth/ModernSignIn';
import type { SecurityService } from '../src/services/securityService';

vi.mock('../src/features/auth/SessionProvider', () => ({
  useSession: () => ({ confirmServerSession: vi.fn(async () => undefined) }),
}));

describe('Sign-in method', () => {
  it('offers the methods as buttons, not a drop-down, and shows the password field only for Password', async () => {
    const service = {
      publicConfiguration: vi.fn(async () => ({ methods: ['email-code', 'password', 'passkey'] })),
    } as unknown as SecurityService;
    render(<ModernSignIn service={service} />);
    const group = await screen.findByRole('radiogroup', { name: 'Sign-in method' });
    const radios = Array.from(group.querySelectorAll('[role=radio]')).map(
      (node) => node.textContent,
    );
    expect(radios).toEqual(['Email code', 'Password', 'Passkey']);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Email code' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.queryByLabelText('Password')).toBeNull();

    await userEvent.click(screen.getByRole('radio', { name: 'Password' }));
    expect(screen.getByRole('radio', { name: 'Password' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('Password')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();

    await userEvent.click(screen.getByRole('radio', { name: 'Passkey' }));
    expect(screen.getByRole('button', { name: 'Use a passkey' })).toBeVisible();
  });
});
