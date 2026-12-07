import type { ReactNode } from 'react';
import { Button } from './Button';
import { Dialog } from './Dialog';

/**
 * The one confirmation for a single destructive action (Move to Trash, Delete): a compact dialog that names the item,
 * shows any failure, and offers Cancel and the action. It is a child of the shared Dialog, so it opens and closes the
 * same way as every other dialog. While `busy`, both buttons are disabled and the dialog cannot be dismissed.
 */
export function ActionConfirmDialog({
  open,
  title,
  description,
  subject,
  confirmLabel,
  busy = false,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: string;
  /** The item the action applies to, shown in bold. */
  subject: string;
  confirmLabel: string;
  busy?: boolean;
  /** A failure to show above the buttons (for example a ServiceFailure). */
  error?: ReactNode;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} title={title} description={description} busy={busy} onClose={onClose}>
      {open && (
        <div className="dialog-body">
          <p>
            <strong>{subject}</strong>
          </p>
          {error}
          <div className="dialog-actions">
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button variant="danger" busy={busy} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
