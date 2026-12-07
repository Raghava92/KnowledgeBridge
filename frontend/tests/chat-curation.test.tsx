import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import type { QueryResult } from '../src/domain/knowledge';
import {
  chooseQueryMode,
  chooseQueryModel,
  createUiServices,
  prepareWorkspace,
  renderWorkspace,
  answerFixture,
  sourceFixture,
} from './workspace-fixtures';
import { emptyConversation } from '../src/features/ask/QueryHistory';
import { conversationSections } from '../src/features/ask/ChatExport';
beforeEach(prepareWorkspace);
describe('Chat curation', () => {
  it('offers one conversation export for AI answers while retaining citations and copy actions', async () => {
    const services = createUiServices();
    vi.spyOn(services.knowledge, 'query').mockResolvedValue(answerFixture);
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'Migration decision');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Citations' });
    expect(screen.getAllByLabelText('Export formats', { selector: 'summary' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Copy with sources' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copy without sources' })).toBeVisible();
  });
  it('keeps chat and selected-history exports without a sharing action', async () => {
    const { user } = renderWorkspace(createUiServices());
    await user.type(await screen.findByLabelText('Your question'), 'Migration decision');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    expect(screen.queryByRole('button', { name: /share/i })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Export formats', { selector: 'summary' })).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Collections' }));
    expect(await screen.findByLabelText('Export formats', { selector: 'summary' })).toBeVisible(); // export is offered before anything is selected
    await user.click(
      await screen.findByRole('checkbox', { name: 'Select chat: Migration decision' }),
    );
    expect(screen.queryByRole('button', { name: /share/i })).not.toBeInTheDocument();
    const exportFormats = screen.getByLabelText('Export formats', { selector: 'summary' });
    await user.click(exportFormats);
    for (const format of ['MD', 'CSV', 'TXT', 'PDF', 'DOCX'])
      expect(screen.getByRole('button', { name: format })).toBeVisible();
  });

  it.each(['search', 'synthesis'] as const)(
    'resends edited %s questions and undoes edits/deletions',
    async (mode) => {
      if (answerFixture.kind !== 'answer') throw new Error('Expected answer fixture.');
      const services = createUiServices();
      services.models = {
        list: async () => [{ id: 'local-test', name: 'Local test', hosting: 'local' }],
      };
      const initial: QueryResult =
        mode === 'search' ? { kind: 'search', sources: [sourceFixture] } : answerFixture;
      const fresh: QueryResult =
        mode === 'search'
          ? {
              kind: 'search',
              sources: [{ ...sourceFixture, snippet: 'Fresh retrieved response.' }],
            }
          : { ...answerFixture, answer: 'Fresh retrieved response.' };
      const heading = mode === 'search' ? 'Ranked sources' : 'Citations';
      const originalText = mode === 'search' ? sourceFixture.snippet : answerFixture.answer;
      const query = vi
        .spyOn(services.knowledge, 'query')
        .mockResolvedValueOnce(initial)
        .mockResolvedValue(fresh);
      const { user } = renderWorkspace(services);
      await user.type(await screen.findByLabelText('Your question'), 'PostgreSQL');
      await chooseQueryMode(user, mode === 'search' ? 'Search' : 'AI');
      if (mode === 'synthesis') {
        await chooseQueryModel(user, /Local test.*Local/);
      }
      await user.click(screen.getByRole('button', { name: 'Submit question' }));
      await screen.findByRole('heading', { name: heading });
      expect(screen.queryByRole('button', { name: 'Edit response' })).not.toBeInTheDocument();
      const original = query.mock.calls[0]?.[0];
      await user.type(screen.getByLabelText('Your question'), 'Keep this draft');
      await chooseQueryMode(user, mode === 'search' ? 'AI' : 'Search');
      await user.click(screen.getByRole('button', { name: 'Edit question' }));
      const editor = screen.getByLabelText('Edit question for this chat');
      await user.clear(editor);
      await user.type(editor, 'Database decision');
      await user.click(screen.getByRole('button', { name: 'Save & resend' }));
      expect(await screen.findByText('Fresh retrieved response.')).toBeVisible();
      expect(query).toHaveBeenCalledTimes(2);
      expect(query.mock.calls[1]?.[0]).toEqual({
        ...original,
        question: 'Database decision',
        previousQuestions: [],
      });
      expect(screen.getByLabelText('Your question')).toHaveValue('Keep this draft');
      await user.click(screen.getByRole('button', { name: 'Undo edit' }));
      expect(await screen.findByText(originalText)).toBeVisible();
      expect(screen.queryByText('Fresh retrieved response.')).not.toBeInTheDocument();
      expect(query).toHaveBeenCalledTimes(2);
      await user.click(screen.getByRole('button', { name: 'Delete response' }));
      await user.click(
        within(screen.getByRole('group', { name: 'Delete' })).getByRole('button', {
          name: 'Delete',
        }),
      );
      expect(screen.queryByRole('heading', { name: heading })).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Undo response delete' }));
      expect(screen.getByRole('heading', { name: heading })).toBeVisible();
      await user.click(screen.getByRole('button', { name: 'Delete question & response' }));
      await user.click(
        within(screen.getByRole('group', { name: 'Delete' })).getByRole('button', {
          name: 'Delete',
        }),
      );
      expect(screen.queryByRole('heading', { name: heading })).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Undo delete' }));
      expect(screen.getByRole('heading', { name: heading })).toBeVisible();
    },
  );
  it('copies response text separately from evidence and exposes icon tooltips', async () => {
    const services = createUiServices();
    services.knowledge.query = async () => answerFixture;
    const { user } = renderWorkspace(services);
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await user.type(await screen.findByLabelText('Your question'), 'PostgreSQL');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Citations' });
    for (const name of [
      'Copy question',
      'Copy with sources',
      'Copy without sources',
      'Edit question',
      'Exclude from export',
      'Delete question & response',
      'Delete response',
    ]) {
      const button = screen.getByRole('button', { name });
      expect(button).toHaveAttribute('data-tooltip', name);
      expect(button.textContent).toBe('');
    }
    await user.click(screen.getByRole('button', { name: 'Copy without sources' }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('PostgreSQL was approved.'));
    await user.click(screen.getByRole('button', { name: 'Copy with sources' }));
    await waitFor(() =>
      expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('/sources/test-source')),
    );
    await user.click(screen.getByRole('button', { name: 'Copy question' }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('PostgreSQL'));
    await user.click(screen.getByRole('button', { name: 'Exclude from export' }));
    expect(screen.getByRole('button', { name: 'Include in export' })).toHaveAttribute(
      'data-tooltip',
      'Include in export',
    );
    writeText.mockRejectedValueOnce(new Error('Denied'));
    await user.click(screen.getByRole('button', { name: 'Copy without sources' }));
    expect(await screen.findByLabelText('Copy without sources text')).toHaveValue(
      'PostgreSQL was approved.',
    );
    writeText.mockRestore();
  });
  it('can undo an edit while retrieval is pending without accepting its late response', async () => {
    const services = createUiServices();
    let resolveEdit: ((value: QueryResult) => void) | undefined;
    const query = vi
      .spyOn(services.knowledge, 'query')
      .mockResolvedValueOnce(answerFixture)
      .mockImplementationOnce(
        () =>
          new Promise<QueryResult>((resolve) => {
            resolveEdit = resolve;
          }),
      );
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'Original question');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Citations' });
    await user.click(screen.getByRole('button', { name: 'Edit question' }));
    const editor = screen.getByLabelText('Edit question for this chat');
    await user.clear(editor);
    await user.type(editor, 'Pending edit');
    await user.click(screen.getByRole('button', { name: 'Save & resend' }));
    await screen.findByText('Retrieving supporting sources…');
    await user.click(screen.getByRole('button', { name: 'Undo edit' }));
    expect(await screen.findByText('PostgreSQL was approved.')).toBeVisible();
    expect(query.mock.calls[1]?.[1]?.aborted).toBe(true);
    if (!resolveEdit) throw new Error('Edited query did not start.');
    const resolve = resolveEdit;
    await act(async () => {
      resolve({ kind: 'gap', message: 'Late response', sources: [] });
    });
    expect(screen.queryByText('Late response')).not.toBeInTheDocument();
    expect(query).toHaveBeenCalledTimes(2);
  });
  it('exports submitted edits with evidence and omits old revisions/excluded/deleted responses', () => {
    const input = { question: 'Original question', mode: 'synthesis' as const };
    const chat = {
      ...emptyConversation(),
      turns: [
        {
          id: 'kept',
          input: { ...input, question: 'Curated question' },
          response: answerFixture,
          revisions: [
            {
              id: 'previous',
              input,
              response: { kind: 'gap' as const, message: 'Old revision secret', sources: [] },
            },
          ],
        },
        {
          id: 'excluded',
          input: { ...input, question: 'Excluded secret' },
          response: answerFixture,
          excludedFromExport: true,
        },
        {
          id: 'deleted',
          input: { ...input, question: 'Deleted secret' },
          response: answerFixture,
          deleted: true,
        },
        {
          id: 'removed-response',
          input: { ...input, question: 'Kept question' },
          response: { kind: 'gap' as const, message: 'Removed secret', sources: [] },
          responseDeleted: true,
        },
      ],
    };
    const text = JSON.stringify(conversationSections([chat], 'https://workspace.example'));
    expect(text).toContain('Curated question');
    expect(text).toContain('PostgreSQL was approved.');
    expect(text).toContain('/sources/test-source');
    expect(text).toContain('Question edited and resubmitted.');
    for (const secret of [
      'Excluded secret',
      'Deleted secret',
      'Removed secret',
      'Old revision secret',
    ])
      expect(text).not.toContain(secret);
  });
});
