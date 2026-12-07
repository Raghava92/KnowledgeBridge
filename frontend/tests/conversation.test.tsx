import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { queryInputSchema } from '../src/domain/knowledge';
import {
  chooseQueryMode,
  createUiServices,
  documentFixture,
  prepareWorkspace,
  renderWorkspace,
} from './workspace-fixtures';
beforeEach(prepareWorkspace);
describe('Conversation follow-ups', () => {
  it('keeps an earlier search response through another same-owner upload, index job and unrelated Trash move', async () => {
    const services = createUiServices('ADMIN');
    const files = services.files;
    if (!files?.saveWorkspace) throw new Error('File save adapter required');
    let added = false;
    const newSource = {
      ...documentFixture,
      id: 'new-source',
      title: 'Skin care',
      fileName: 'skin-care.txt',
      type: 'text' as const,
    };
    services.knowledge.list = async () =>
      added ? [documentFixture, newSource] : [documentFixture];
    const save = vi.spyOn(files, 'saveWorkspace').mockImplementation(async () => {
      added = true;
      return newSource;
    });
    const query = vi.spyOn(services.knowledge, 'query');
    const sync = vi.fn(async () => {});
    services.knowledge.indexStatus = async () => ({ enabled: true, jobs: [] });
    services.knowledge.syncIndex = sync;
    if (!services.trash) throw new Error('Trash adapter required');
    const move = vi.spyOn(services.trash, 'move').mockImplementation(async () => {
      added = false;
    });
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'PostgreSQL decision');
    await chooseQueryMode(user, 'Search');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    await user.click(screen.getByRole('link', { name: 'Knowledge' }));
    await user.click(await screen.findByRole('link', { name: 'Add knowledge' }));
    await user.upload(
      await screen.findByLabelText('Upload document'),
      new File(['Skin care facts.'], 'skin-care.txt', { type: 'text/plain' }),
    );
    await user.click(screen.getByRole('button', { name: 'Add knowledge' }));
    await screen.findByRole('link', { name: 'Skin care' });
    expect(save).toHaveBeenCalledTimes(1);
    // Saving returns to the list with a notice; wait for that, so the click does not land on a page being replaced.
    await screen.findByText(/Knowledge added\./);
    await user.click(screen.getByRole('button', { name: 'Process pending index jobs' }));
    await waitFor(() => expect(sync).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole('button', { name: 'Actions for Skin care' }));
    await user.click(screen.getByRole('menuitem', { name: 'Move to Trash' }));
    await user.click(await screen.findByRole('button', { name: 'Move to Trash' }));
    await screen.findByText('Knowledge moved to Trash.');
    expect(move).toHaveBeenCalledWith('new-source');
    await user.click(screen.getByRole('link', { name: 'Collections' }));
    await user.click(
      await screen.findByRole('link', { name: /PostgreSQL decision.*Continue chat/ }),
    );
    expect(await screen.findByRole('heading', { name: 'Ranked sources' })).toBeVisible();
    expect(
      screen.queryByText('Knowledge changed. Ask again to retrieve current evidence.'),
    ).not.toBeInTheDocument();
    expect(query).toHaveBeenCalledTimes(1);
  }, 20000);
  it('keeps earlier responses and carries user-question context across source navigation', async () => {
    const services = createUiServices();
    const query = vi.spyOn(services.knowledge, 'query');
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'PostgreSQL decision');
    await chooseQueryMode(user, 'Search');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    await user.type(screen.getByLabelText('Your question'), 'Who approved it?');
    const scroller = document.getElementById('main-content');
    if (!scroller) throw new Error('The workspace must own a content scroll area.');
    scroller.scrollTop = 37;
    fireEvent.scroll(scroller);
    await user.click(screen.getByRole('link', { name: 'Migration decision' }));
    await screen.findByRole('heading', { name: 'Migration decision' });
    await user.click(screen.getByRole('link', { name: '← Back to conversation' }));
    expect(await screen.findByLabelText('Your question')).toHaveValue('Who approved it?');
    await waitFor(() => expect(scroller.scrollTop).toBe(37));
    expect(query).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await waitFor(() =>
      expect(screen.getAllByRole('heading', { name: 'Ranked sources' })).toHaveLength(2),
    );
    expect(query.mock.calls[1]?.[0]).toMatchObject({
      question: 'Who approved it?',
      previousQuestions: ['PostgreSQL decision'],
      conversationId: query.mock.calls[0]?.[0].conversationId,
    });
  });
  it('groups follow-ups into one history item and resumes it without running another query', async () => {
    const services = createUiServices();
    const query = vi.spyOn(services.knowledge, 'query');
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'PostgreSQL decision');
    await chooseQueryMode(user, 'Search');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    await user.type(screen.getByLabelText('Your question'), 'Who approved it?');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await waitFor(() =>
      expect(screen.getAllByRole('heading', { name: 'Ranked sources' })).toHaveLength(2),
    );
    await user.click(screen.getByRole('link', { name: 'Collections' }));
    const chats = await screen.findAllByRole('link', { name: /Continue chat/ });
    expect(chats).toHaveLength(1);
    expect(chats[0]).toHaveTextContent('2 questions');
    await user.click(chats[0]!);
    await waitFor(() =>
      expect(screen.getAllByRole('heading', { name: 'Ranked sources' })).toHaveLength(2),
    );
    expect(query).toHaveBeenCalledTimes(2);
    await user.type(screen.getByLabelText('Your question'), 'What happened next?');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await waitFor(() => expect(query).toHaveBeenCalledTimes(3));
    expect(query.mock.calls[2]?.[0]).toMatchObject({
      previousQuestions: ['PostgreSQL decision', 'Who approved it?'],
      conversationId: query.mock.calls[0]?.[0].conversationId,
    });
  });
  it('starts a fresh chat from the sidebar and keeps the old chat in History', async () => {
    const { user } = renderWorkspace(createUiServices('ADMIN'));
    await user.type(await screen.findByLabelText('Your question'), 'Saved question');
    await chooseQueryMode(user, 'Search');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    await user.click(screen.getByRole('link', { name: 'New Chat' }));
    await waitFor(() => expect(screen.getByLabelText('Your question')).toHaveValue(''));
    expect(screen.queryByRole('heading', { name: 'Ranked sources' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New conversation' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Collections' }));
    expect(
      await screen.findByRole('link', { name: /Saved question.*Continue chat/ }),
    ).toBeVisible();
  });
  it('validates the bounded context contract and excludes client-supplied answers', () => {
    const input = {
      question: 'Who approved it?',
      mode: 'search',
      conversationId: '11111111-1111-4111-8111-111111111111',
      previousQuestions: ['PostgreSQL decision'],
      answer: 'Untrusted answer',
    };
    expect(queryInputSchema.parse(input)).not.toHaveProperty('answer');
    expect(
      queryInputSchema.safeParse({ ...input, previousQuestions: Array(21).fill('Prior question') })
        .success,
    ).toBe(false);
    expect(
      queryInputSchema.safeParse({ ...input, conversationId: '../another-user' }).success,
    ).toBe(false);
  });
});
