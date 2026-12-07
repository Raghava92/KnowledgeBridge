import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { matchRanges, matchesSearch } from '../src/domain/search';
import { PasswordInput } from '../src/components/ui/PasswordInput';

describe('shared search matching', () => {
  it('finds every typed word in any order, ignoring case and accents, and marks exactly those words', () => {
    const text = 'Desktop Notifications for the Café team';
    expect(matchesSearch(text, 'cafe notif')).toBe(true);
    const marks = matchRanges(text, 'cafe notif').map(([start, end]) => text.slice(start, end));
    expect(marks).toEqual(['Notif', 'Café']);
  });

  it('marks a plural by its base word and never returns overlapping ranges', () => {
    const text = 'employee employees';
    const ranges = matchRanges(text, 'employees employee');
    expect(ranges.map(([start, end]) => text.slice(start, end))).toEqual(['employee', 'employees']);
    for (let index = 1; index < ranges.length; index += 1)
      expect(ranges[index]![0]).toBeGreaterThanOrEqual(ranges[index - 1]![1]);
  });

  it('returns nothing for an empty search', () => {
    expect(matchRanges('anything', '   ')).toEqual([]);
  });
});

describe('secret box', () => {
  it('shows and hides what was typed with the eye button and hides it again when focus leaves', async () => {
    const user = userEvent.setup();
    render(
      <>
        <label>
          Secret
          <PasswordInput />
        </label>
        <button type="button">Elsewhere</button>
      </>,
    );
    const box = screen.getByLabelText('Secret');
    await user.type(box, 'abc');
    expect(box).toHaveAttribute('type', 'password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(box).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(box).toHaveAttribute('type', 'password');
  });

  it('is a plain text box when not masked', () => {
    render(
      <label>
        Name
        <PasswordInput masked={false} />
      </label>,
    );
    expect(screen.getByLabelText('Name')).toHaveAttribute('type', 'text');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
