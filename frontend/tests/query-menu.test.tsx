import { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { QueryInput } from '../src/domain/knowledge';
import type { AIModel } from '../src/services/modelService';
import { QueryMenu } from '../src/features/ask/QueryMenu';

const approved: AIModel = { id: 'approved', name: 'Approved model', hosting: 'local' };
const base = {
  mode: 'synthesis' as const,
  modelId: undefined,
  models: [approved],
  busy: false,
  loadingModels: false,
};

describe('Query settings', () => {
  it('switches mode and selects an inline model by keyboard without submitting', async () => {
    const user = userEvent.setup();
    const submitted = vi.fn();
    const selected = vi.fn();
    function Controls() {
      const [mode, setMode] = useState<QueryInput['mode']>('synthesis');
      return (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submitted();
          }}
        >
          <QueryMenu {...base} mode={mode} onMode={setMode} onModel={selected} />
          <button type="button">Next control</button>
        </form>
      );
    }
    render(<Controls />);
    const trigger = screen.getByRole('button', { name: 'Query settings' });
    await user.click(trigger);
    const models = screen.getByRole('group', { name: 'Models' });
    const mode = within(models).getByRole('combobox', { name: 'Query mode' });
    expect(screen.getByRole('searchbox', { name: 'Search query settings' })).toHaveFocus();
    // Search mode by keyboard from the AI / Search dropdown: no models are offered in Search.
    mode.focus();
    await user.keyboard('{Enter}{ArrowDown}{Enter}');
    expect(mode).toHaveTextContent('Search');
    expect(trigger).toHaveTextContent('Search');
    expect(
      within(models).queryByRole('menuitemradio', { name: /Approved model/ }),
    ).not.toBeInTheDocument();
    // Back to AI, then choose the model with Enter.
    mode.focus();
    await user.keyboard('{Enter}{ArrowUp}{Enter}');
    expect(mode).toHaveTextContent('AI');
    within(models)
      .getByRole('menuitemradio', { name: /Approved model/ })
      .focus();
    await user.keyboard('{Enter}');
    expect(selected).toHaveBeenCalledWith('approved');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Query settings' })).not.toBeInTheDocument(),
    );
    expect(submitted).not.toHaveBeenCalled();
  });

  it('keeps the panel open while the catalog populates and respects busy state', async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    const props = { ...base, models: [], loadingModels: true, onMode: changed, onModel: changed };
    const view = render(
      <>
        <QueryMenu {...props} />
        <button>Outside</button>
      </>,
    );
    const trigger = screen.getByRole('button', { name: 'Query settings' });
    await user.click(trigger);
    expect(screen.getByRole('status')).toHaveTextContent('Loading models');
    view.rerender(
      <>
        <QueryMenu {...props} models={[approved]} loadingModels={false} />
        <button>Outside</button>
      </>,
    );
    expect(screen.getByRole('menuitemradio', { name: /Approved model/ })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    view.rerender(<QueryMenu {...props} busy />);
    expect(trigger).toBeDisabled();
    expect(changed).not.toHaveBeenCalled();
  });

  it('shows catalog failure and a missing selection without changing it', async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    render(
      <QueryMenu
        {...base}
        modelId="unavailable"
        models={[]}
        modelError="Catalog unavailable."
        onMode={changed}
        onModel={changed}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Query settings' });
    await user.click(trigger);
    expect(screen.getByRole('status')).toHaveTextContent('Choose an available model.');
    expect(screen.getByRole('alert')).toHaveTextContent('Catalog unavailable.');
    await user.click(screen.getByRole('button', { name: 'Close dialog' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Query settings' })).not.toBeInTheDocument(),
    );
    expect(changed).not.toHaveBeenCalled();
  });

  it('filters a large catalog without changing the chosen model or submitting from the filter', async () => {
    const user = userEvent.setup();
    const changed = vi.fn();
    const submitted = vi.fn();
    const models = Array.from({ length: 8 }, (_, index) => ({
      ...approved,
      id: 'model-' + index,
      name: 'Approved model ' + index,
    }));
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submitted();
        }}
      >
        <QueryMenu {...base} models={models} modelId="model-2" onMode={vi.fn()} onModel={changed} />
      </form>,
    );
    await user.click(screen.getByRole('button', { name: 'Query settings' }));
    const filter = screen.getByRole('searchbox', { name: 'Search query settings' });
    expect(screen.getByRole('menuitemradio', { name: /Approved model 2/ })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await user.type(filter, 'unknown{Enter}');
    expect(screen.getByRole('status')).toHaveTextContent('No models match');
    expect(submitted).not.toHaveBeenCalled();
    await user.clear(filter);
    await user.type(filter, 'model 7{ArrowDown}{Enter}');
    expect(changed).toHaveBeenCalledOnce();
    expect(changed).toHaveBeenCalledWith('model-7');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Query settings' })).not.toBeInTheDocument(),
    );
  });
});

describe('Query settings model filter', () => {
  const free: AIModel = {
    id: 'free',
    name: 'Free model',
    hosting: 'api',
    pricing: { mode: 'free' },
  } as AIModel;

  it('offers Free models only to people, and filters the list with it', async () => {
    const user = userEvent.setup();
    render(<QueryMenu {...base} models={[approved, free]} onMode={vi.fn()} onModel={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Query settings' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Free models only' }));
    expect(screen.queryByRole('menuitemradio', { name: /Approved model/ })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: /Free model/ })).toBeVisible();
  });

  it('leaves the filter out for administrators, who filter on the Models page', async () => {
    const user = userEvent.setup();
    render(
      <QueryMenu
        {...base}
        models={[approved, free]}
        freeFilter={false}
        onMode={vi.fn()}
        onModel={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Query settings' }));
    expect(
      screen.queryByRole('menuitemcheckbox', { name: 'Free models only' }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('menuitemradio')).toHaveLength(2);
  });
});
