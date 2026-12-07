import { describe, expect, it } from 'vitest';
import type { QueryResult } from '../src/domain/knowledge';
import { answerToText } from '../src/features/ask/answerText';

describe('answer exports', () => {
  it('keeps the numbered report location with its original quotation', () => {
    const result: Extract<QueryResult, { kind: 'answer' }> = {
      kind: 'answer',
      answer: 'This week, I worked on search.',
      sources: [
        {
          id: 'report',
          title: 'Weekly reports',
          type: 'docx',
          owner: 'admin',
          createdAt: '2026-10-02T00:00:00Z',
          rank: 1,
          snippet: 'This week, I worked on search.',
        },
      ],
      citations: [
        {
          sourceId: 'report',
          snippet: 'This week, I worked on search.',
          locator: 'paragraph 7 · Weekly Activity Report 3',
        },
      ],
    };
    const text = answerToText(result, false, 'http://127.0.0.1:5173');
    expect(text).toContain(
      'Location: paragraph 7 · Weekly Activity Report 3\nThis week, I worked on search.',
    );
    expect(text).toContain('/sources/report');
  });
});
