import { expect, it } from 'vitest';
import { toneOptions } from '../src/domain/personalization';
import { toneAnswerText, tonePresentation } from '../src/features/ask/tonePresentation';
import { queryResultSchema } from '../src/domain/knowledge';
import { answerFixture } from './workspace-fixtures';
it('styles every tone without rewriting or weakening a source qualification', () => {
  const quote = 'The budget is approved only if the board signs; it has not signed yet.';
  for (const { value } of toneOptions) {
    expect(toneAnswerText(value, quote)).toContain(quote);
    expect(tonePresentation(value).heading).toBeTruthy();
    const result = queryResultSchema.parse({ ...answerFixture, tone: value });
    expect(result).toMatchObject({ tone: value });
  }
  expect(toneAnswerText('cheerful', quote)).toContain('✨');
  expect(toneAnswerText('detailed', quote)).toContain('• ' + quote);
  expect(toneOptions.map((option) => option.value)).toEqual([
    'balanced',
    'professional',
    'detailed',
    'short',
    'cheerful',
  ]);
  // Older saved names are read as the nearest voice.
  for (const [old, now] of [
    ['friendly', 'cheerful'],
    ['emojify', 'cheerful'],
    ['step-by-step', 'balanced'],
  ] as const)
    expect(queryResultSchema.parse({ ...answerFixture, tone: old })).toMatchObject({ tone: now });
  expect(queryResultSchema.safeParse({ ...answerFixture, tone: 'web facts' }).success).toBe(false);
});
