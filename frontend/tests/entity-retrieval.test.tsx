import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { KnowledgeTable } from '../src/features/knowledge/KnowledgeTable';
import { MemoryRouter } from 'react-router-dom';
import { knowledgeSearchText } from '../src/domain/knowledgeSearch';
import { entityMatches } from '../src/domain/entityMatches';
import { queryResultSchema } from '../src/domain/knowledge';
import {
  chooseQueryMode,
  openQuerySettings,
  createUiServices,
  prepareWorkspace,
  renderWorkspace,
  documentFixture,
  sourceFixture,
} from './workspace-fixtures';
beforeEach(prepareWorkspace);
describe('Entity retrieval controls', () => {
  it.each(['Search', 'AI'] as const)('always sends entity matching on in %s mode', async (mode) => {
    const services = createUiServices();
    const query = vi.spyOn(services.knowledge, 'query');
    const { user } = renderWorkspace(services);
    await user.type(await screen.findByLabelText('Your question'), 'PostgreSQL');
    await chooseQueryMode(user, mode);
    await user.click(screen.getByRole('button', { name: 'Submit question' }));
    await screen.findByRole('heading', { name: 'Ranked sources' });
    expect(query.mock.calls[0]?.[0]).toMatchObject({
      entitySearch: true,
      mode: mode === 'AI' ? 'synthesis' : 'search',
    });
  });
  it('offers no entity search switch in the query settings: # tags replace it', async () => {
    const services = createUiServices();
    const { user } = renderWorkspace(services);
    await screen.findByLabelText('Your question');
    await openQuerySettings(user);
    // The panel offers the AI / Search mode dropdown, but no entity search switch.
    expect(screen.getByRole('combobox', { name: 'Query mode' })).toBeVisible();
    expect(
      screen.queryByRole('menuitemcheckbox', { name: 'Entity search' }),
    ).not.toBeInTheDocument();
  });
  it('keeps knowledge entity rosters collapsed until requested', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <KnowledgeTable
          items={[
            {
              ...documentFixture,
              entities: [{ name: 'Avery', kind: 'person', email: 'avery@example.com' }],
            },
          ]}
          busy={false}
          onAction={vi.fn()}
        />
      </MemoryRouter>,
    );
    const toggle = screen.getByRole('button', { name: 'Entities for Migration decision' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('avery@example.com')).not.toBeInTheDocument();
    await user.click(toggle);
    expect(screen.getByText('avery@example.com')).toBeVisible();
    await user.click(toggle);
    expect(screen.queryByText('avery@example.com')).not.toBeInTheDocument();
  });
  it.each(['Search', 'AI'] as const)(
    'shows matched entities and their knowledge in %s',
    async (mode) => {
      const services = createUiServices();
      const entity = { name: 'Avery', kind: 'person' as const, email: 'avery@example.com' };
      const query = vi.spyOn(services.knowledge, 'query').mockImplementation(async (input) =>
        input.entitySearch
          ? {
              kind: 'search',
              sources: [sourceFixture],
              matchedEntities: [{ entity, sourceIds: [sourceFixture.id] }],
            }
          : { kind: 'search', sources: [] },
      );
      const { user } = renderWorkspace(services);
      await user.type(await screen.findByLabelText('Your question'), 'Avery');
      await chooseQueryMode(user, mode);
      await user.click(screen.getByRole('button', { name: 'Submit question' }));
      await screen.findByRole('heading', { name: 'Matched entities & associated knowledge' });
      expect(query.mock.calls.map(([input]) => input.entitySearch)).toEqual([true]);
      expect(screen.getByRole('heading', { name: 'Avery' })).toBeVisible();
    },
  );
  it('matches contact and team metadata separately from content and rejects unsupported associations', () => {
    const entity = {
      name: 'Jordan',
      kind: 'person' as const,
      email: 'jordan@example.com',
      phone: '2025550147',
      teams: ['Astra'],
      projects: ['Web machine'],
    };
    const document = { ...documentFixture, entities: [entity] };
    expect(knowledgeSearchText(document, false)).not.toContain('jordan@example.com');
    expect(knowledgeSearchText(document, false)).toContain('postgresql');
    for (const keyword of ['2025550147', 'jordan@example.com', 'Astra', 'Web machine'])
      expect(entityMatches([document], keyword)[0]).toMatchObject({
        entity,
        sourceIds: [document.id],
      });
    expect(
      queryResultSchema.safeParse({
        kind: 'search',
        sources: [sourceFixture],
        matchedEntities: [{ entity, sourceIds: ['unpermitted-source'] }],
      }).success,
    ).toBe(false);
  });
});
