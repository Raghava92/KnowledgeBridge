import { afterEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DoNotDisturbToggle } from '../src/features/notifications/NotificationSettings';
import { showOsNotification } from '../src/features/notifications/osNotifications';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('mutes desktop notices without changing the desktop notification preference', async () => {
  localStorage.clear();
  const close = vi.fn();
  const displayed = vi.fn();
  class DesktopNotice {
    static permission = 'granted';
    constructor(title: string) {
      displayed(title);
    }
    close = close;
  }
  vi.stubGlobal('Notification', DesktopNotice);
  const user = userEvent.setup();
  const view = render(<DoNotDisturbToggle />);
  const toggle = screen.getByRole('button', { name: 'Do not disturb' });
  showOsNotification('Before', '', 'first');
  await user.click(toggle);
  expect(close).toHaveBeenCalled();
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(localStorage.getItem('kb.osNotifications')).toBeNull();
  showOsNotification('During', '', 'muted');
  expect(displayed).toHaveBeenCalledTimes(1);
  view.unmount();
  render(<DoNotDisturbToggle />);
  const reopened = screen.getByRole('button', { name: 'Do not disturb' });
  expect(reopened).toHaveAttribute('aria-pressed', 'true');
  await user.click(reopened);
  showOsNotification('After', '', 'after');
  expect(displayed).toHaveBeenLastCalledWith('After');
});

it('is available even when desktop permissions are blocked', () => {
  localStorage.clear();
  vi.stubGlobal('Notification', { permission: 'denied' });
  render(<DoNotDisturbToggle />);
  expect(screen.getByRole('button', { name: 'Do not disturb' })).toBeVisible();
});
