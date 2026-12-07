import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { QueryResult } from '../src/domain/knowledge';
import { createDemoLibrary } from '../src/services/libraryService';
import {
  createUiServices,
  prepareWorkspace,
  renderWorkspace,
  sourceFixture,
} from './workspace-fixtures';

beforeEach(() => {
  prepareWorkspace();
  window.localStorage.clear();
});

function services() {
  const value = createUiServices('USER');
  value.library = createDemoLibrary(() => 'test-user');
  return value;
}

async function ask(user: ReturnType<typeof renderWorkspace>['user'], question: string) {
  await user.type(await screen.findByLabelText('Your question'), question);
  await user.click(screen.getByRole('button', { name: 'Submit question' }));
  await screen.findByRole('heading', { name: 'Ranked sources' });
}

describe('Library', () => {
  it('replaces History in the sidebar with one page that has three tabs, without Sources or Collections', async () => {
    const { user } = renderWorkspace(services());
    await user.click(await screen.findByRole('link', { name: 'Collections' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Collections' })).toBeVisible();
    for (const tab of ['History', 'Notebook', 'Prompts'])
      expect(screen.getByRole('button', { name: tab })).toBeVisible();
    for (const gone of ['Sources', 'Collections'])
      expect(screen.queryByRole('button', { name: gone })).toBeNull();
    expect(screen.getByRole('button', { name: 'History' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Search history')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'History' })).toBeNull();
  });

  it('saves a question from the chat to the Notebook, opens it for notes, and removes it', async () => {
    const { user } = renderWorkspace(services());
    await ask(user, 'Migration decision');

    const toggle = await screen.findByRole('button', {
      name: 'Save question and answer to Notebook',
    });
    await user.click(toggle);
    expect(await screen.findByRole('button', { name: 'Remove from Notebook' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('link', { name: 'Collections' }));
    await user.click(await screen.findByRole('button', { name: 'Notebook' }));
    await user.click(await screen.findByRole('link', { name: 'Open: Migration decision' }));
    // The entry keeps the whole answer with its details, and has a Markdown editor for notes.
    expect(await screen.findByLabelText('Saved answer details')).toHaveTextContent(
      /AI answer|Search/,
    );
    expect(
      screen
        .getByRole('region', { name: 'Saved question and answer' })
        .querySelector('.answer-card, .search-answer-card, .gap-card'),
    ).not.toBeNull();
    expect(await screen.findByRole('textbox', { name: 'Note' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'To-do list' }));
    expect(await screen.findByRole('checkbox')).toBeVisible();
    for (const tool of [
      'Bold (Ctrl+B)',
      'Table (choose its size)',
      'Align centre',
      'Numbered list',
    ])
      expect(screen.getByRole('button', { name: tool })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Trash' }));
    await user.click(
      within(await screen.findByRole('group', { name: 'Move to Trash' })).getByRole('button', {
        name: 'Move to Trash',
      }),
    );
    // The Notebook shows no empty-state text any more; the entry is simply gone from the list.
    await waitFor(() =>
      expect(
        screen.queryByRole('link', { name: 'Open: Migration decision' }),
      ).not.toBeInTheDocument(),
    );
    // it waits in Trash until restored or deleted for good
    await user.click(await screen.findByRole('button', { name: 'Trash' }));
    expect(await screen.findByText('Migration decision')).toBeVisible();
    await user.click(
      screen.getByRole('button', { name: 'Delete permanently: Migration decision' }),
    );
    // Permanent deletion is confirmed in a dialog, without having to type a word.
    const confirm = await screen.findByRole('dialog', { name: 'Delete notebook entry?' });
    expect(within(confirm).queryByLabelText(/to confirm/)).not.toBeInTheDocument();
    await user.click(within(confirm).getByRole('button', { name: 'Delete permanently' }));
    expect(await screen.findByText('Trash is empty.')).toBeVisible();
  });

  it('creates a prompt, finds it by search and opens the chat with it filled in', async () => {
    const { user } = renderWorkspace(services());
    await user.click(await screen.findByRole('link', { name: 'Collections' }));
    await user.click(await screen.findByRole('button', { name: 'Prompts' }));
    await user.click(await screen.findByRole('button', { name: 'New prompt' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'Weekly summary');
    await user.type(within(dialog).getByLabelText('Prompt'), 'Summarise {{topic} this week');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Weekly summary')).toBeVisible();
    await user.type(screen.getByLabelText('Search prompts'), 'nothing like this');
    expect(await screen.findByText('Nothing matches your search.')).toBeVisible();
    await user.clear(screen.getByLabelText('Search prompts'));

    await user.click(await screen.findByRole('link', { name: 'Open in chat: Weekly summary' }));
    expect(await screen.findByLabelText('Your question')).toHaveValue(
      'Summarise {topic} this week',
    );
  });

  it('keeps old /history links working', async () => {
    const { user } = renderWorkspace(services(), '/history');
    expect(await screen.findByRole('heading', { level: 1, name: 'Collections' })).toBeVisible();
    expect(user).toBeDefined();
  });
});

describe('Conversation timeline', () => {
  it('shows one tick per question and scrolls to the chosen exchange', async () => {
    const scroll = vi.fn();
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value: scroll,
    });
    const { user } = renderWorkspace(services());
    await ask(user, 'First question');
    expect(screen.queryByRole('navigation', { name: 'Conversation timeline' })).toBeNull();
    await user.type(screen.getByLabelText('Your question'), 'Second question');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await waitFor(() =>
      expect(screen.getAllByRole('group', { name: 'KnowledgeBridge response' })).toHaveLength(2),
    );

    const timeline = await screen.findByRole('navigation', { name: 'Conversation timeline' });
    const ticks = within(timeline).getAllByRole('button');
    expect(ticks).toHaveLength(2);
    expect(ticks[0]).toHaveAccessibleName('Go to question 1: First question');
    await user.click(ticks[0]!);
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: 'start' }));
  });
});

describe('Saved answers', () => {
  it('marks a reused response and asks again without the saved answer', async () => {
    const value = services();
    const query = vi.fn<(input: unknown, signal?: AbortSignal) => Promise<QueryResult>>(
      async () => ({
        kind: 'search' as const,
        sources: [sourceFixture],
        cached: { state: 'saved' as const, at: '2026-10-21T10:00:00Z' },
      }),
    );
    value.knowledge.query = query;
    const { user } = renderWorkspace(value);
    await ask(user, 'Migration decision');

    expect(await screen.findByText('Saved results')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Ask again fresh/ }));
    await waitFor(() => expect(query).toHaveBeenCalledTimes(2));
    expect(query.mock.calls[0]?.[0]).not.toHaveProperty('fresh');
    expect(query.mock.calls[1]?.[0]).toEqual(expect.objectContaining({ fresh: true }));
  });

  it('says when a response is new, and shows nothing about saving when the cache is off', async () => {
    const fresh = services();
    fresh.knowledge.query = async () => ({
      kind: 'search',
      sources: [sourceFixture],
      cached: { state: 'new' },
    });
    const first = renderWorkspace(fresh);
    await ask(first.user, 'Migration decision');
    expect(await screen.findByText('New results')).toBeVisible();
    first.unmount();

    const plain = renderWorkspace(services());
    await ask(plain.user, 'Migration decision');
    expect(screen.queryByText('New results')).toBeNull();
    expect(screen.queryByText('Saved results')).toBeNull();
    expect(screen.queryByRole('button', { name: /Ask again fresh/ })).toBeNull();
  });
});
