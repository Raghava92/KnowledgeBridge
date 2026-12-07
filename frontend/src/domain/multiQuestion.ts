import type { ChatResult, QueryResult } from './knowledge';

const start = /^\s*(\d{1,2})[.)]\s+\S/;

/**
 * Several questions typed as a numbered list ("1. first", "2. second") become separate questions. A line that does not start
 * with a number belongs to the question above it (Shift + Enter inside a question). Anything else is one question.
 */
export function splitQuestions(text: string): string[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const first = lines.findIndex((line) => line.trim().length > 0);
  if (first === -1 || !start.test(lines[first] ?? '')) return [text.trim()];
  const parts: string[] = [];
  for (const line of lines.slice(first)) {
    if (start.test(line)) parts.push(line.replace(/^\s*\d{1,2}[.)]\s+/, ''));
    else if (parts.length) parts[parts.length - 1] += '\n' + line;
  }
  const questions = parts
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 8);
  // One numbered line ("1. Hi") is a single question: its number is only a list marker.
  return questions.length >= 2
    ? questions
    : (inlineQuestions(text) ?? (questions.length === 1 ? questions : [text.trim()]));
}

/** "1. first question? 2. second question?" written on one line: the numbers must start at 1 and count up by one. */
function inlineQuestions(text: string): string[] | null {
  const flat = text.replace(/\s+/g, ' ').trim();
  const markers = [...flat.matchAll(/(?:^|\s)(\d{1,2})[.)]\s+(?=\S)/g)];
  const wanted: RegExpMatchArray[] = [];
  for (const marker of markers) if (Number(marker[1]) === wanted.length + 1) wanted.push(marker);
  if (wanted.length < 2 || flat.slice(0, wanted[0]!.index!).trim() !== '') return null;
  const questions = wanted
    .map((marker, index) =>
      flat.slice(marker.index! + marker[0].length, wanted[index + 1]?.index).trim(),
    )
    .filter(Boolean)
    .slice(0, 8);
  return questions.length >= 2 ? questions : null;
}

/** The text with a new numbered line at the end (Ctrl + Enter): the next question number follows the last one typed. */
export function nextQuestionLine(text: string): string {
  const body = text.replace(/\s+$/, '');
  if (!body) return '1. ';
  // "1." typed and nothing after it yet: that is question 1 waiting for its words.
  if (/^\s*\d{1,2}[.)]$/.test(body.split('\n').pop() ?? '')) return body + ' ';
  const numbers = [...body.matchAll(/^\s*(\d{1,2})[.)]\s/gm)].map((match) => Number(match[1]));
  if (!numbers.length || !start.test(body.split('\n').find((line) => line.trim()) ?? ''))
    return '1. ' + body.replace(/^\s+/, '') + '\n2. ';
  return body + '\n' + (Math.max(...numbers) + 1) + '. ';
}

/**
 * Shift + Enter: splits the text at the cursor into a new numbered question. Everything after the cursor moves down into
 * the new question, the first question is numbered if it was not yet, and every later question is renumbered in order.
 * Returns the new text and where the cursor goes (the start of the new question).
 */
export function splitQuestionAt(text: string, cursor: number): { text: string; caret: number } {
  const at = Math.max(0, Math.min(cursor, text.length));
  const before = text.slice(0, at).replace(/[ \t]+$/, '');
  const after = text.slice(at).replace(/^[ \t]*\n?[ \t]*/, '');
  if (!before.trim())
    return { text: renumber('1. ' + after.replace(/^\s*\d{1,2}[.)]\s*/, '')).text, caret: 3 };
  const mark = '\u0000';
  const { text: result, markAt } = renumber(before + '\n' + mark + after, mark);
  return { text: result, caret: markAt };
}

const numbered = /^(\s*)\d{1,2}[.)](?:\s+|$)/;

/** Numbers the first line and every numbered line 1, 2, 3 in order; a marked line becomes the next question. */
function renumber(text: string, mark?: string): { text: string; markAt: number } {
  let count = 0;
  let started = false;
  let markAt = -1;
  let offset = 0;
  const lines = text.split('\n').map((line) => {
    const marked = Boolean(mark && line.startsWith(mark));
    let next = line;
    if (marked) next = ++count + '. ' + line.slice(mark!.length);
    else if (numbered.test(line))
      next = line.replace(numbered, (_match, space: string) => space + ++count + '. ');
    else if (!started && line.trim()) next = ++count + '. ' + line.replace(/^\s+/, '');
    if (line.trim() || marked) started = true;
    if (marked) markAt = offset + String(count).length + 2;
    offset += next.length + 1;
    return next;
  });
  return { text: lines.join('\n'), markAt };
}

/** Questions written back as a numbered list, for example to return the unsent ones to the text box. */
export function numberedQuestions(questions: readonly string[]): string {
  return questions.length === 1
    ? (questions[0] ?? '')
    : questions.map((question, index) => index + 1 + '. ' + question).join('\n');
}

/** One response from the separate answers to numbered questions. A question that could not be answered becomes a gap, never a missing section. */
export function mergeAnswers(
  questions: readonly string[],
  settled: ReadonlyArray<PromiseSettledResult<QueryResult>>,
): ChatResult {
  const failed = settled.filter(
    (entry): entry is PromiseRejectedResult => entry.status === 'rejected',
  );
  if (failed.length === settled.length)
    throw failed[0]?.reason ?? new Error('No question could be answered.');
  const parts = questions.map((question, index) => {
    const entry = settled[index];
    const result: QueryResult =
      entry?.status === 'fulfilled'
        ? entry.value
        : {
            kind: 'gap',
            message: 'This question could not be answered just now. Ask it again on its own.',
            sources: [],
          };
    return { question, result };
  });
  const first = parts.find((part) => part.result.request)?.result.request;
  const saved = parts.every((part) => part.result.cached?.state === 'saved');
  return {
    kind: 'multi',
    parts,
    ...(first ? { request: first } : {}),
    cached: { state: saved ? 'saved' : 'new' },
  };
}
