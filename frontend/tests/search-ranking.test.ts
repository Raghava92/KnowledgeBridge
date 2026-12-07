import { describe, expect, it } from 'vitest';
import { rankSearch, searchable } from '../src/domain/search';

describe('universal search ranking', () => {
  const rank = (title: string, text: string, query: string) =>
    rankSearch(searchable(title, text), query);

  it('puts an exact or starting title first, then title words, then words only in the text', () => {
    const exact = rank('Finance', 'folder', 'finance');
    const starts = rank('Finance reports', 'folder', 'finance');
    const inText = rank('Budget', 'quarterly finance numbers', 'finance');
    expect(exact).toBeGreaterThan(starts);
    expect(starts).toBeGreaterThan(inText);
    expect(inText).toBeGreaterThan(0);
  });

  it('forgives one typo in longer words but needs every word to be found', () => {
    expect(rank('GitHub', 'plugin integration', 'githib')).toBeGreaterThan(0);
    expect(rank('Google Drive', 'plugin', 'gogle drive')).toBeGreaterThan(0);
    expect(rank('Finance', 'folder', 'hr')).toBe(0);
    expect(rank('Finance', 'folder', 'finance hr')).toBe(0);
  });
});
