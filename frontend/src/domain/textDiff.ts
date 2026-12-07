/** One line of a comparison: present in both texts, or only in the first (removed) or only in the second (added). */
export type DiffLine = { kind: 'same' | 'removed' | 'added'; text: string };

/** Longer texts are compared in pieces this size, so a comparison never freezes the page. */
export const MAX_DIFF_LINES = 1500;

function lines(text: string): string[] {
  return text.replace(/\r\n?/g, '\n').split('\n');
}

/**
 * A line by line comparison (longest common subsequence). Returns the lines in reading order with what changed marked. Texts
 * beyond {@link MAX_DIFF_LINES} lines are cut, and the second result says so.
 */
export function diffLines(first: string, second: string): { lines: DiffLine[]; cut: boolean } {
  const a = lines(first);
  const b = lines(second);
  const cut = a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES;
  const left = a.slice(0, MAX_DIFF_LINES);
  const right = b.slice(0, MAX_DIFF_LINES);
  const width = right.length + 1;
  const table = new Uint16Array((left.length + 1) * width);
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        left[i] === right[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      out.push({ kind: 'same', text: left[i] ?? '' });
      i += 1;
      j += 1;
    } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
      out.push({ kind: 'removed', text: left[i] ?? '' });
      i += 1;
    } else {
      out.push({ kind: 'added', text: right[j] ?? '' });
      j += 1;
    }
  }
  for (; i < left.length; i += 1) out.push({ kind: 'removed', text: left[i] ?? '' });
  for (; j < right.length; j += 1) out.push({ kind: 'added', text: right[j] ?? '' });
  return { lines: out, cut };
}
