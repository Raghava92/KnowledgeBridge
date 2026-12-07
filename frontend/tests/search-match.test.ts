import { describe, expect, it } from 'vitest';
import { matchesSearch } from '../src/domain/search';

const a = 'How many annual leave days do employees get?';
const b = 'How many annual leave days do managers get?';

describe('search matching', () => {
  it('finds a text by any of its words, in any order', () => {
    expect(matchesSearch(a, 'employees')).toBe(true);
    expect(matchesSearch(b, 'manager')).toBe(true);
    expect(matchesSearch(a, 'leave employees')).toBe(true);
    expect(matchesSearch(a, 'employee annual')).toBe(true);
    expect(matchesSearch(b, 'employees')).toBe(false);
  });
  it('ignores case, accents and punctuation and accepts partial words', () => {
    expect(matchesSearch('Café résumé', 'CAFE resume')).toBe(true);
    expect(matchesSearch(a, 'ANNUAL, leave!')).toBe(true);
    expect(matchesSearch(a, 'ann')).toBe(true);
    expect(matchesSearch(a, '')).toBe(true);
    expect(matchesSearch(a, 'holiday')).toBe(false);
  });
});
