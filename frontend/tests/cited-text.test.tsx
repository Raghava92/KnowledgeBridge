import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { findQuoteRanges, splitByRanges } from '../src/domain/cited';
import { CitedText } from '../src/features/knowledge/CitedText';

const policy =
  '# hr-leave-policy\n\n1. Annual leave\nEmployees in the standard company leave plan get 20 working days of paid annual leave per calendar year.\n\n2. Sick leave\nEmployees get 10 working days of paid sick leave.';

it('finds a quote through different spacing, case and typography', () => {
  const ranges = findQuoteRanges(policy, [
    'employees get   10 working days of paid sick leave',
    'get 20 working days',
  ]);
  expect(ranges).toHaveLength(2);
  expect(
    splitByRanges(policy, ranges)
      .filter((piece) => piece.mark)
      .map((piece) => piece.text),
  ).toEqual(['get 20 working days', 'Employees get 10 working days of paid sick leave']);
  expect(findQuoteRanges('It’s “five days” – always', ['it\'s "five days" - always'])).toHaveLength(
    1,
  );
});

it('skips quotes that are not in the text and merges overlapping ones', () => {
  expect(findQuoteRanges(policy, ['nothing like this in the document'])).toEqual([]);
  expect(
    findQuoteRanges('alpha beta gamma delta', ['alpha beta gamma', 'beta gamma delta']),
  ).toEqual([{ start: 0, end: 22 }]);
});

it('highlights the passage the answer used and says where it came from', () => {
  render(<CitedText text={policy} quotes={['get 20 working days']} />);
  expect(screen.getByRole('region', { name: 'Where the answer came from' })).toBeVisible();
  expect(document.querySelector('mark')?.textContent).toBe('get 20 working days');
});

it('shows nothing when no quote can be located', () => {
  const { container } = render(<CitedText text={policy} quotes={['missing passage here']} />);
  expect(container).toBeEmptyDOMElement();
});

it('strict passage highlights require the entire quote and preserve source offsets', () => {
  const text = 'İSTANBUL is the regional office. Contact the office for assistance.';
  const [range] = findQuoteRanges(text, ['the regional office'], true);
  expect(range && text.slice(range.start, range.end)).toBe('the regional office');
  expect(findQuoteRanges(text, ['the regional office…'], true)).toEqual([]);
  expect(findQuoteRanges(text, ['the regional office…'])).toHaveLength(1);
});
