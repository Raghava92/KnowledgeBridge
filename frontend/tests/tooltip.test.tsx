import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../src/components/ui/Button';

describe('Modern tooltips', () => {
  it('anchors short hints using their measured width near the viewport edge', async () => {
    const rect = (x: number, y: number, width: number, height: number): DOMRect => ({
      x,
      y,
      left: x,
      top: y,
      right: x + width,
      bottom: y + height,
      width,
      height,
      toJSON: () => ({}),
    });
    const original = HTMLElement.prototype.getBoundingClientRect;
    const measure = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.matches('[data-tooltip]')) return rect(window.innerWidth - 60, 20, 32, 32);
        if (this.matches('.app-tooltip')) return rect(0, 0, 100, 34);
        return original.call(this);
      });
    try {
      const user = userEvent.setup();
      render(
        <Button iconOnly title="Dark theme" aria-label="Dark theme">
          <svg aria-hidden="true" />
        </Button>,
      );
      await user.hover(screen.getByRole('button', { name: 'Dark theme' }));
      const tooltip = await screen.findByRole('tooltip');
      expect(tooltip.style.left).toBe(window.innerWidth - 108 + 'px');
      expect(tooltip.style.top).toBe('60px');
      expect(tooltip.style.visibility).toBe('visible');
    } finally {
      measure.mockRestore();
    }
  });

  it('keeps dialog hints inside the top layer using dialog-local coordinates', async () => {
    const rect = (x: number, y: number, width: number, height: number): DOMRect => ({
      x,
      y,
      left: x,
      top: y,
      right: x + width,
      bottom: y + height,
      width,
      height,
      toJSON: () => ({}),
    });
    const original = HTMLElement.prototype.getBoundingClientRect;
    const measure = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.matches('dialog')) return rect(100, 100, 300, 200);
        if (this.matches('[data-tooltip]')) return rect(340, 260, 32, 32);
        if (this.matches('.app-tooltip')) return rect(0, 0, 100, 34);
        return original.call(this);
      });
    try {
      const user = userEvent.setup();
      render(
        <dialog open>
          <Button iconOnly title="Close dialog" aria-label="Close dialog">
            <svg aria-hidden="true" />
          </Button>
        </dialog>,
      );
      await user.hover(screen.getByRole('button', { name: 'Close dialog' }));
      const tooltip = await screen.findByRole('tooltip');
      expect(tooltip.closest('dialog')).not.toBeNull();
      expect(tooltip.style.position).toBe('absolute');
      expect(tooltip.style.left).toBe('192px');
      expect(tooltip.style.top).toBe('118px');
    } finally {
      measure.mockRestore();
    }
  });

  it('dismisses on activation so a hint cannot cover the newly opened control', async () => {
    const user = userEvent.setup();
    const activated = vi.fn();
    render(
      <Button iconOnly title="Search options" aria-label="Search options" onClick={activated}>
        <svg aria-hidden="true" />
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Search options' });
    await user.hover(button);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Search options');
    await user.click(button);
    expect(activated).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('transfers between deliberately hovered icons without overlapping tooltips', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Button iconOnly title="Copy with sources" aria-label="Sourced copy">
          <svg aria-hidden="true" />
        </Button>
        <Button iconOnly title="Copy without sources" aria-label="Plain copy">
          <svg aria-hidden="true" />
        </Button>
      </>,
    );
    await user.hover(screen.getByRole('button', { name: 'Sourced copy' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Copy with sources');
    await user.hover(screen.getByRole('button', { name: 'Plain copy' }));
    expect(
      await screen.findByText('Copy without sources', { selector: '[role="tooltip"]' }),
    ).toBeVisible();
    expect(screen.getAllByRole('tooltip')).toHaveLength(1);
  });

  it('shows a themed tooltip on hover/focus, links its description and dismisses with Escape', async () => {
    const user = userEvent.setup();
    render(
      <Button title="Copy without sources" aria-label="Copy answer">
        <span aria-hidden="true">▣</span>
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Copy answer' });
    expect(button).not.toHaveAttribute('title');
    await user.hover(button);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveClass('app-tooltip');
    expect(tooltip).toHaveTextContent('Copy without sources');
    expect(button).toHaveAttribute('aria-describedby', tooltip.id);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.unhover(button);
    await user.tab();
    expect(button).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Copy without sources');
    await user.tab();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('shows no tooltip on a button that already shows its own label', async () => {
    const user = userEvent.setup();
    render(<Button title="Create a new person">Add person</Button>);
    await user.hover(screen.getByRole('button', { name: 'Add person' }));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.tab();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });
  it('ignores a brief pointer pass and reveals a deliberate hover', async () => {
    const user = userEvent.setup();
    render(
      <Button iconOnly title="Actions">
        <svg />
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Actions' });
    await user.hover(button);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.unhover(button);
    await new Promise((resolve) => setTimeout(resolve, 320));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.hover(button);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Actions');
  });
});
