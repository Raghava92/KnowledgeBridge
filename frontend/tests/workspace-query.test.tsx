import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import type { QueryResult } from '../src/domain/knowledge';
import { ServiceError } from '../src/services/errors';
import {
  answerFixture,
  chooseQueryMode,
  chooseQueryModel,
  openQuerySettings,
  createUiServices,
  prepareWorkspace,
  renderWorkspace,
  sourceFixture,
} from './workspace-fixtures';

beforeEach(prepareWorkspace);

describe('Ask and session behavior', () => {
  it('keeps the send glow mounted in opening and follow-up composers and after New Chat', async () => {
    const services = createUiServices();
    services.knowledge.query = async () => answerFixture;
    const { user, container } = renderWorkspace(services);
    const question = await screen.findByLabelText('Your question');
    expect(container.querySelector('.query-composer .composer-send-glow')).not.toBeNull();
    await user.click(question);
    expect(question).toHaveAttribute('data-focus-origin', 'pointer');
    await user.tab();
    expect(question).not.toHaveAttribute('data-focus-origin');
    await user.type(question, 'Who approved it?');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Citations' });
    expect(container.querySelector('.query-composer .composer-send-glow')).not.toBeNull();
    await user.click(screen.getByRole('link', { name: 'New Chat' }));
    expect(container.querySelector('.query-composer .composer-send-glow')).not.toBeNull();
  });
  it('submits a fresh AI chat through the existing service with workspace-default model selection', async () => {
    const services = createUiServices();
    const query = vi.spyOn(services.knowledge, 'query').mockResolvedValue(answerFixture);
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'Who approved it?');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Citations' });
    expect(query.mock.calls[0]?.[0]).toMatchObject({
      mode: 'synthesis',
      question: 'Who approved it?',
    });
    expect(query.mock.calls[0]?.[0]).not.toHaveProperty('modelId');
  });
  it('starts in AI with a left dropdown and resets only fresh chats to AI', async () => {
    const services = createUiServices();
    const query = vi.spyOn(services.knowledge, 'query');
    const { user } = renderWorkspace(services);
    const question = await screen.findByLabelText('Your question');
    const selector = screen.getByRole('button', { name: 'Query settings' });
    expect(selector).toHaveTextContent('AI');
    expect(selector.closest('.query-composer')).not.toBeNull();
    expect(selector.closest('form')).not.toBeNull();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    await openQuerySettings(user);
    expect(screen.getByRole('group', { name: 'Models' }).closest('.query-composer')).not.toBeNull();
    await user.keyboard('{Escape}');
    await user.type(question, 'Saved search');
    await chooseQueryMode(user, 'Search');
    expect(query).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    expect(query.mock.calls[0]?.[0]).toMatchObject({ mode: 'search' });
    await user.click(screen.getByRole('link', { name: 'New Chat' }));
    expect(screen.getByRole('button', { name: 'Query settings' })).toHaveTextContent('AI');
    expect(screen.getByLabelText('Your question')).toHaveValue('');
    await user.click(screen.getByRole('link', { name: 'Collections' }));
    await user.click(await screen.findByRole('link', { name: /Saved search.*Continue chat/ }));
    expect(await screen.findByRole('button', { name: 'Query settings' })).toHaveTextContent(
      'Search',
    );
    expect(query).toHaveBeenCalledTimes(1);
  });
  it('reports a failed session read and retries safely', async () => {
    const services = createUiServices(null);
    const error = new ServiceError('network');
    vi.spyOn(services.session, 'getSession').mockRejectedValueOnce(error).mockResolvedValue(null);
    const { user } = renderWorkspace(services, '/login');
    expect(await screen.findByText(error.message)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('heading', { name: 'Welcome to KnowledgeBridge' }),
    ).toBeVisible();
  });

  it('rejects an empty question without calling the service', async () => {
    const services = createUiServices();
    const query = vi.spyOn(services.knowledge, 'query');
    const { user } = renderWorkspace(services);
    await user.click(await screen.findByRole('button', { name: 'Submit question' }));
    expect(screen.getByRole('button', { name: 'Submit question' })).toBeDisabled();
    expect(query).not.toHaveBeenCalled();
  });

  it('shows ranked search, synthesis citations, verification warning, and original source', async () => {
    const services = createUiServices();
    services.mode = 'backend';
    vi.spyOn(services.knowledge, 'query')
      .mockResolvedValueOnce({ kind: 'search', sources: [sourceFixture] })
      .mockResolvedValueOnce(answerFixture);
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'PostgreSQL');
    await chooseQueryMode(user, 'Search');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    expect(await screen.findByRole('heading', { name: 'Ranked sources' })).toBeVisible();
    await chooseQueryMode(user, 'AI');
    await user.type(screen.getByLabelText('Your question'), 'Who approved it?');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    expect(await screen.findByText(/sources? cited/)).toBeVisible();
    expect(screen.getByText(/Verify the original sources before/)).toBeVisible();
    await user.click(screen.getByText('1. Migration decision', { exact: true }));
    await user.click(await screen.findByRole('link', { name: 'Open full source' }));
    expect(await screen.findByRole('heading', { name: 'Migration decision' })).toBeVisible();
    expect(screen.getByText('Avery Chen approved PostgreSQL.', { exact: true })).toBeVisible();
  });

  it('separates an honest gap from partial matches', async () => {
    const services = createUiServices();
    vi.spyOn(services.knowledge, 'query').mockResolvedValue({
      kind: 'gap',
      message: 'Insufficient evidence.',
      sources: [sourceFixture],
    });
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'Unknown strategy');
    await chooseQueryMode(user, 'AI');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    expect(await screen.findByText('Insufficient evidence.')).toBeVisible();
    expect(screen.queryByRole('heading', { name: /Partial matches/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Citations' })).not.toBeInTheDocument();
  });

  it('shows empty search results without a fabricated answer', async () => {
    const services = createUiServices();
    vi.spyOn(services.knowledge, 'query').mockResolvedValue({ kind: 'search', sources: [] });
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'No matches');
    await chooseQueryMode(user, 'Search');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    expect(await screen.findByText(/No matching sources/)).toBeVisible();
  });

  it('switches dropdown modes without submitting or losing the draft', async () => {
    const services = createUiServices();
    const query = vi.spyOn(services.knowledge, 'query');
    const { user } = renderWorkspace(services);
    const question = await screen.findByLabelText('Your question');
    await user.type(question, 'Keep this draft');
    for (const name of ['AI', 'Search', 'AI', 'Search'] as const) {
      await chooseQueryMode(user, name);
      const target = screen.getByRole('button', { name: 'Query settings' });
      expect(target).toHaveTextContent(name);
      expect(target).toHaveFocus();
      expect(question).toHaveValue('Keep this draft');
      expect(query).not.toHaveBeenCalled();
    }
  });

  it('supports the configured Ctrl+Enter send shortcut and Enter for newline', async () => {
    localStorage.setItem(
      'knowledgebridge.appearance.v1.test-user',
      JSON.stringify({ sendKey: 'ctrl-enter' }),
    );
    const services = createUiServices();
    const query = vi.spyOn(services.knowledge, 'query');
    const { user } = renderWorkspace(services);
    const question = await screen.findByLabelText('Your question');
    await chooseQueryMode(user, 'Search');
    await user.type(question, 'First line{Enter}Second line');
    expect(question).toHaveValue('First line\nSecond line');
    expect(query).not.toHaveBeenCalled();
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(await screen.findByRole('heading', { name: 'Ranked sources' })).toBeVisible();
    expect(query.mock.calls[0]?.[0]).toMatchObject({
      question: 'First line\nSecond line',
      mode: 'search',
      conversationId: expect.any(String),
      previousQuestions: [],
    });
  });

  it('supports Enter to send, Ctrl+Enter for a new line and Shift+Enter to split a new question at the cursor', async () => {
    const services = createUiServices();
    const query = vi.spyOn(services.knowledge, 'query');
    const { user } = renderWorkspace(services);
    await user.click(await screen.findByRole('link', { name: 'Settings' }));
    await user.click(await screen.findByRole('button', { name: 'Preferences' }));
    await user.click(screen.getByRole('combobox', { name: 'Send query with' }));
    await user.click(screen.getByRole('option', { name: 'Enter (default)' }));
    await user.click(screen.getByRole('link', { name: 'New Chat' }));
    const question = screen.getByLabelText('Your question');
    await chooseQueryMode(user, 'Search');
    await user.type(question, 'First question');
    await user.keyboard('{Control>}{Enter}{/Control}more detail Second question');
    expect(question).toHaveValue('First question\nmore detail Second question');
    (question as HTMLTextAreaElement).setSelectionRange(26, 26);
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    expect(question).toHaveValue('1. First question\nmore detail\n2. Second question');
    expect((question as HTMLTextAreaElement).selectionStart).toBe(33);
    expect(query).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(query).toHaveBeenCalledTimes(2));
    expect(query.mock.calls[0]?.[0]).toMatchObject({
      question: 'First question\nmore detail',
      mode: 'search',
      previousQuestions: [],
    });
    expect(query.mock.calls[1]?.[0]).toMatchObject({ question: 'Second question', mode: 'search' });
    // one response with a section per question, and the questions shown once in the message
    // Each answer is labelled with its number and its own question.
    expect(await screen.findByRole('region', { name: /^Question 2: / })).toBeVisible();
    expect(screen.getAllByRole('region', { name: /^Question \d: / })).toHaveLength(2);
    expect(screen.getAllByText('Q2.')).toHaveLength(1);
  });

  it('preserves the draft while switching modes and sends the selected catalog model', async () => {
    const services = createUiServices();
    services.models = {
      list: async () => [{ id: 'local-test', name: 'Local test', hosting: 'local' }],
    };
    const query = vi.spyOn(services.knowledge, 'query').mockResolvedValue(answerFixture);
    const { user } = renderWorkspace(services);
    const question = await screen.findByLabelText('Your question');
    await user.type(question, 'Draft question');
    await chooseQueryMode(user, 'AI');
    expect(
      screen.getByRole('button', { name: 'Query settings' }).closest('.query-composer'),
    ).not.toBeNull();
    await openQuerySettings(user);
    expect(screen.getByRole('menu', { name: 'Query settings' }).closest('form')).not.toBeNull();
    await user.keyboard('{Escape}');
    await chooseQueryModel(user, /Local test.*Local/);
    expect(question).toHaveValue('Draft question');
    expect(query).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    expect(await screen.findByRole('heading', { name: 'Citations' })).toBeVisible();
    expect(query.mock.calls[0]?.[0]).toMatchObject({
      question: 'Draft question',
      mode: 'synthesis',
      modelId: 'local-test',
      entitySearch: true,
      conversationId: expect.any(String),
      previousQuestions: [],
    });
  });

  it('locks the composer while a request is pending', async () => {
    const services = createUiServices();
    vi.spyOn(services.knowledge, 'query').mockImplementation(
      () => new Promise<QueryResult>(() => {}),
    );
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'Pending query');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    expect(await screen.findByText('Retrieving supporting sources…')).toBeVisible();
    expect(screen.getByLabelText('Your question')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Query settings' })).toBeDisabled();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel request' })).toBeEnabled();
  });

  it.each(['network', 'timeout', 'server', 'unavailable'] as const)(
    'displays %s failure and explicitly retries',
    async (code) => {
      const services = createUiServices();
      const error = new ServiceError(code);
      vi.spyOn(services.knowledge, 'query')
        .mockRejectedValueOnce(error)
        .mockResolvedValue({ kind: 'search', sources: [sourceFixture] });
      const { user } = renderWorkspace(services);
      await user.type(await screen.findByLabelText('Your question'), 'Retry query');
      await user.click(screen.getByRole('button', { name: 'Submit question' }));
      expect(await screen.findByText(error.message)).toBeVisible();
      await user.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByRole('link', { name: 'Migration decision' })).toBeVisible();
    },
  );

  it('expires the session when a feature reports 401', async () => {
    const services = createUiServices();
    vi.spyOn(services.knowledge, 'query').mockRejectedValue(new ServiceError('unauthenticated'));
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'Session expired');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    expect(
      await screen.findByRole('heading', { name: /Ask your company knowledge/ }),
    ).toBeVisible();
    expect(screen.queryByLabelText('Your question')).not.toBeInTheDocument();
  });

  it('displays feature access denial without ending a valid session', async () => {
    const services = createUiServices();
    const error = new ServiceError('forbidden');
    vi.spyOn(services.knowledge, 'query').mockRejectedValue(error);
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'Restricted data');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    expect(await screen.findByText(error.message)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Return to Ask' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Account' })).toBeVisible();
  });

  it('reports invalid login without entering the workspace', async () => {
    const services = createUiServices(null);
    vi.spyOn(services.session, 'signIn').mockRejectedValue(
      new ServiceError('unauthenticated', 'Invalid demo credentials.'),
    );
    const { user } = renderWorkspace(services, '/login');
    await user.type(await screen.findByLabelText('Email'), 'user@example.test');
    await user.type(screen.getByLabelText('Password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Invalid demo credentials.')).toBeVisible();
    expect(screen.queryByLabelText('Your question')).not.toBeInTheDocument();
  });

  it('restricts USER navigation and denies direct admin routes', async () => {
    renderWorkspace(createUiServices(), '/knowledge');
    expect(
      await screen.findByRole('heading', { name: 'This area requires an admin.' }),
    ).toBeVisible();
    expect(screen.queryByRole('link', { name: /^Knowledge(?: Admin)?$/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /^Usage & cost(?: Admin)?$/ }),
    ).not.toBeInTheDocument();
  });

  it('returns home after acknowledged logout and leaves private pages', async () => {
    const { user } = renderWorkspace(createUiServices());
    await user.click(await screen.findByRole('link', { name: 'Account' }));
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(
      await screen.findByRole('heading', { name: /Ask your company knowledge/ }),
    ).toBeVisible();
    expect(window.location.pathname).toBe('/');
    expect(screen.queryByRole('heading', { name: 'Account' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Your question')).not.toBeInTheDocument();
  });

  it('requires login for a new private navigation after the logout home redirect', async () => {
    const { user } = renderWorkspace(createUiServices(), '/account');
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    await screen.findByRole('heading', { name: /Ask your company knowledge/ });
    act(() => {
      window.history.pushState(null, '', '/models');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByLabelText('Email')).toBeVisible();
    expect(window.location.pathname).toBe('/login');
  });

  it('waits for logout acknowledgment before returning home', async () => {
    const services = createUiServices();
    let acknowledge: () => void = () => {
      throw new Error('Logout has not started');
    };
    vi.spyOn(services.session, 'signOut').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          acknowledge = resolve;
        }),
    );
    const { user } = renderWorkspace(services, '/account');
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText('Signing out…')).toBeVisible();
    expect(
      screen.queryByRole('heading', { name: /Ask your company knowledge/ }),
    ).not.toBeInTheDocument();
    await act(async () => {
      acknowledge();
    });
    expect(
      await screen.findByRole('heading', { name: /Ask your company knowledge/ }),
    ).toBeVisible();
    expect(window.location.pathname).toBe('/');
  });

  it('shows failed logout without pretending the session ended', async () => {
    const services = createUiServices();
    const error = new ServiceError('network');
    vi.spyOn(services.session, 'signOut').mockRejectedValue(error);
    const { user } = renderWorkspace(services);
    await user.click(await screen.findByRole('link', { name: 'Account' }));
    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText(error.message)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Account' })).toBeVisible();
    expect(window.location.pathname).toBe('/account');
  });
});
