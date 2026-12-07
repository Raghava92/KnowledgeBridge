import { describe, expect, it } from 'vitest';
import {
  describeDuration,
  insertTag,
  parseReminder,
  shortName,
} from '../src/domain/reminderCommand';

describe('the /rem command', () => {
  it('reads the message and the time', () => {
    expect(parseReminder('/rem "task 1"  30 sec')).toMatchObject({
      message: 'task 1',
      seconds: 30,
      open: false,
      tags: [],
    });
    expect(parseReminder('/rem "task 2" 5 min')).toMatchObject({ message: 'task 2', seconds: 300 });
    expect(parseReminder('/rem "task 3" 1 hr')).toMatchObject({ message: 'task 3', seconds: 3600 });
    expect(parseReminder('/rem "call" 1 hr 30 min 10 sec')).toMatchObject({ seconds: 5410 });
    expect(parseReminder('/rem "no time yet"')).toMatchObject({
      message: 'no time yet',
      seconds: null,
    });
    expect(parseReminder('/rem ""')).toMatchObject({ message: '', open: false, seconds: null });
    expect(parseReminder('/rem "half writ')).toMatchObject({
      message: '',
      open: true,
      seconds: null,
    });
    expect(parseReminder('hello')).toBeNull();
  });
  it('reads finished tags and opens the pick list for an unfinished @', () => {
    expect(parseReminder('/rem "x" 5 min @chat:"Leave policy" @note:"Plan"')).toMatchObject({
      seconds: 300,
      tags: [
        { kind: 'chat', title: 'Leave policy' },
        { kind: 'note', title: 'Plan' },
      ],
      picking: null,
    });
    expect(parseReminder('/rem "x" @chat')?.picking).toMatchObject({ kind: 'chat', filter: '' });
    expect(parseReminder('/rem "x" @notes pla')?.picking).toMatchObject({
      kind: 'note',
      filter: 'pla',
    });
    expect(parseReminder('/rem "x" @')?.picking).toMatchObject({ kind: 'any', filter: '' });
    expect(parseReminder('/rem "x" @lea')?.picking).toMatchObject({ kind: 'any', filter: 'lea' });
    expect(parseReminder('/rem "x" @chat 30 sec')?.picking).toBeNull();
    expect(parseReminder('/rem "x" @chat:"A" ')?.picking).toBeNull();
  });
  it('puts a chosen item in place of the @ and names things briefly', () => {
    const picking = parseReminder('/rem "x" @chat lea')!.picking!;
    expect(insertTag('/rem "x" @chat lea', picking, 'chat', 'Leave policy')).toBe(
      '/rem "x" @chat:"Leave policy" ',
    );
    const any = parseReminder('/rem "x" 5 min @')!.picking!;
    expect(insertTag('/rem "x" 5 min @', any, 'note', 'Plan')).toBe('/rem "x" 5 min @note:"Plan" ');
    expect(describeDuration(5410)).toBe('1 hr 30 min 10 sec');
    expect(describeDuration(30)).toBe('30 sec');
    expect(
      shortName(
        '1. How many annual leave days do employees get? 2. How much leave can I carry over?',
      ).length,
    ).toBeLessThanOrEqual(44);
    expect(shortName('Weekly plan')).toBe('Weekly plan');
  });
});

describe('the /rem command without quotes', () => {
  it('reads "me about MESSAGE" with a date and a time', () => {
    const parsed = parseReminder('/rem me about the vendor call 4th Dec at 5 pm');
    expect(parsed).toMatchObject({ message: 'the vendor call', open: false, clock: { hour: 17 } });
    expect(parsed?.date).toMatchObject({ month: 12, day: 4 });
    expect(parseReminder('/rem me to renew the licence 2nd Dec')?.message).toBe(
      'renew the licence',
    );
    expect(parseReminder('/rem submit the report in 2 hr')).toMatchObject({
      message: 'submit the report',
      seconds: 7200,
    });
    expect(parseReminder('/rem ')?.message).toBeNull();
    expect(parseReminder('/rem 5 min')?.message).toBeNull();
  });
});

describe('@ tags for any page or feature', () => {
  it('reads @page tags and opens the page pick list', () => {
    expect(parseReminder('/rem "check costs" 2 hr @page:"Analytics"')).toMatchObject({
      seconds: 7200,
      tags: [{ kind: 'page', title: 'Analytics' }],
    });
    expect(parseReminder('/rem "x" @page ana')?.picking).toMatchObject({
      kind: 'page',
      filter: 'ana',
    });
    const picking = parseReminder('/rem "x" @page')!.picking!;
    expect(insertTag('/rem "x" @page', picking, 'page', 'HR policies')).toBe(
      '/rem "x" @page:"HR policies" ',
    );
    expect(parseReminder('/rem @page:"Runbooks" 4 Dec')).toMatchObject({
      message: 'Runbooks',
      messageFromTag: true,
    });
  });
});
