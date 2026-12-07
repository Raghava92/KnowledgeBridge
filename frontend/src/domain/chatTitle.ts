const LIST_MARKER = /^\s*(?:[-*+•‣◦▪●]|\(?\d{1,3}[.)]|\(?[a-z][.)])\s+/i;
const FILLER = new RegExp(
  '^(?:please|pls|hey|hi|hello|ok(?:ay)?|so|um+|quick question|can you|could you|would you|will you|' +
    "tell me(?: about)?|show me|give me|i want to know|i'd like to know|i need(?: to know)?|explain|describe|" +
    "what is|what are|what's|whats|who is|who are|who's|how do i|how do we|how can i|how to|do you know)\\b[\\s,:;-]*",
  'i',
);
const ARTICLE = /^(?:the|this|that|these|those|a|an|our|my|your)\s+/i;
const TRAILING = new Set([
  'and',
  'or',
  'but',
  'what',
  'who',
  'how',
  'why',
  'when',
  'where',
  'which',
  'is',
  'are',
  'was',
  'were',
  'do',
  'does',
  'the',
  'a',
  'an',
  'of',
  'to',
  'for',
  'with',
  'in',
  'on',
  'at',
  'by',
  'from',
  'about',
  'this',
  'that',
  'it',
  'its',
  'my',
  'our',
  'your',
]);
const GREETING = new RegExp(
  '^(?:hi+|hello+|hey+|hiya|yo|good (?:morning|afternoon|evening|day)|thanks?(?: you)?|thank you|ty|' +
    'ok(?:ay)?|cool|nice|great|bye|goodbye)\\b[\\s!.,]*(?:there|team|all|everyone)?[\\s!.,]*$',
  'i',
);
const MAX_WORDS = 6;

/** Each line of a message without its list marker ("1.", "-", "•"), blank lines dropped. */
function lines(question: string): string[] {
  return question
    .split(/\r?\n/)
    .map((line) => line.replace(LIST_MARKER, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/** True when a message only greets, thanks or acknowledges, so it says nothing about what the chat is for. */
export function greetingOnly(question: string): boolean {
  const parts = lines(question);
  return parts.length > 0 && parts.every((line) => GREETING.test(line));
}

/**
 * A short, readable name for a chat from its first question: list markers and polite openings removed, the first clause
 * kept, at most six words, never ending on a joining word ("Leave policy", not "This leave policy and what").
 */
export function smartTitle(question: string): string {
  const all = lines(question);
  const source = all.find((line) => !GREETING.test(line)) ?? all[0] ?? '';
  let text = source.split(/(?<=\D)[.?!](?:\s|$)|[?!]/)[0] ?? '';
  for (let pass = 0; pass < 4; pass += 1) {
    const next = text.replace(FILLER, '').replace(ARTICLE, '');
    if (next === text) break;
    text = next;
  }
  text =
    text.split(/\s+(?:and|but|or so)\s+(?:what|who|how|why|when|where|is|are|do|does|can)\b/i)[0] ??
    text;
  const words = text
    .replace(/[^\p{L}\p{N}\s.'&+/-]|\.(?!\d)|(?<!\d)\./gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return capitalise(source.replace(/[^\p{L}\p{N}\s]/gu, '').trim()) || 'Chat';
  const kept = words.slice(0, MAX_WORDS);
  while (kept.length > 1 && TRAILING.has(kept[kept.length - 1]!.toLowerCase())) kept.pop();
  return (
    capitalise(kept.join(' ')) +
    (words.length > kept.length && kept.length === MAX_WORDS ? '…' : '')
  );
}

/** The title of a chat from its questions in order: the first one that asks something, past any greetings. */
export function chatTitle(questions: readonly string[]): string {
  const first = questions.find((question) => !greetingOnly(question)) ?? questions[0];
  return first === undefined ? 'Empty chat' : smartTitle(first);
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
