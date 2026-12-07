import { describe, expect, it } from 'vitest';
import { parseReminder } from '../src/domain/reminderCommand';
import { dateValue, findTypedDate, momentFrom, usableMoment } from '../src/domain/reminderWhen';

describe('dates typed in a reminder', () => {
  it('reads dd-mon-yyyy in any case and with spaces or slashes', () => {
    for (const text of [
      '09-mar-2027',
      '09-MAR-2027',
      '9 March 2027',
      '09/mar/2027',
      'Mar 9, 2027',
    ]) {
      expect(findTypedDate(text), text).toMatchObject({ year: 2027, month: 3, day: 9 });
    }
  });
  it('reads numeric dates by what is possible, and by the browser order when both ways fit', () => {
    expect(findTypedDate('25/12/2026')).toMatchObject({ month: 12, day: 25 });
    expect(findTypedDate('12/25/2026')).toMatchObject({ month: 12, day: 25 });
    expect(findTypedDate('03/09/2027', false)).toMatchObject({ month: 3, day: 9 });
    expect(findTypedDate('03/09/2027', true)).toMatchObject({ month: 9, day: 3 });
    expect(findTypedDate('2027-03-09')).toMatchObject({ month: 3, day: 9 });
  });
  it('refuses dates that do not exist', () => {
    expect(findTypedDate('31-feb-2027')).toBeNull();
    expect(findTypedDate('13/13/2027')).toBeNull();
    expect(findTypedDate('some words 5 min')).toBeNull();
  });
  it('is found inside a /rem command without disturbing the time words', () => {
    const command = parseReminder('/rem "renew licence" 09-mar-2027')!;
    expect(command.message).toBe('renew licence');
    expect(command.date).toMatchObject({ year: 2027, month: 3, day: 9 });
    expect(command.seconds).toBeNull();
    expect(parseReminder('/rem "x" 5 min')!.date).toBeNull();
  });
  it('understands days and weeks', () => {
    expect(parseReminder('/rem "x" 10 days')!.seconds).toBe(864_000);
    expect(parseReminder('/rem "x" 5 days')!.seconds).toBe(432_000);
    expect(parseReminder('/rem "x" 1 day')!.seconds).toBe(86_400);
    expect(parseReminder('/rem "x" 2 weeks')!.seconds).toBe(1_209_600);
    expect(parseReminder('/rem "x" 1 day 2 hr')!.seconds).toBe(93_600);
  });
  it('turns a date and a time into one moment and limits it to a year', () => {
    const now = new Date(2026, 9, 24, 12, 0).getTime();
    const moment = momentFrom('2027-03-09', '09:30');
    expect(moment).toBe(new Date(2027, 2, 9, 9, 30).getTime());
    expect(usableMoment(moment, now)).toBe(true);
    expect(usableMoment(momentFrom('2028-03-09', '09:30'), now)).toBe(false);
    expect(usableMoment(now + 1000, now)).toBe(false);
    expect(momentFrom('2027-02-31', '09:30')).toBeNull();
    expect(momentFrom('', '09:30')).toBeNull();
    expect(dateValue(new Date(2027, 2, 9))).toBe('2027-03-09');
  });
});

describe('dates typed without a year', () => {
  const today = new Date(2026, 10, 18);
  it('reads 04 Dec, 4th Dec, 1st/2nd/3rd Dec and Dec 4th in the current year', () => {
    for (const text of [
      '04 Dec',
      '4 Dec',
      '4th Dec',
      '4th of December',
      'Dec 4',
      'Dec 4th',
      'December 04',
    ]) {
      expect(findTypedDate('call the vendor ' + text, true, today), text).toMatchObject({
        year: 2026,
        month: 12,
        day: 4,
      });
    }
    expect(findTypedDate('1st Dec', true, today)).toMatchObject({ year: 2026, month: 12, day: 1 });
    expect(findTypedDate('2nd Dec', true, today)).toMatchObject({ year: 2026, month: 12, day: 2 });
    expect(findTypedDate('3rd Dec', true, today)).toMatchObject({ year: 2026, month: 12, day: 3 });
  });
  it('moves a day that already passed to next year and keeps a typed year', () => {
    expect(findTypedDate('4 Jan', true, today)).toMatchObject({ year: 2027, month: 1, day: 4 });
    expect(findTypedDate('4th Dec 2028', true, today)).toMatchObject({
      year: 2028,
      month: 12,
      day: 4,
    });
  });
  it('does not read ordinary words as months', () => {
    expect(findTypedDate('marketing 4 slides', true, today)).toBeNull();
    expect(findTypedDate('mon 4', true, today)).toBeNull();
  });
});
