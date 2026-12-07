import { findAnchor, findClock, findTypedDate } from './reminderWhen';
import type { Anchor, Clock, TypedDate } from './reminderWhen';

/**
 * The chat-box reminder command:  /rem "task" 30 sec   /rem "task" 5 min   /rem "task" 1 hr 30 min
 * Tags attach a chat, a note or any page:   @chat:"Leave questions"   @note:"Weekly plan"   @page:"Analytics"
 * (typing @ opens a pick list of all three; pages include knowledge folders, items and every settings section).
 * A day count (10 days, 2 weeks, a month), a date (09-mar-2027, 03/09/2027), a day (tomorrow, Monday) and a time of day (6 PM, 5:15 pm, 5.15 AM, at 17:30)
 * can replace or follow the time, with any words between (in, on, at, by); the chat box then shows a calendar.
 * The spaces and the words sec, min and hr matter. Without a time the chat box shows a timer (hours, minutes, seconds).
 */
export type TagKind = 'chat' | 'note' | 'page';
export type ReminderTag = { kind: TagKind; title: string };
export type ReminderPick = { kind: TagKind | 'any'; filter: string; start: number };
export type ReminderCommand = {
  /** The text between the quotes; null until a quote is opened. */
  message: string | null;
  /** True while the closing quote has not been typed yet. */
  open: boolean;
  /** The time asked for, in seconds, or null when none was typed. */
  seconds: number | null;
  /** A calendar date that was typed (09-mar-2027, 03/09/2027), or null. */
  date: TypedDate | null;
  /** Whole calendar months asked for ("2 months", "a month"). */
  months: number;
  /** A time of day (6 PM, 5:15 pm), or null. */
  clock: Clock | null;
  /** today, tomorrow or a weekday, or null. */
  anchor: Anchor | null;
  /** True when the message came from a tagged chat or note because no text was written between quotes. */
  messageFromTag: boolean;
  tags: ReminderTag[];
  /** An @ typed without a finished tag: the pick list is open for it ("any" lists chats and notes together). */
  picking: ReminderPick | null;
};

const unitSeconds: Record<string, number> = {
  s: 1,
  sec: 1,
  secs: 1,
  second: 1,
  seconds: 1,
  m: 60,
  min: 60,
  mins: 60,
  minute: 60,
  minutes: 60,
  h: 3600,
  hr: 3600,
  hrs: 3600,
  hour: 3600,
  hours: 3600,
  d: 86_400,
  day: 86_400,
  days: 86_400,
  w: 604_800,
  wk: 604_800,
  wks: 604_800,
  week: 604_800,
  weeks: 604_800,
};
const monthWords = /\b(\d+|a|an|one|next|this)\s*(months?)\b/gi;
const singular = /\b(a|an|next)\s+(second|minute|hour|day|week)\b/gi;
const singularSeconds: Record<string, number> = {
  second: 1,
  minute: 60,
  hour: 3600,
  day: 86_400,
  week: 604_800,
};
const quoted = /["“”]([^"“”]*)["“”]/;
const finished = /@(chats?|notes?|notebook|pages?|features?):["“”]([^"“”]*)["“”]/gi;
const tagKind = (word: string): TagKind =>
  word.startsWith('chat')
    ? 'chat'
    : word.startsWith('page') || word.startsWith('feature')
      ? 'page'
      : 'note';

export function isReminderText(text: string): boolean {
  return /^\s*\/rem(\s|$)/i.test(text);
}

/** A short name for a chat or note, used inside a tag: the first words, never a whole question. */
export function shortName(text: string, limit = 44): string {
  const flat = text
    .replace(/^\s*\d{1,2}[.)]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (flat.length <= limit) return flat;
  const cut = flat.slice(0, limit);
  return cut.slice(0, Math.max(12, cut.lastIndexOf(' '))).trim();
}

export function parseReminder(text: string): ReminderCommand | null {
  if (!isReminderText(text)) return null;
  const offset = /^\s*\/rem/i.exec(text)![0].length;
  const rest = text.slice(offset);
  // Tags are read first: the quotes inside @chat:"..." are the name of a chat, never the task.
  const tags: ReminderTag[] = [];
  const withoutTags = rest.replace(finished, (match, kind: string, title: string) => {
    tags.push({ kind: tagKind(kind.toLowerCase()), title: (title ?? '').trim() });
    return ' '.repeat(match.length);
  });
  const message = quoted.exec(withoutTags);
  const openQuote = !message && /["“]/.test(withoutTags);
  const blanked = message
    ? withoutTags.replace(message[0], ' '.repeat(message[0].length))
    : withoutTags;

  // An @ with no finished tag after it, at the end of what was typed, is being picked.
  let picking: ReminderPick | null = null;
  const pending = /@([A-Za-z]*)([^@"“”]*)$/.exec(blanked);
  if (pending && !pending[2]!.startsWith(':')) {
    const word = pending[1]!.toLowerCase();
    const after = pending[2]!;
    const kind = word.startsWith('chat')
      ? 'chat'
      : word.startsWith('note')
        ? 'note'
        : word.startsWith('page') || word.startsWith('feature')
          ? 'page'
          : 'any';
    const named = kind !== 'any';
    const filter = named ? after.trim() : (pending[1]! + after).trim();
    if (!(named && /^\s*\d/.test(after))) picking = { kind, filter, start: offset + pending.index };
  }
  const timed = picking ? blanked.slice(0, picking.start - offset) : blanked;

  // Dates, clock times, days and months are taken out of the text first so their numbers are never read as a wait.
  let scanned = timed;
  const blank = (found: { text: string } | null) => {
    if (found) scanned = scanned.replace(found.text, ' '.repeat(found.text.length));
  };
  const date = findTypedDate(scanned);
  blank(date);
  const clock = findClock(scanned);
  blank(clock);
  const anchor = findAnchor(scanned);
  blank(anchor);
  let months = 0;
  scanned = scanned.replace(monthWords, (match, count: string) => {
    const word = count.toLowerCase();
    months += /^\d+$/.test(word) ? Number(word) : 1;
    return ' '.repeat(match.length);
  });
  let seconds = 0;
  let found: boolean = false;
  scanned = scanned.replace(singular, (match, _a: string, unit: string) => {
    seconds += singularSeconds[unit.toLowerCase()] ?? 0;
    found = true;
    return ' '.repeat(match.length);
  });
  for (const match of scanned
    .replace(/^[^"“]*["“][^"“]*$/, '')
    .matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi)) {
    const unit = unitSeconds[match[2]!.toLowerCase()];
    if (unit === undefined) continue;
    seconds += Math.round(Number(match[1]) * unit);
    found = true;
  }
  // Without quotes the words that are not a time are the message: /rem me about the vendor call 4th Dec 5 pm
  const unquoted = message || openQuote ? '' : plainMessage(scanned);
  const typedMessage = message ? (message[1] ?? '').trim() : openQuote ? '' : unquoted || null;
  const fromTag = !openQuote && !typedMessage && tags.length > 0;
  return {
    message: fromTag ? tags[0]!.title : typedMessage,
    open: openQuote,
    seconds: found ? seconds : null,
    date,
    months,
    clock,
    anchor,
    messageFromTag: fromTag,
    tags,
    picking,
  };
}

/**
 * The message of an unquoted command: what is left once dates, times and waits are taken out, without a leading
 * "me about", "me to", "about" or "to" and without a dangling "on", "at", "in" or "by" at the end.
 */
function plainMessage(scanned: string): string {
  const withoutWaits = scanned.replace(
    /(\d+(?:\.\d+)?)\s*([a-z]+)/gi,
    (match, _n: string, unit: string) =>
      unitSeconds[unit.toLowerCase()] === undefined ? match : ' ',
  );
  let text = withoutWaits.replace(/\s+/g, ' ').trim();
  text = text.replace(/^(?:me\s+)?(?:about|to|that|of)\s+/i, '').replace(/^me\s+/i, '');
  const connector = '(?:on|at|in|by|for|after|before|from|this|next)';
  for (let previous = ''; previous !== text;) {
    previous = text;
    text = text
      .replace(new RegExp(`(?:^|[\\s,;:-]+)${connector}?[\\s,;:-]*$`, 'i'), '')
      .replace(new RegExp(`^${connector}(?:\\s+|$)`, 'i'), '')
      .trim();
  }
  return text;
}

/** The command text with the pending @ replaced by the chosen item. */
export function insertTag(
  text: string,
  picking: ReminderPick,
  kind: TagKind,
  title: string,
): string {
  return text.slice(0, picking.start) + '@' + kind + ':"' + title.replace(/["“”]/g, "'") + '" ';
}

/** "1 hr 30 min", for the confirmation and the hint. */
export function describeDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  return (
    [hours ? hours + ' hr' : '', minutes ? minutes + ' min' : '', rest ? rest + ' sec' : '']
      .filter(Boolean)
      .join(' ') || '0 sec'
  );
}
