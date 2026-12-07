/** Finding the text an answer was quoted from, so the source page can highlight it. */

const folded = (char: string) => {
  if (/\s/.test(char)) return ' ';
  if ('‘’‛′'.includes(char)) return "'";
  if ('“”‟″'.includes(char)) return '"';
  if ('‐‑‒–—―−'.includes(char)) return '-';
  return char.toLowerCase();
};

/** The text with whitespace collapsed and typography folded, plus where each folded character came from. */
function fold(text: string) {
  let out = '';
  const origin: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const char = folded(text[index] ?? '');
    if (char === ' ' && (out.endsWith(' ') || out === '')) continue;
    out += char;
    for (let offset = 0; offset < char.length; offset += 1) origin.push(index);
  }
  return { out, origin };
}

export type Range = { start: number; end: number };

/** Pieces of a quote that can be looked up on their own (sentences), for quotes cut short or changed at the edges. */
function pieces(needle: string): string[] {
  return needle
    .split(/(?<=[.!?;:])\s+|\s*(?:…|\.\.\.)\s*/)
    .map((piece) => piece.trim())
    .filter((piece) => piece.length >= 12);
}

/** Where each quote sits in the text (first match each), merged and in order. Quotes that are not found are skipped. */
export function findQuoteRanges(text: string, quotes: string[], exact = false): Range[] {
  const haystack = fold(text);
  const found: Range[] = [];
  const locate = (needle: string) => {
    const at = haystack.out.indexOf(needle);
    if (at < 0) return false;
    const start = haystack.origin[at] ?? 0;
    const end = (haystack.origin[at + needle.length - 1] ?? text.length - 1) + 1;
    found.push({ start, end });
    return true;
  };
  for (const quote of quotes) {
    const whole = fold(quote).out.trim();
    if (whole.length < 4) continue;
    // A snippet cut for display ends with an ellipsis; the document has the words, not the dots.
    const trimmed = whole.replace(/\s*(?:…|\.\.\.)\s*$/, '').trim();
    if (locate(whole) || exact || (trimmed.length >= 4 && locate(trimmed))) continue;
    for (const piece of pieces(trimmed)) locate(piece);
  }
  found.sort((a, b) => a.start - b.start);
  const merged: Range[] = [];
  for (const range of found) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

export type Piece = { text: string; mark: boolean };

export function splitByRanges(text: string, ranges: Range[]): Piece[] {
  const pieces: Piece[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start > cursor) pieces.push({ text: text.slice(cursor, range.start), mark: false });
    pieces.push({ text: text.slice(range.start, range.end), mark: true });
    cursor = range.end;
  }
  if (cursor < text.length) pieces.push({ text: text.slice(cursor), mark: false });
  return pieces;
}
