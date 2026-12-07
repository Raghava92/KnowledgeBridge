import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { PersonalizationProvider, usePersonalization } from '../src/app/PersonalizationProvider';
import { QueryHistoryProvider, useQueryHistory } from '../src/features/ask/QueryHistory';

const storageKey = (id: string) => 'knowledgebridge.personalization.v1.' + encodeURIComponent(id);
beforeEach(() => {
  localStorage.removeItem(storageKey('preferences-a'));
  localStorage.removeItem(storageKey('preferences-b'));
  localStorage.removeItem('knowledgebridge.entity-search');
});
function Controls() {
  const { defaults, update, error } = usePersonalization();
  const { conversation, startNew } = useQueryHistory();
  return (
    <>
      <output aria-label="Defaults">{JSON.stringify(defaults)}</output>
      <output aria-label="Draft">{JSON.stringify(conversation.draft)}</output>
      <p role="status">{error}</p>
      <button
        onClick={() =>
          update({
            mode: 'search',
            modelId: 'approved-model',
            tone: 'professional',
            entitySearch: false,
          })
        }
      >
        Change defaults
      </button>
      <button onClick={startNew}>Start new chat</button>
    </>
  );
}
function Workspace({ id }: { id: string }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <PersonalizationProvider userId={id}>
        <QueryHistoryProvider>
          <Controls />
        </QueryHistoryProvider>
      </PersonalizationProvider>
    </QueryClientProvider>
  );
}
describe('account personalization', () => {
  it('imports the old entity preference only when the account profile has no entity default', () => {
    localStorage.setItem('knowledgebridge.entity-search', 'false');
    localStorage.setItem(
      storageKey('preferences-a'),
      JSON.stringify({ mode: 'search', modelId: null, tone: 'balanced' }),
    );
    const view = render(<Workspace id="preferences-a" />);
    expect(screen.getByLabelText('Draft')).toHaveTextContent('"entitySearch":false');
    view.unmount();
    localStorage.setItem(
      storageKey('preferences-a'),
      JSON.stringify({ mode: 'search', modelId: null, tone: 'balanced', entitySearch: true }),
    );
    render(<Workspace id="preferences-a" />);
    expect(screen.getByLabelText('Draft')).toHaveTextContent('"entitySearch":true');
  });
  it('applies changes only to new chats and reloads nonsensitive defaults for the same account', async () => {
    const user = userEvent.setup();
    const view = render(<Workspace id="preferences-a" />);
    await user.click(screen.getByRole('button', { name: 'Change defaults' }));
    expect(screen.getByLabelText('Draft')).toHaveTextContent('"mode":"synthesis"');
    expect(screen.getByLabelText('Draft')).toHaveTextContent('"tone":"balanced"');
    expect(screen.getByLabelText('Draft')).toHaveTextContent('"entitySearch":true');
    await user.click(screen.getByRole('button', { name: 'Start new chat' }));
    expect(screen.getByLabelText('Draft')).toHaveTextContent('"mode":"search"');
    expect(screen.getByLabelText('Draft')).toHaveTextContent('"modelId":"approved-model"');
    expect(screen.getByLabelText('Draft')).toHaveTextContent('"tone":"professional"');
    expect(screen.getByLabelText('Draft')).toHaveTextContent('"entitySearch":false');
    view.unmount();
    render(<Workspace id="preferences-a" />);
    expect(screen.getByLabelText('Draft')).toHaveTextContent('"tone":"professional"');
    expect(screen.getByLabelText('Draft')).toHaveTextContent('"entitySearch":false');
    expect(JSON.parse(localStorage.getItem(storageKey('preferences-a')) ?? '{}')).toEqual({
      mode: 'search',
      modelId: 'approved-model',
      tone: 'professional',
      entitySearch: false,
      deepThinking: false,
      regex: true,
      ocr: true,
    });
  });

  it('resets in-memory context on account switch and discloses invalid persisted data', async () => {
    const user = userEvent.setup();
    const view = render(<Workspace id="preferences-a" />);
    await user.click(screen.getByRole('button', { name: 'Change defaults' }));
    view.rerender(<Workspace id="preferences-b" />);
    expect(screen.getByLabelText('Defaults')).toHaveTextContent('"tone":"balanced"');
    expect(screen.getByLabelText('Defaults')).toHaveTextContent('"modelId":null');
    view.unmount();
    localStorage.setItem(storageKey('preferences-b'), '{"tone":"unknown"}');
    render(<Workspace id="preferences-b" />);
    expect(
      screen.getByText('Saved defaults were invalid. Choose your defaults again.'),
    ).toBeVisible();
    expect(screen.getByLabelText('Draft')).toHaveTextContent('"mode":"synthesis"');
  });
});
