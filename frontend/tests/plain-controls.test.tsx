import { createRef, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../src/components/ui/Button';
import { Surface } from '../src/components/ui/Surface';
import { Select } from '../src/components/ui/Select';
import { LoadingState } from '../src/components/ui/Feedback';

describe('Plain controls', () => {
  it('uses circular styling only when an action explicitly opts into icon-only presentation', () => {
    const icon = <svg aria-hidden="true" width="20" height="20" />;
    render(
      <>
        <Button>Sign in {icon}</Button>
        <Button variant="ghost">Settings {icon}</Button>
        <Button iconOnly aria-label="Close">
          {icon}
        </Button>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Sign in' })).not.toHaveClass('button-icon');
    expect(screen.getByRole('button', { name: 'Settings' })).not.toHaveClass('button-icon');
    expect(screen.getByRole('button', { name: 'Close' })).toHaveClass('button-icon');
  });

  it('preserves submit-button refs, keyboard focus and form submission', async () => {
    const user = userEvent.setup();
    const submitted = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <Surface className="query-composer">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submitted();
          }}
        >
          <label>
            Question
            <input />
          </label>
          <Button ref={ref} type="submit">
            Search
          </Button>
        </form>
      </Surface>,
    );
    const submit = screen.getByRole('button', { name: 'Search' });
    expect(ref.current).toBe(submit);
    await user.click(screen.getByRole('textbox', { name: 'Question' }));
    await user.type(screen.getByRole('textbox', { name: 'Question' }), 'Migration');
    await user.tab();
    expect(submit).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(submitted).toHaveBeenCalledTimes(1);
  });

  it('blocks busy submissions and makes ordinary actions non-submitting', async () => {
    const user = userEvent.setup();
    const submitted = vi.fn();
    const view = render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submitted();
        }}
      >
        <Button busy type="submit">
          Save
        </Button>
        <Button>Cancel</Button>
      </form>,
    );
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(submitted).not.toHaveBeenCalled();
    view.rerender(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submitted();
        }}
      >
        <Button type="submit">Save</Button>
      </form>,
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(submitted).toHaveBeenCalledTimes(1);
  });

  it('changes the mode dropdown by keyboard without submitting and dismisses with Escape', async () => {
    const user = userEvent.setup();
    const submitted = vi.fn();
    function Composer() {
      const [mode, setMode] = useState('ai');
      return (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submitted();
          }}
        >
          <Select
            label="Query mode"
            value={mode}
            options={[
              { value: 'ai', label: 'AI' },
              { value: 'search', label: 'Search' },
            ]}
            onChange={setMode}
          />
        </form>
      );
    }
    render(<Composer />);
    const selector = screen.getByRole('combobox', { name: 'Query mode' });
    await user.tab();
    expect(selector).toHaveFocus();
    expect(selector).toHaveTextContent('AI');
    await user.keyboard('{Enter}{End}{Enter}');
    expect(selector).toHaveTextContent('Search');
    expect(selector).toHaveFocus();
    await user.keyboard('{Enter}{Home}{Enter}');
    expect(selector).toHaveTextContent('AI');
    await user.keyboard('{Enter}{ArrowDown}{Escape}');
    expect(selector).toHaveTextContent('AI');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(submitted).not.toHaveBeenCalled();
  });

  it('prevents mode changes while disabled', async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    render(
      <Select
        label="Query mode"
        value="ai"
        options={[
          { value: 'ai', label: 'AI' },
          { value: 'search', label: 'Search' },
        ]}
        onChange={changed}
        disabled
      />,
    );
    expect(screen.getByRole('combobox', { name: 'Query mode' })).toBeDisabled();
    await user.click(screen.getByRole('combobox', { name: 'Query mode' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(changed).not.toHaveBeenCalled();
  });

  it('keeps explicit loading feedback without decorative skeletons', () => {
    render(<LoadingState label="Retrieving supporting sources…" />);
    expect(screen.getByRole('status')).toHaveTextContent('Retrieving supporting sources…');
    expect(screen.getByRole('status').querySelector('[aria-hidden]')).toBeNull();
  });
});
