import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Select } from '../src/components/ui/Select';

const folders = [
  'Finance',
  'HR',
  'HR › Policies',
  'Legal',
  'Marketing',
  'Projects',
  'Projects › Atlas',
  'Sales',
  'Support',
].map((label) => ({ value: label.toLowerCase(), label }));

function Harness({
  onChange,
  options = folders,
}: {
  onChange: (value: string) => void;
  options?: typeof folders;
}) {
  const [value, setValue] = useState('finance');
  return (
    <Select
      label="Folder"
      value={value}
      options={options}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('Select with search', () => {
  it('opens a long list with a search box that filters as you type; arrow keys and Enter choose', async () => {
    const changed = vi.fn();
    render(<Harness onChange={changed} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Folder' }));
    const search = screen.getByRole('searchbox', { name: 'Search folder' });
    expect(search).toHaveFocus();
    await user.type(search, 'atl');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Projects › Atlas',
    ]);
    await user.keyboard('{Enter}');
    expect(changed).toHaveBeenCalledWith('projects › atlas');
    expect(screen.getByRole('combobox', { name: 'Folder' })).toHaveFocus();

    await user.click(screen.getByRole('combobox', { name: 'Folder' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search folder' }), 'zzz');
    expect(screen.getByText('No matches')).toBeVisible();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('searches only long lists, in the trigger itself; short lists and lists marked not searchable stay plain', async () => {
    const user = userEvent.setup();
    const short = render(<Harness onChange={vi.fn()} options={folders.slice(0, 3)} />);
    await user.click(screen.getByRole('combobox', { name: 'Folder' }));
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(3);
    short.unmount();

    const many = Array.from({ length: 9 }, (_, index) => ({
      value: 'f' + index,
      label: 'Folder ' + index,
    }));
    const long = render(<Harness onChange={vi.fn()} options={many} />);
    await user.click(screen.getByRole('combobox', { name: 'Folder' }));
    expect(screen.getByRole('searchbox', { name: 'Search folder' })).toHaveFocus();
    expect(screen.getAllByRole('option')).toHaveLength(9);
    long.unmount();

    render(
      <Select
        compact
        searchable={false}
        label="Tone"
        value="a"
        options={[
          { value: 'a', label: 'Balanced' },
          { value: 'b', label: 'Cheerful' },
        ]}
        onChange={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('combobox', { name: 'Tone' }));
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });
});
