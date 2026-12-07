/**
 * Dates typed in a reminder, such as /rem "renew licence" 09-mar-2027 or 03/09/2027 or 10 days. The chat box and the note menu
 * show the date they understood in a calendar, so a wrong reading is always visible and can be changed there.
 */
export type TypedDate = { year: number; month: number; day: number; text: string };

export const MAX_REMINDER_DAYS = 365;
export const DEFAULT_REMINDER_HOUR = 9;

const monthNames = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];
const fullMonths = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
/** 1 to 12 for a month name or its start (Dec, Decem, December, Sept); 0 for any other word ("marketing" is not March). */
const monthIndex = (word: string) => {
  const lower = word.toLowerCase();
  const index = monthNames.indexOf(lower.slice(0, 3));
  return index >= 0 && lower.length >= 3 && fullMonths[index]!.startsWith(lower) ? index + 1 : 0;
};

/** Whether this browser writes the day before the month (dd/mm/yyyy) or after it (mm/dd/yyyy). Used only when a date could be read both ways. */
export function dayFirst(): boolean {
  try {
    const parts = new Intl.DateTimeFormat(undefined, {
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    }).formatToParts(new Date(2000, 10, 25));
    return (
      parts.findIndex((part) => part.type === 'day') <
      parts.findIndex((part) => part.type === 'month')
    );
  } catch {
    return false;
  }
}

function real(year: number, month: number, day: number): boolean {
  if (year < 1970 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(year, month - 1, day);
  return check.getFullYear() === year && check.getMonth() === month - 1 && check.getDate() === day;
}

/** A day number with an optional ordinal ending: 4, 04, 4th, 1st, 2nd, 3rd. */
const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th)?`;
/** Year 0 means "not typed": the year is filled in from today (see {@link findTypedDate}). */
type Reader = (match: RegExpExecArray, first: boolean) => [number, number, number];
const patterns: Array<{ expression: RegExp; read: Reader }> = [
  // 09-mar-2027, 9 March 2027, 4th Dec 2026, 09/mar/2027
  {
    expression: new RegExp(
      String.raw`(?<![\w/])${DAY}(?:\s+of)?[-\s/.]([A-Za-z]{3,9})\.?[-\s/.,]*(\d{4})(?![\w])`,
      'gi',
    ),
    read: (m) => [Number(m[3]), monthIndex(m[2]!), Number(m[1])],
  },
  // Mar 9, 2027 / Dec 4th 2026
  {
    expression: new RegExp(
      String.raw`(?<![\w/])([A-Za-z]{3,9})\.?\s+${DAY},?\s+(\d{4})(?![\w])`,
      'gi',
    ),
    read: (m) => [Number(m[3]), monthIndex(m[1]!), Number(m[2])],
  },
  // 2027-03-09
  {
    expression: /(?<![\w/])(\d{4})-(\d{1,2})-(\d{1,2})(?![\w])/g,
    read: (m) => [Number(m[1]), Number(m[2]), Number(m[3])],
  },
  // 03/09/2027 or 09/03/2027 (also - and . between the numbers)
  {
    expression: /(?<![\w/])(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?![\w])/g,
    read: (m, first) => {
      const a = Number(m[1]);
      const b = Number(m[2]);
      const year = Number(m[3]);
      if (a > 12) return [year, b, a];
      if (b > 12) return [year, a, b];
      return first ? [year, b, a] : [year, a, b];
    },
  },
  // Without a year: 04 Dec, 4th Dec, 4 December, 4th of December, 4-dec
  {
    expression: new RegExp(
      String.raw`(?<![\w/])${DAY}(?:\s+of)?[-\s/.]([A-Za-z]{3,9})\.?(?![\w])`,
      'gi',
    ),
    read: (m) => [0, monthIndex(m[2]!), Number(m[1])],
  },
  // Without a year: Dec 4, Dec 4th, December 04
  {
    expression: new RegExp(String.raw`(?<![\w/])([A-Za-z]{3,9})\.?\s+${DAY}(?![\w:.])`, 'gi'),
    read: (m) => [0, monthIndex(m[1]!), Number(m[2])],
  },
];

/**
 * The first date found in the text, and the exact characters it was read from. Nothing is returned for an impossible
 * date such as 31-feb-2027. A date typed without a year (4 Dec, 4th Dec, Dec 4) gets this year, or next year when that
 * day has already passed, so a reminder never lands in the past; a typed year always wins.
 */
export function findTypedDate(
  text: string,
  preferDayFirst: boolean = dayFirst(),
  today: Date = new Date(),
): TypedDate | null {
  for (const { expression, read } of patterns) {
    expression.lastIndex = 0;
    for (const match of text.matchAll(expression)) {
      const [typedYear, month, day] = read(match as RegExpExecArray, preferDayFirst);
      let year = typedYear;
      if (!year) {
        year = today.getFullYear();
        const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
        if (real(year, month, day) && new Date(year, month - 1, day) < start) year += 1;
      }
      if (real(year, month, day)) return { year, month, day, text: match[0] };
    }
  }
  return null;
}

const pad = (value: number) => String(value).padStart(2, '0');
/** The value a date field wants (yyyy-mm-dd, local). */
export const dateValue = (date: Date) =>
  date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
/** The value a time field wants (hh:mm, local). */
export const timeValue = (date: Date) => pad(date.getHours()) + ':' + pad(date.getMinutes());

/** A date field value and a time field value as one moment in local time, or null when either is missing or impossible. */
export function momentFrom(dateText: string, timeText: string): number | null {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  const time = /^(\d{2}):(\d{2})$/.exec(timeText);
  if (!date || !time) return null;
  const [year, month, day] = [Number(date[1]), Number(date[2]), Number(date[3])];
  if (!real(year, month, day)) return null;
  const hour = Number(time[1]);
  const minute = Number(time[2]);
  if (hour > 23 || minute > 59) return null;
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
}

/** Whether a moment can be used for a reminder: at least 5 seconds away and at most a year. */
export function usableMoment(moment: number | null, now = Date.now()): moment is number {
  return moment !== null && moment - now >= 5000 && moment - now <= MAX_REMINDER_DAYS * 86_400_000;
}

/** "Mar 9, 2027, 9:00 AM", for a confirmation or a hint. */
export function describeMoment(moment: number): string {
  const date = new Date(moment);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** A time of day written as 6 PM, 6pm, 5:15 PM, 5.15 pm, 5.00 AM or (after "at") 17:30. */
export type Clock = { hour: number; minute: number; text: string };

export function findClock(text: string): Clock | null {
  const meridiem = /(?<![\w.:/-])(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?m\.?(?![a-z])/i.exec(text);
  if (meridiem) {
    const hour12 = Number(meridiem[1]);
    const minute = Number(meridiem[2] ?? '0');
    if (hour12 >= 1 && hour12 <= 12 && minute <= 59) {
      const pm = meridiem[3]!.toLowerCase() === 'p';
      return { hour: (hour12 % 12) + (pm ? 12 : 0), minute, text: meridiem[0] };
    }
  }
  const twentyFour = /\b(?:at|@)\s+(\d{1,2})[:.](\d{2})(?![\d:.]|\s*[ap]\.?m)/i.exec(text);
  if (twentyFour) {
    const hour = Number(twentyFour[1]);
    const minute = Number(twentyFour[2]);
    if (hour <= 23 && minute <= 59) return { hour, minute, text: twentyFour[0] };
  }
  return null;
}

const weekdayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/** today, tomorrow or a weekday name ("on Monday", "next friday"): the day the reminder is for. */
export type Anchor = { kind: 'today' | 'tomorrow' | 'weekday'; weekday?: number; text: string };

export function findAnchor(text: string): Anchor | null {
  const word =
    /\b(?:(next|this)\s+)?(today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(
      text,
    );
  if (!word) return null;
  const name = word[2]!.toLowerCase();
  if (name === 'today' || name === 'tomorrow') return { kind: name, text: word[0] };
  return { kind: 'weekday', weekday: weekdayNames.indexOf(name), text: word[0] };
}

/** The calendar month count in "2 months", "a month", "next month" (months have different lengths, so they are counted on the calendar). */
export function addMonths(moment: number, months: number): number {
  const date = new Date(moment);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, last));
  return date.getTime();
}

/** What a typed reminder asks for, enough to work out the moment. */
export type WhenWords = {
  seconds: number | null;
  months: number;
  date: TypedDate | null;
  clock: Clock | null;
  anchor: Anchor | null;
};

/** Whether the chat box should open the calendar for these words (a date, a day, a clock time, or a wait of a day or more). */
export function needsCalendar(words: WhenWords): boolean {
  return Boolean(
    words.date ||
    words.anchor ||
    words.clock ||
    words.months > 0 ||
    (words.seconds !== null && words.seconds >= 86_400),
  );
}

/**
 * The moment the words mean, or null when they say nothing about time.
 * A date or a day without a time of day means 09:00; "in 10 days" keeps the clock time of now; "at 6 PM" alone is today, or tomorrow when 6 PM has passed.
 */
export function resolveMoment(words: WhenWords, now = Date.now()): number | null {
  const today = new Date(now);
  const at = (day: Date, hour: number, minute: number) =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute, 0, 0).getTime();
  const clock = words.clock;
  if (words.date)
    return at(
      new Date(words.date.year, words.date.month - 1, words.date.day),
      clock?.hour ?? DEFAULT_REMINDER_HOUR,
      clock?.minute ?? 0,
    );
  if (words.anchor) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    if (words.anchor.kind === 'tomorrow') day.setDate(day.getDate() + 1);
    if (words.anchor.kind === 'weekday') {
      const ahead = ((words.anchor.weekday ?? 0) - day.getDay() + 7) % 7;
      day.setDate(day.getDate() + (ahead === 0 ? 7 : ahead));
    }
    const fallback =
      words.anchor.kind === 'today' && !clock
        ? { hour: today.getHours(), minute: today.getMinutes() + 5 }
        : { hour: DEFAULT_REMINDER_HOUR, minute: 0 };
    return at(day, clock?.hour ?? fallback.hour, clock?.minute ?? fallback.minute);
  }
  const wait = (words.seconds ?? 0) * 1000;
  if (words.months > 0 || (words.seconds !== null && words.seconds >= 86_400)) {
    const target = addMonths(now, words.months) + wait;
    if (!clock) return target;
    const day = new Date(target);
    return at(day, clock.hour, clock.minute);
  }
  if (words.seconds !== null) return now + wait;
  if (clock) {
    const first = at(today, clock.hour, clock.minute);
    return first - now >= 5000 ? first : first + 86_400_000;
  }
  return null;
}
