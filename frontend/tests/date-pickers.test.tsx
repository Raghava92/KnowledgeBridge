import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DateField, TimeField, shownDate, shownTime } from '../src/components/ui/DateTimeFields';

function Both({
  start = '2026-10-26',
  time = '17:05',
  min,
}: {
  start?: string;
  time?: string;
  min?: string;
}) {
  const [date, setDate] = useState(start);
  const [clock, setClock] = useState(time);
  return (
    <div>
      <DateField value={date} onChange={setDate} min={min} />
      <TimeField value={clock} onChange={setClock} />
      <output aria-label="chosen">{date + ' ' + clock}</output>
    </div>
  );
}

describe('formatting', () => {
  it('shows dates as 09-Mar-2027 and times as 5:05 PM', () => {
    expect(shownDate('2027-03-09')).toBe('09-Mar-2027');
    expect(shownTime('17:05')).toBe('5:05 PM');
    expect(shownTime('00:30')).toBe('12:30 AM');
    expect(shownTime('12:00')).toBe('12:00 PM');
    expect(shownDate('')).toBe('');
  });
});

describe('the date field', () => {
  it('opens a calendar, picks a day with the mouse and closes', async () => {
    const user = userEvent.setup();
    render(<Both />);
    expect(screen.getByLabelText('Date')).toHaveValue('26-Oct-2026');
    await user.click(screen.getByRole('button', { name: 'Open calendar for date' }));
    const calendar = await screen.findByRole('dialog', { name: 'Calendar' });
    expect(within(calendar).getByText('October 2026')).toBeVisible();
    await user.click(within(calendar).getByRole('button', { name: '29 October 2026' }));
    expect(screen.queryByRole('dialog', { name: 'Calendar' })).toBeNull();
    expect(screen.getByLabelText('chosen')).toHaveTextContent('2026-10-29');
  });
  it('moves between months and jumps to today', async () => {
    const user = userEvent.setup();
    render(<Both />);
    await user.click(screen.getByRole('button', { name: 'Open calendar for date' }));
    const calendar = await screen.findByRole('dialog', { name: 'Calendar' });
    await user.click(within(calendar).getByRole('button', { name: 'Next month' }));
    expect(within(calendar).getByText('November 2026')).toBeVisible();
    await user.click(within(calendar).getByRole('button', { name: '9 November 2026' }));
    expect(screen.getByLabelText('chosen')).toHaveTextContent('2026-11-09');
  });
  it('takes a typed date in any of the formats and ignores nonsense', async () => {
    render(<Both />);
    const field = screen.getByLabelText('Date');
    for (const [typed, iso] of [
      ['09-mar-2027', '2027-03-09'],
      ['25/12/2026', '2026-12-25'],
      ['2027-01-15', '2027-01-15'],
      ['3 April 2027', '2027-04-03'],
    ] as const) {
      fireEvent.change(field, { target: { value: typed } });
      expect(screen.getByLabelText('chosen')).toHaveTextContent(iso);
    }
    fireEvent.change(field, { target: { value: '31-feb-2027' } });
    expect(screen.getByLabelText('chosen')).toHaveTextContent('2027-04-03');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    fireEvent.blur(field);
    expect(field).toHaveValue('03-Apr-2027');
  });
  it('does not offer days before the earliest allowed', async () => {
    const user = userEvent.setup();
    render(<Both min="2026-10-26" />);
    await user.click(screen.getByRole('button', { name: 'Open calendar for date' }));
    const calendar = await screen.findByRole('dialog', { name: 'Calendar' });
    expect(within(calendar).getByRole('button', { name: '25 October 2026' })).toBeDisabled();
    expect(within(calendar).getByRole('button', { name: '26 October 2026' })).toBeEnabled();
  });
  it('closes on Escape and moves with the arrow keys', async () => {
    const user = userEvent.setup();
    render(<Both />);
    await user.click(screen.getByRole('button', { name: 'Open calendar for date' }));
    const calendar = await screen.findByRole('dialog', { name: 'Calendar' });
    const day = within(calendar).getByRole('button', { name: '26 October 2026' });
    day.focus();
    await user.keyboard('{ArrowRight}');
    // Wait for focus to land on the next day before choosing it, then for the choice to show.
    await waitFor(() =>
      expect(within(calendar).getByRole('button', { name: '27 October 2026' })).toHaveFocus(),
    );
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByLabelText('chosen')).toHaveTextContent('2026-10-27'));
    await user.click(screen.getByRole('button', { name: 'Open calendar for date' }));
    await screen.findByRole('dialog', { name: 'Calendar' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Calendar' })).toBeNull();
  });
});

describe('the time field', () => {
  it('shows the whole time with AM or PM and never cuts it', () => {
    render(<Both time="17:05" />);
    expect(screen.getByLabelText('Time')).toHaveValue('5:05 PM');
  });
  it('takes 5 PM, 5:15 pm, 5.15 AM, 5.00 AM and 17:30', () => {
    render(<Both />);
    const field = screen.getByLabelText('Time');
    for (const [typed, value] of [
      ['6 PM', '18:00'],
      ['5:15 pm', '17:15'],
      ['5.15 AM', '05:15'],
      ['5.00 AM', '05:00'],
      ['17:30', '17:30'],
      ['12 am', '00:00'],
    ] as const) {
      fireEvent.change(field, { target: { value: typed } });
      expect(screen.getByLabelText('chosen')).toHaveTextContent(value);
    }
  });
  it('picks hour, minute and AM or PM from lists', async () => {
    const user = userEvent.setup();
    render(<Both time="09:00" />);
    await user.click(screen.getByRole('button', { name: 'Open clock for time' }));
    const clock = await screen.findByRole('dialog', { name: 'Clock' });
    await user.click(
      within(within(clock).getByRole('listbox', { name: 'Hour' })).getByRole('option', {
        name: '6',
      }),
    );
    await user.click(
      within(within(clock).getByRole('listbox', { name: 'Minute' })).getByRole('option', {
        name: '45',
      }),
    );
    await user.click(
      within(within(clock).getByRole('listbox', { name: 'AM or PM' })).getByRole('option', {
        name: 'PM',
      }),
    );
    expect(screen.getByLabelText('chosen')).toHaveTextContent('18:45');
    expect(screen.getByLabelText('Time')).toHaveValue('6:45 PM');
  });
});
