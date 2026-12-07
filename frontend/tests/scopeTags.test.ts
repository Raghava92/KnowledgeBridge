import { describe, expect, it } from 'vitest';
import { groupTags, pendingTag, scopeInput, tagKey } from '../src/features/ask/ScopeTags';
import type { ScopeTag } from '../src/features/ask/ScopeTags';

describe('@ and # tags in the chat box', () => {
  it('finds the @ or # word being typed at the end only', () => {
    expect(pendingTag('What is the leave policy @hr')).toEqual({
      trigger: '@',
      filter: 'hr',
      start: 25,
    });
    expect(pendingTag('@')).toEqual({ trigger: '@', filter: '', start: 0 });
    expect(pendingTag('Who leads #atl')).toEqual({ trigger: '#', filter: 'atl', start: 10 });
    expect(pendingTag('#')).toEqual({ trigger: '#', filter: '', start: 0 });
    expect(pendingTag('mail me at a@b.com')).toBeNull();
    expect(pendingTag('issue a#1')).toBeNull();
    expect(pendingTag('@hr what is the policy')).toBeNull();
  });

  it('sends folders as ids, plugins as provider plus optional source, and entities as names, several of each', () => {
    const tags: ScopeTag[] = [
      { kind: 'folder', id: '11111111-1111-4111-8111-111111111111', label: 'HR', detail: 'HR' },
      {
        kind: 'folder',
        id: '22222222-2222-4222-8222-222222222222',
        label: 'Finance',
        detail: 'Finance',
      },
      {
        kind: 'plugin',
        provider: 'teams',
        source: 'Engineering/General',
        label: 'Teams › Engineering/General',
        detail: 'Teams',
      },
      {
        kind: 'plugin',
        provider: 'slack',
        source: null,
        label: 'Slack',
        detail: 'Everything synced from Slack',
      },
      { kind: 'entity', name: 'Project Atlas', label: 'Project Atlas', detail: 'Project' },
      { kind: 'entity', name: 'Avery Chen', label: 'Avery Chen', detail: 'Person' },
    ];
    expect(scopeInput(tags)).toEqual({
      folderIds: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'],
      sources: [{ provider: 'teams', source: 'Engineering/General' }, { provider: 'slack' }],
      entities: ['Project Atlas', 'Avery Chen'],
    });
    expect(scopeInput([])).toEqual({});
    expect(new Set(tags.map(tagKey)).size).toBe(6);
    expect(tagKey({ kind: 'entity', name: 'ATLAS', label: 'ATLAS', detail: '' })).toBe(
      tagKey({ kind: 'entity', name: 'atlas', label: 'atlas', detail: '' }),
    );
  });
});

describe('the Add sources plugin column', () => {
  const plugin = (label: string, source: string | null = null): ScopeTag => ({
    kind: 'plugin',
    provider: label.toLowerCase(),
    source,
    label: source ? label + ' › ' + source : label,
    detail: 'Everything synced from ' + label,
    icon: null,
  });

  it('lists every plugin A to Z, ignoring case', () => {
    const tags = [plugin('Microsoft Teams'), plugin('Slack'), plugin('GitHub'), plugin('confluence'), plugin('Box')];
    const column = groupTags(tags, '@', '').find((group) => group.name === 'Plugins');
    expect(column?.items.map((tag) => tag.label)).toEqual(['Box', 'confluence', 'GitHub', 'Microsoft Teams', 'Slack']);
  });

  it('keeps the sources of a plugin right after it while searching', () => {
    const tags = [plugin('Slack', 'general'), plugin('Slack'), plugin('GitHub', 'docs'), plugin('GitHub')];
    const column = groupTags(tags, '@', 's').find((group) => group.name === 'Plugins');
    expect(column?.items.map((tag) => tag.label)).toEqual(['GitHub', 'GitHub › docs', 'Slack', 'Slack › general']);
  });
});
