import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Dialog } from '../src/components/ui/Dialog';

describe('Dialog close requests', () => {
  it('ignores the bubbling cancel a file input fires when its picker closes, and still closes on its own cancel', () => {
    const close = vi.fn();
    render(
      <Dialog open title="Add company knowledge" onClose={close}>
        <label>
          Upload document
          <input type="file" />
        </label>
      </Dialog>,
    );
    const input = screen.getByLabelText('Upload document');
    fireEvent(input, new Event('cancel', { bubbles: true, cancelable: true }));
    expect(close).not.toHaveBeenCalled();
    const dialog = input.closest('dialog');
    expect(dialog).not.toBeNull();
    fireEvent(dialog!, new Event('cancel', { cancelable: true }));
    expect(close).toHaveBeenCalledOnce();
  });

  it('leaves exactly as it looked when the owner clears its title and size as it closes (Add person)', () => {
    // A browser with CSS transitions on the top layer: the exit plays and the dialog stays open while it fades.
    const supports = vi.spyOn(CSS, 'supports').mockReturnValue(true);
    const animations = Object.getOwnPropertyDescriptor(Element.prototype, 'getAnimations');
    Object.defineProperty(Element.prototype, 'getAnimations', {
      configurable: true,
      value: () => [],
    });
    vi.useFakeTimers();
    try {
      const view = render(
        <Dialog
          open
          title="Add person"
          description="They sign in with this email."
          className="access-editor-dialog"
          onClose={() => {}}
        >
          <p>Form</p>
        </Dialog>,
      );
      const dialog = screen.getByRole('dialog');
      view.rerender(
        <Dialog
          open={false}
          title="Edit person"
          className="access-editor-dialog access-confirm-dialog"
          onClose={() => {}}
        >
          <p>Other</p>
        </Dialog>,
      );
      expect(dialog).toHaveAttribute('open');
      expect(dialog.dataset.state).toBe('closing');
      expect(dialog.className).not.toContain('access-confirm-dialog');
      expect(screen.getByRole('heading', { name: 'Add person' })).toBeInTheDocument();
      expect(screen.getByText('They sign in with this email.')).toBeInTheDocument();
      expect(screen.getByText('Form')).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(dialog).not.toHaveAttribute('open');
    } finally {
      vi.useRealTimers();
      supports.mockRestore();
      if (animations) Object.defineProperty(Element.prototype, 'getAnimations', animations);
      else delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
    }
  });
});
