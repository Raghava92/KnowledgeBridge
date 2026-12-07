/**
 * A light mirror of the server's conversation check (MessageIntent.java), used only to choose the waiting label: a greeting,
 * thanks, "who are you", "what can you do" or "what's new" shows "Writing a reply" instead of a search stage. The server
 * still decides how the message is answered.
 */
const CUES = [
  /\b(?:h+i+|hello+|hey+|hiya|howdy|yo|greetings|hola|namaste|good\s+(?:morning|afternoon|evening|day))\b/gi,
  /\b(?:thanks?|thank\s+you|thx|ty|cheers|much\s+appreciated|appreciate\s+(?:it|that))\b/gi,
  /\b(?:bye+|goodbye|good\s+night|see\s+(?:you|ya)(?:\s+later)?|take\s+care)\b/gi,
  /\b(?:who|what)\s+(?:are|r)\s+(?:you|u)\b|\bwhat(?:'s|\s+is)\s+your\s+name\b|\bintroduce\s+yourself\b/gi,
  /\bwhat\s+(?:can|do|could)\s+(?:you|u)\s+(?:do|help\s+(?:me\s+)?with)\b|\byour\s+(?:capabilities|features)\b|\bhow\s+(?:can|do)\s+(?:you|u)\s+help(?:\s+me)?\b/gi,
  /\bhow\s+(?:are|r)\s+(?:you|u)(?:\s+doing)?\b|\bhow'?s\s+it\s+going\b|\bwhat'?s\s+up\b/gi,
  /\b(?:update\s+me|catch\s+me\s+up)(?:\s+(?:on|with))?(?:\s+the)?(?:\s+(?:latest|recent))?(?:\s+(?:company|knowledge(?:\s*base)?))?(?:\s+(?:changes|updates|news))?/gi,
  /\bwhat(?:'s|\s+is)\s+new\b|\bany(?:thing)?\s+new\b|\b(?:latest|recent)\s+(?:company\s+)?(?:changes|updates|news)\b/gi,
];
const FILLER = new Set([
  'a',
  'an',
  'the',
  'and',
  'so',
  'please',
  'just',
  'me',
  'my',
  'i',
  'you',
  'your',
  'u',
  'it',
  'is',
  'are',
  'there',
  'again',
  'all',
  'everyone',
  'team',
  'kb',
  'bot',
  'knowledge',
  'bridge',
  'knowledgebridge',
  'can',
  'do',
  'what',
  'who',
  'how',
  'today',
  'very',
  'much',
  'so',
  'ok',
  'okay',
  'great',
  'nice',
  'good',
  'well',
  'in',
  'on',
  'with',
  'about',
  'to',
  'for',
]);

const HOW_TO =
  /\b(?:how\s+(?:do|can|could|should)\s+(?:i|we)|how\s+to|steps?\s+to|guide\s+me|show\s+me\s+how)\b/i;
const PRODUCT =
  /\b(?:knowledge|folders?|reminders?|plugins?|models?|people|persons?|users?|groups?|domains?|single\s+sign-?on|sso|notes?|notebook|analytics|export|password|passkeys?|theme|appearance|deep\s+think|exact\s+pattern|tags?)\b/i;

/** True when the message reads as conversation only, or asks how to use the app, with nothing to search for. */
export function looksConversational(message: string): boolean {
  // A list marker ("1.", "-", "•") at the start of a line is layout, not words.
  const text = message.replace(/^\s*(?:[-*+•]|\d{1,3}[.)])\s+/gm, '').trim();
  if (!text || text.length > 300) return false;
  if (HOW_TO.test(text) && PRODUCT.test(text)) return true;
  let rest = text;
  let matched = false;
  for (const cue of CUES) {
    const next = rest.replace(cue, ' ');
    if (next !== rest) {
      matched = true;
      rest = next;
    }
  }
  if (!matched) return false;
  return (rest.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? []).every(
    (word) => FILLER.has(word) || word.length === 1,
  );
}
