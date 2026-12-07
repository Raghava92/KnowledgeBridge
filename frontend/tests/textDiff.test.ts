import { describe, expect, it } from 'vitest';
import { diffLines, MAX_DIFF_LINES } from '../src/domain/textDiff';

describe('diffLines', () => {
  it('marks nothing when the texts are the same', () => {
    const { lines, cut } = diffLines('a\nb\nc', 'a\nb\nc');
    expect(lines.every((line) => line.kind === 'same')).toBe(true);
    expect(cut).toBe(false);
  });

  it('marks a changed line as removed then added, in reading order', () => {
    expect(diffLines('one\ntwo\nthree', 'one\n2\nthree').lines).toEqual([
      { kind: 'same', text: 'one' },
      { kind: 'removed', text: 'two' },
      { kind: 'added', text: '2' },
      { kind: 'same', text: 'three' },
    ]);
  });

  it('finds an inserted and a deleted line', () => {
    expect(diffLines('a\nb', 'a\nx\nb').lines.map((line) => line.kind)).toEqual([
      'same',
      'added',
      'same',
    ]);
    expect(diffLines('a\nx\nb', 'a\nb').lines.map((line) => line.kind)).toEqual([
      'same',
      'removed',
      'same',
    ]);
  });

  it('treats Windows line ends as the same line ends', () => {
    expect(diffLines('a\r\nb', 'a\nb').lines.every((line) => line.kind === 'same')).toBe(true);
  });

  it('shows everything as added or removed when one side is empty', () => {
    expect(diffLines('', 'x').lines).toEqual([
      { kind: 'removed', text: '' },
      { kind: 'added', text: 'x' },
    ]);
  });

  it('cuts very long texts and says so', () => {
    const long = Array.from({ length: MAX_DIFF_LINES + 5 }, (_, index) => 'line ' + index).join(
      '\n',
    );
    const result = diffLines(long, long);
    expect(result.cut).toBe(true);
    expect(result.lines).toHaveLength(MAX_DIFF_LINES);
  });
});
