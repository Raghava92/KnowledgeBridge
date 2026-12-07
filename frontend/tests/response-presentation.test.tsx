import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { queryResultSchema } from '../src/domain/knowledge';
import { createKnowledgeService } from '../src/services/knowledgeService';
import { QueryResults } from '../src/features/ask/QueryResults';
import { responseToText } from '../src/features/ask/answerText';
import { conversationSections } from '../src/features/ask/ChatExport';
import {
  answerFixture,
  chooseQueryMode,
  createUiServices,
  prepareWorkspace,
  renderWorkspace,
  sourceFixture,
} from './workspace-fixtures';

const structured = queryResultSchema.parse({
  ...answerFixture,
  summary: { text: 'PostgreSQL was approved.', sourceIds: [sourceFixture.id] },
  sections: [
    {
      title: 'Decision and owner',
      content: 'Avery Chen approved PostgreSQL.',
      sourceIds: [sourceFixture.id],
    },
  ],
});
beforeEach(prepareWorkspace);
describe('structured evidence presentation', () => {
  it('has no TLDR block, links sections to evidence and keeps copy/export in the same order', async () => {
    const services = createUiServices();
    vi.spyOn(services.knowledge, 'query').mockResolvedValue(structured);
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByRole('textbox', { name: 'Your question' }), 'Who decided?');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    expect(await screen.findByRole('heading', { name: 'Decision and owner' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Citations' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Source 1' }));
    const source = screen.getByRole('dialog', { name: 'Source' });
    expect(within(source).getByRole('heading')).toHaveFocus();
    expect(await within(source).findByRole('link', { name: 'Open full source' })).toHaveAttribute(
      'href',
      '/sources/' + sourceFixture.id,
    );
    const text = responseToText(structured, false, 'https://workspace.example');
    expect(text).not.toContain('TLDR');
    expect(text).toContain('Decision and owner');
    const sections = conversationSections(
      [
        {
          id: 'chat',
          createdAt: 0,
          demo: false,
          turns: [
            {
              id: 'turn',
              input: { question: 'Decision?', mode: 'synthesis', tone: 'professional' },
              response: structured,
            },
          ],
        },
      ],
      'https://workspace.example',
    );
    expect(sections[1]?.body).toContain('Tone: professional');
    expect(sections[1]?.body).not.toContain('TLDR');
    expect(responseToText(structured, false, '', false)).not.toContain('https://');
  });

  it('rejects uncited summary evidence and shows no summary block', () => {
    expect(
      queryResultSchema.safeParse({
        ...answerFixture,
        summary: { text: 'Unsupported', sourceIds: ['other-source'] },
      }).success,
    ).toBe(false);
    expect(
      queryResultSchema.safeParse({
        ...answerFixture,
        sources: [sourceFixture, { ...sourceFixture, id: 'uncited', rank: 2 }],
        summary: { text: 'Uncited', sourceIds: ['uncited'] },
      }).success,
    ).toBe(false);
    expect(
      queryResultSchema.safeParse({
        ...answerFixture,
        sections: [
          {
            title: 'Decision',
            content: 'Unsupported',
            sourceIds: [sourceFixture.id, sourceFixture.id],
          },
        ],
      }).success,
    ).toBe(false);
    render(
      <MemoryRouter>
        <QueryResults result={answerFixture} demo={false} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('heading', { name: 'TLDR' })).not.toBeInTheDocument();
    expect(screen.getByText('PostgreSQL was approved.')).toBeVisible();
  });

  it('records tone in the request, omits the duplicate follow-up title, and suppresses glow while typing', async () => {
    const services = createUiServices();
    const query = vi.fn(services.knowledge.query);
    services.knowledge.query = query;
    const { user } = renderWorkspace(services);
    const question = await screen.findByLabelText('Your question');
    const form = question.closest('form');
    expect(form).not.toBeNull();
    await user.hover(question);
    expect(form).toHaveAttribute('data-typing', 'false');
    await user.type(question, 'Project decision');
    expect(form).toHaveAttribute('data-typing', 'true');
    await user.click(screen.getByRole('button', { name: 'Query settings' }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Professional' }));
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    expect(query.mock.calls[0]?.[0]).toMatchObject({ mode: 'synthesis', tone: 'professional' });
    expect(screen.queryByRole('heading', { name: 'Ask a follow-up' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Your question')).toHaveAttribute(
      'placeholder',
      'Ask a follow-up…',
    );
    expect(
      within(screen.getByRole('group', { name: 'KnowledgeBridge response' })).getByRole('button', {
        name: 'Copy with sources',
      }),
    ).toBeVisible();
  });

  it('forwards tone through the validated knowledge boundary without altering permission context', async () => {
    const raw = createUiServices().knowledge;
    const query = vi.fn(async () => structured);
    const knowledge = createKnowledgeService({ ...raw, query });
    const signal = new AbortController().signal;
    const input = {
      question: 'Decision?',
      mode: 'synthesis' as const,
      tone: 'cheerful' as const,
      entitySearch: false,
    };
    await knowledge.query(input, signal);
    expect(query).toHaveBeenCalledWith(input, signal);
  });

  it('shows Search results without a TLDR block and omits AI tone from its request', async () => {
    const services = createUiServices();
    const query = vi.fn(services.knowledge.query);
    services.knowledge.query = query;
    const { user } = renderWorkspace(services);
    await screen.findByLabelText('Your question');
    await chooseQueryMode(user, 'Search');
    await user.type(screen.getByLabelText('Your question'), 'Decision');
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    expect(query.mock.calls[0]?.[0]).not.toHaveProperty('tone');
    expect(screen.queryByRole('heading', { name: 'TLDR' })).not.toBeInTheDocument();
  });
});

it('submits a cited answer with Enter and renders copy controls without reaching the interruption boundary', async () => {
  localStorage.setItem(
    'knowledgebridge.appearance.v1.test-user',
    JSON.stringify({ theme: 'microsoft-light', sendKey: 'enter' }),
  );
  const services = createUiServices();
  const query = vi.fn(async () => structured);
  services.knowledge.query = query;
  const { user } = renderWorkspace(services);
  const question = await screen.findByLabelText('Your question');
  await user.type(question, 'Project decision{Enter}');
  await screen.findByRole('heading', { name: 'Decision and owner' });
  expect(query).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Something interrupted KnowledgeBridge.')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Copy with sources' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Copy without sources' })).toBeVisible();
  expect(screen.getByLabelText('Your question')).toHaveValue('');
  const copied = responseToText(structured, true, 'https://workspace.example');
  expect(copied).not.toContain('TLDR');
  expect(copied).toContain('1. Migration decision (Note; ID: test-source)');
  expect(copied).toContain('/sources/test-source');
});
