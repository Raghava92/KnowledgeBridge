import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExportMenu } from '../src/components/ui/ExportMenu';
afterEach(() => {
  vi.restoreAllMocks();
});
describe('Export menu dismissal', () => {
  it('uses shared compact dropdown rows and supports keyboard navigation with focus restoration', async () => {
    const user = userEvent.setup();
    render(<ExportMenu title="Answer" filename="answer" text="Evidence" />);
    const trigger = screen.getByLabelText('Export formats', { selector: 'summary' });
    expect(trigger).toHaveClass('select-trigger');
    await user.tab();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('button', { name: 'MD' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'MD' })).toHaveClass(
      'select-option',
      'export-option',
    );
    await user.keyboard('{End}');
    expect(screen.getByRole('button', { name: 'JSON' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('button', { name: 'DOCX' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    expect(trigger.closest('details')).not.toHaveAttribute('open');
  });
  it('marks the last format only after export dispatch and keeps failure retryable', async () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const preview = frame.contentWindow;
    if (!preview) throw new Error('Missing print preview test window');
    const focus = vi.spyOn(preview, 'focus').mockImplementation(() => {});
    const print = vi.spyOn(preview, 'print').mockImplementation(() => {});
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    try {
      const user = userEvent.setup();
      render(<ExportMenu title="Answer" filename="answer" text="Evidence" />);
      const trigger = screen.getByLabelText('Export formats', { selector: 'summary' });
      await user.click(trigger);
      await user.click(screen.getByRole('button', { name: 'PDF' }));
      expect(screen.getByRole('alert')).toHaveTextContent('Allow the print window');
      await user.click(trigger);
      expect(screen.getByRole('button', { name: 'PDF' })).toHaveAttribute(
        'data-last-used',
        'false',
      );
      open.mockReturnValue(preview);
      await user.click(screen.getByRole('button', { name: 'PDF' }));
      expect(focus).toHaveBeenCalled();
      expect(print).toHaveBeenCalledOnce();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await user.click(trigger);
      expect(screen.getByRole('button', { name: 'PDF' })).toHaveAttribute('data-last-used', 'true');
      expect(screen.getByRole('button', { name: 'MD' })).toHaveAttribute('data-last-used', 'false');
    } finally {
      frame.remove();
    }
  });

  it('uses one PDF label and dismisses on outside click and Escape', async () => {
    const user = userEvent.setup();
    render(
      <>
        <ExportMenu title="Answer" filename="answer" text="Evidence" />
        <button type="button">Outside</button>
      </>,
    );
    const trigger = screen.getByLabelText('Export formats', { selector: 'summary' });
    await user.click(trigger);
    expect(screen.getByRole('button', { name: 'PDF' })).toBeVisible();
    expect(screen.queryByText(/Save as PDF/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Outside' }));
    expect(trigger.closest('details')).not.toHaveAttribute('open');
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(trigger.closest('details')).not.toHaveAttribute('open');
    expect(trigger).toHaveFocus();
  });
});
