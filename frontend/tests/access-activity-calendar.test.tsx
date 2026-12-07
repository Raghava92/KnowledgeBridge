import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ActivityTab } from '../src/features/access/ActivityTab';

const data = vi.hoisted(() => ({ audit: vi.fn() }));
vi.mock('../src/features/access/useAccessData', () => ({
  useAccessData: () => ({ access: { audit: data.audit }, me: { id: 'admin' } }),
}));

it('filters Activity with the shared calendar and restores the full log after clearing', async () => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const previous = new Date(today);
  previous.setDate(today.getDate() - 1);
  data.audit.mockResolvedValue([
    {
      id: 'today',
      at: today.toISOString(),
      actor: 'Ada',
      action: 'group.update',
      detail: 'Updated today',
    },
    {
      id: 'old',
      at: previous.toISOString(),
      actor: 'Ada',
      action: 'group.update',
      detail: 'Updated yesterday',
    },
  ]);
  const user = userEvent.setup();
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ActivityTab />
    </QueryClientProvider>,
  );
  await screen.findByText('Updated yesterday');
  await user.click(screen.getByRole('button', { name: 'Open calendar for activity on date' }));
  const picker = screen.getByRole('dialog', { name: 'Calendar' });
  await user.click(within(picker).getByRole('button', { name: /^Today$/ }));
  expect(screen.getByText('Updated today')).toBeVisible();
  expect(screen.queryByText('Updated yesterday')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Clear date' }));
  expect(screen.getByText('Updated yesterday')).toBeVisible();
});
