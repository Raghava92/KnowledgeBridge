import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { ServicesProvider } from '../src/services/ServicesProvider';
import { SessionProvider } from '../src/features/auth/SessionProvider';
import { RequireSession } from '../src/features/auth/RequireSession';
import { PersonalizationProvider } from '../src/app/PersonalizationProvider';
import { QueryHistoryProvider } from '../src/features/ask/QueryHistory';
import { KnowledgePage } from '../src/features/knowledge/KnowledgePage';
import { ServiceError } from '../src/services/errors';
import type { ServiceErrorCode } from '../src/services/errors';
import {
  createUiServices,
  documentFixture,
  prepareWorkspace,
  renderWorkspace,
} from './workspace-fixtures';

beforeEach(prepareWorkspace);

it('shows one page of the roster at a time, with arrows, and search looks past the page', async () => {
  const services = createUiServices('ADMIN');
  vi.spyOn(services.knowledge, 'list').mockResolvedValue(
    Array.from({ length: 75 }, (_, index) => ({
      ...documentFixture,
      id: `source-${index}`,
      title: `Decision ${index}`,
    })),
  );
  const { user } = renderWorkspace(services, '/knowledge');
  const table = await screen.findByRole('table', { name: 'Knowledge items and ingestion status' });
  // 25 rows per page plus the header row.
  expect(within(table).getAllByRole('row')).toHaveLength(26);
  expect(screen.getByText('1–25 of 75')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  expect(screen.queryByRole('link', { name: 'Decision 74' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Next page' }));
  expect(screen.getByText('26–50 of 75')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Decision 26' })).toBeVisible();
  await user.type(screen.getByRole('searchbox', { name: 'Find knowledge' }), 'Decision 74');
  await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(2));
  expect(screen.getByRole('link', { name: 'Decision 74' })).toBeVisible();
}, 15000);

it.each<ServiceErrorCode>([
  'network',
  'timeout',
  'server',
  'unavailable',
  'forbidden',
  'unauthenticated',
  'invalid-response',
])('handles a %s refresh without exposing unauthorized cached data', async (code) => {
  const services = createUiServices('ADMIN');
  services.knowledge.setLocked = async () => {};
  const list = vi.spyOn(services.knowledge, 'list').mockResolvedValue([documentFixture]);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(['session'], { id: 'test-user', name: 'Test account', role: 'ADMIN' });
  const view = render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <SessionProvider>
          <PersonalizationProvider userId="test-user">
            <QueryHistoryProvider>
              <MemoryRouter initialEntries={['/knowledge']}>
                <Routes>
                  <Route element={<RequireSession admin />}>
                    <Route path="/knowledge" element={<KnowledgePage />} />
                  </Route>
                  <Route path="/login" element={<p>Sign in again</p>} />
                </Routes>
              </MemoryRouter>
            </QueryHistoryProvider>
          </PersonalizationProvider>
        </SessionProvider>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole('link', { name: 'Migration decision' });
  list.mockRejectedValue(new ServiceError(code));
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['knowledge', 'test-user', 'list'] });
  });
  const recoverable = ['network', 'timeout', 'server', 'unavailable'].includes(code);
  if (recoverable) {
    expect(screen.getByRole('link', { name: 'Migration decision' })).toBeVisible();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Actions for Migration decision' })).toBeDisabled(),
    );
    list.mockResolvedValue([documentFixture]);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Actions for Migration decision' })).toBeEnabled(),
    );
  } else {
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: 'Migration decision' })).not.toBeInTheDocument(),
    );
    expect(
      screen.queryByRole('table', { name: 'Knowledge items and ingestion status' }),
    ).not.toBeInTheDocument();
  }
  view.unmount();
  client.clear();
});
