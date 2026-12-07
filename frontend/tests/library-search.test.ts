import { describe, expect, it } from 'vitest';
import {
  MARK_END,
  MARK_START,
  createLibrarySearchService,
  excerptParts,
} from '../src/services/librarySearchService';

describe('library search', () => {
  it('splits an excerpt into plain and matched parts without parsing markup', () => {
    const excerpt = `Annual ${MARK_START}leave${MARK_END} is <b>20</b> days ${MARK_START}leave${MARK_END}`;
    expect(excerptParts(excerpt)).toEqual([
      { text: 'Annual ', match: false },
      { text: 'leave', match: true },
      { text: ' is <b>20</b> days ', match: false },
      { text: 'leave', match: true },
    ]);
    expect(excerptParts('no marks')).toEqual([{ text: 'no marks', match: false }]);
    expect(excerptParts(`${MARK_START}open`)).toEqual([{ text: 'open', match: true }]);
  });
  it('clamps the page size and rejects a reply that is not a page', async () => {
    const asked: number[] = [];
    const service = createLibrarySearchService({
      search: (_q, _page, size) => {
        asked.push(size);
        return Promise.resolve({ total: 0, page: 0, size: 100, items: [] });
      },
    });
    await expect(service.search('leave', 0, 1000)).resolves.toMatchObject({ total: 0 });
    expect(asked).toEqual([100]);
    const broken = createLibrarySearchService({ search: () => Promise.resolve({ total: -1 }) });
    await expect(broken.search('leave', 0, 10)).rejects.toMatchObject({ code: 'invalid-response' });
  });
});
