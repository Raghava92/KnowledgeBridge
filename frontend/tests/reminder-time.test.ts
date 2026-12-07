import { describe, expect, it } from 'vitest';
import { parseReminder } from '../src/domain/reminderCommand';
import {
  addMonths,
  findAnchor,
  findClock,
  needsCalendar,
  resolveMoment,
} from '../src/domain/reminderWhen';
import type { WhenWords } from '../src/domain/reminderWhen';

const words = (text: string): WhenWords => {
  const command = parseReminder(text)!;
  return {
    seconds: command.seconds,
    months: command.months,
    date: command.date,
    clock: command.clock,
    anchor: command.anchor,
  };
};
// Saturday 24 October 2026, 14:30 local time
const now = new Date(2026, 9, 24, 14, 30, 0).getTime();
const at = (y: number, m: number, d: number, h = 0, min = 0) =>
  new Date(y, m - 1, d, h, min).getTime();

describe('times of day', () => {
  it('reads AM and PM with or without a space, a dot or a colon', () => {
    const cases: Array<[string, number, number]> = [
      ['6 PM', 18, 0],
      ['6pm', 18, 0],
      ['6 p.m.', 18, 0],
      ['5 AM', 5, 0],
      ['5:00 AM', 5, 0],
      ['5.00 AM', 5, 0],
      ['5.15 PM', 17, 15],
      ['5:15 PM', 17, 15],
      ['5.15pm', 17, 15],
      ['12 AM', 0, 0],
      ['12 PM', 12, 0],
      ['12:30 am', 0, 30],
      ['11:59 PM', 23, 59],
    ];
    for (const [text, hour, minute] of cases)
      expect(findClock(text), text).toMatchObject({ hour, minute });
  });
  it('reads a 24-hour time after "at"', () => {
    expect(findClock('at 17:30')).toMatchObject({ hour: 17, minute: 30 });
    expect(findClock('at 9.05')).toMatchObject({ hour: 9, minute: 5 });
  });
  it('does not take other numbers for a time', () => {
    for (const text of [
      '13 pm',
      '5:75 pm',
      '09-mar-2027',
      '03/09/2027',
      '10 days',
      '30 sec',
      '5 min',
    ])
      expect(findClock(text), text).toBeNull();
  });
});

describe("the command from the owner's screenshot", () => {
  it('uses the tagged chat as the task and finds both the day count and the time', () => {
    const command = parseReminder(
      '/rem @chat:"How many annual leave days do employees" in 3 days at 6 PM',
    )!;
    expect(command.message).toBe('How many annual leave days do employees');
    expect(command.messageFromTag).toBe(true);
    expect(command.tags).toEqual([
      { kind: 'chat', title: 'How many annual leave days do employees' },
    ]);
    expect(command.seconds).toBe(3 * 86_400);
    expect(command.clock).toMatchObject({ hour: 18, minute: 0 });
    expect(resolveMoment(words('/rem @chat:"X" in 3 days at 6 PM'), now)).toBe(
      at(2026, 10, 27, 18, 0),
    );
  });
  it('keeps a written task when a tag is present too', () => {
    const command = parseReminder('/rem "call finance" @note:"Budget" in 2 days at 5.15 PM')!;
    expect(command.message).toBe('call finance');
    expect(command.messageFromTag).toBe(false);
    expect(resolveMoment(words('/rem "x" in 2 days at 5.15 PM'), now)).toBe(
      at(2026, 10, 26, 17, 15),
    );
  });
  it('works with in, on, at, by or no connecting word', () => {
    for (const text of [
      '/rem "x" in 3 days at 6 PM',
      '/rem "x" 3 days 6 PM',
      '/rem "x" 3 days by 6pm',
      '/rem "x" on 3 days at 6:00 pm',
    ])
      expect(resolveMoment(words(text), now), text).toBe(at(2026, 10, 27, 18, 0));
  });
});

describe('weeks, months and named days', () => {
  it('understands a week, a month and the plural forms', () => {
    expect(resolveMoment(words('/rem "x" in a week'), now)).toBe(now + 7 * 86_400_000);
    expect(resolveMoment(words('/rem "x" next week'), now)).toBe(now + 7 * 86_400_000);
    expect(resolveMoment(words('/rem "x" in 2 weeks'), now)).toBe(now + 14 * 86_400_000);
    expect(resolveMoment(words('/rem "x" in a month'), now)).toBe(at(2026, 11, 24, 14, 30));
    expect(resolveMoment(words('/rem "x" next month'), now)).toBe(at(2026, 11, 24, 14, 30));
    expect(resolveMoment(words('/rem "x" in 2 months'), now)).toBe(at(2026, 12, 24, 14, 30));
    expect(resolveMoment(words('/rem "x" in 2 months at 9 AM'), now)).toBe(at(2026, 12, 24, 9, 0));
    expect(resolveMoment(words('/rem "x" in an hour'), now)).toBe(now + 3_600_000);
  });
  it('counts months on the calendar, not as 30 days', () => {
    expect(addMonths(at(2027, 1, 31, 10), 1)).toBe(at(2027, 2, 28, 10));
    expect(addMonths(at(2028, 1, 31, 10), 1)).toBe(at(2028, 2, 29, 10));
    expect(addMonths(at(2026, 11, 30, 10), 3)).toBe(at(2027, 2, 28, 10));
  });
  it('knows today, tomorrow and weekdays', () => {
    expect(resolveMoment(words('/rem "x" tomorrow at 5:15 pm'), now)).toBe(
      at(2026, 10, 25, 17, 15),
    );
    expect(resolveMoment(words('/rem "x" tomorrow'), now)).toBe(at(2026, 10, 25, 9, 0));
    expect(resolveMoment(words('/rem "x" today at 11 pm'), now)).toBe(at(2026, 10, 24, 23, 0));
    expect(resolveMoment(words('/rem "x" on Monday'), now)).toBe(at(2026, 10, 26, 9, 0));
    expect(resolveMoment(words('/rem "x" next saturday at 8 am'), now)).toBe(
      at(2026, 10, 31, 8, 0),
    );
    expect(findAnchor('see you on Friday')).toMatchObject({ kind: 'weekday', weekday: 5 });
  });
  it('puts a time of day alone on today, or on tomorrow when it has passed', () => {
    expect(resolveMoment(words('/rem "x" at 6 PM'), now)).toBe(at(2026, 10, 24, 18, 0));
    expect(resolveMoment(words('/rem "x" at 9 AM'), now)).toBe(at(2026, 10, 25, 9, 0));
  });
  it('puts a typed date at 09:00, or at the typed time', () => {
    expect(resolveMoment(words('/rem "x" 09-mar-2027'), now)).toBe(at(2027, 3, 9, 9, 0));
    expect(resolveMoment(words('/rem "x" 09-mar-2027 at 5:15 PM'), now)).toBe(
      at(2027, 3, 9, 17, 15),
    );
    expect(resolveMoment(words('/rem "x" on 25/12/2026 6.30 am'), now)).toBe(
      at(2026, 12, 25, 6, 30),
    );
  });
  it('keeps short waits as they were', () => {
    expect(resolveMoment(words('/rem "x" 30 sec'), now)).toBe(now + 30_000);
    expect(resolveMoment(words('/rem "x" 1 hr 30 min'), now)).toBe(now + 5_400_000);
    expect(resolveMoment(words('/rem "x"'), now)).toBeNull();
  });
  it('opens the calendar for dates, days, clock times, months and long waits only', () => {
    for (const text of [
      '/rem "x" 09-mar-2027',
      '/rem "x" tomorrow',
      '/rem "x" at 6 PM',
      '/rem "x" in a month',
      '/rem "x" 2 days',
    ])
      expect(needsCalendar(words(text)), text).toBe(true);
    for (const text of ['/rem "x" 30 sec', '/rem "x" 5 min', '/rem "x" 1 hr', '/rem "x"'])
      expect(needsCalendar(words(text)), text).toBe(false);
  });
});
