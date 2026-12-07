/**
 * One way of matching a typed search against text, used by every search box in the app. Every word the person types must be
 * found somewhere in the text, in any order, so "annual leave manager" finds "How many annual leave days do managers get?".
 * Case, accents and punctuation do not matter, and a plural or a short ending ("employees", "asked") matches its base word.
 */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function variants(word: string): string[] {
  const out = [word];
  if (word.length > 4) {
    for (const ending of ['ing', 'ed', 'es', 's'])
      if (word.endsWith(ending) && word.length - ending.length >= 4)
        out.push(word.slice(0, -ending.length));
  }
  return out;
}

export function searchWords(query: string): string[] {
  return normalizeText(query).split(' ').filter(Boolean);
}

/** True when every word of the query appears in the text (any order). An empty query matches everything. */
export function matchesSearch(text: string, query: string): boolean {
  const words = searchWords(query);
  if (!words.length) return true;
  const haystack = ' ' + normalizeText(text) + ' ';
  return words.every((word) => variants(word).some((form) => haystack.includes(form)));
}

/** True when two words differ by at most one edit (a typo), or two for long words. Short words must match exactly. */
function nearly(word: string, token: string): boolean {
  const allowed = word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0;
  if (!allowed || Math.abs(word.length - token.length) > allowed) return false;
  let previous = Array.from({ length: token.length + 1 }, (_, index) => index);
  for (let i = 1; i <= word.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= token.length; j += 1) {
      row[j] = Math.min(
        previous[j]! + 1,
        row[j - 1]! + 1,
        previous[j - 1]! + (word[i - 1] === token[j - 1] ? 0 : 1),
      );
    }
    if (Math.min(...row) > allowed) return false;
    previous = row;
  }
  return previous[token.length]! <= allowed;
}

/** A text prepared once for {@link rankSearch}: its normalized title and words. */
export interface Searchable {
  title: string;
  titleWords: string[];
  textWords: Set<string>;
  text: string;
}

/** Prepares an entry once (normalizing its title and text) so ranking it against each keystroke stays cheap. */
export function searchable(title: string, text: string): Searchable {
  const normalTitle = normalizeText(title);
  const normalText = normalizeText(text);
  return {
    title: normalTitle,
    titleWords: normalTitle.split(' ').filter(Boolean),
    text: ' ' + normalText + ' ',
    textWords: new Set(normalText.split(' ').filter(Boolean)),
  };
}

/**
 * How well an entry answers a search, or 0 when some word is not found at all. Every word must be found: in the title
 * (a word that starts with it scores highest), anywhere in the text, or as a near spelling (one typo) of a title or text
 * word. A title equal to, or starting with, the whole search ranks first. Costs one pass over the entry's words per
 * typed word; entries are prepared once with {@link searchable}.
 */
export function rankSearch(entry: Searchable, query: string): number {
  const words = searchWords(query);
  if (!words.length) return 1;
  let score = 0;
  for (const word of words) {
    const forms = variants(word);
    if (entry.titleWords.some((token) => forms.some((form) => token.startsWith(form)))) score += 4;
    else if (forms.some((form) => entry.title.includes(form))) score += 3;
    else if (forms.some((form) => entry.text.includes(form))) score += 2;
    else if (entry.titleWords.some((token) => nearly(word, token))) score += 1.5;
    else if ([...entry.textWords].some((token) => nearly(word, token))) score += 0.5;
    else return 0;
  }
  const whole = words.join(' ');
  if (entry.title === whole) score += 10;
  else if (entry.title.startsWith(whole)) score += 5;
  return score;
}

/** Folds a text the way {@link normalizeText} folds words (accents removed, lower case), one UTF-16 unit per unit. */
function foldText(text: string): string {
  let out = '';
  for (let index = 0; index < text.length; index += 1) {
    const unit = text[index]!;
    const folded = unit.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    out += folded.length === 1 ? folded : unit;
  }
  return out;
}

/**
 * Where the words of a search appear in a text, as sorted, non-overlapping [start, end) offsets into the original text.
 * It uses the same words and word forms as {@link matchesSearch}, in any order, so a highlight marks exactly why an entry
 * matched. At most `limit` ranges are returned.
 */
export function matchRanges(text: string, query: string, limit = 200): Array<[number, number]> {
  const words = searchWords(query);
  if (!words.length || !text) return [];
  const folded = foldText(text);
  const forms = [...new Set(words.flatMap(variants))].sort((a, b) => b.length - a.length);
  const ranges: Array<[number, number]> = [];
  for (const form of forms) {
    for (
      let at = folded.indexOf(form);
      at !== -1 && ranges.length < limit;
      at = folded.indexOf(form, at + form.length)
    ) {
      const end = at + form.length;
      if (!ranges.some(([start, stop]) => at < stop && end > start)) ranges.push([at, end]);
    }
  }
  return ranges.sort((a, b) => a[0] - b[0]);
}
