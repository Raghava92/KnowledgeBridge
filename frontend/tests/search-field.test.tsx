import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SearchField } from '../src/components/ui/SearchField';

describe('Search filters', () => {
  it('clears only the local filter and restores input focus without submitting', async () => {
    const user = userEvent.setup();
    const submitted = vi.fn();
    function Filter() {
      const [value, setValue] = useState('');
      return (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submitted();
          }}
        >
          <SearchField label="Find knowledge" value={value} onChange={setValue} />
        </form>
      );
    }
    render(<Filter />);
    const field = screen.getByRole('searchbox', { name: 'Find knowledge' });
    expect(field).toHaveAttribute('placeholder', 'Search');
    expect(screen.getByText('Find knowledge')).toHaveClass('sr-only');
    expect(screen.queryByRole('button', { name: 'Clear find knowledge' })).not.toBeInTheDocument();
    await user.type(field, 'Migration');
    await user.tab();
    expect(screen.getByRole('button', { name: 'Clear find knowledge' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Clear find knowledge' })).not.toBeInTheDocument();
    expect(submitted).not.toHaveBeenCalled();
  });
});
