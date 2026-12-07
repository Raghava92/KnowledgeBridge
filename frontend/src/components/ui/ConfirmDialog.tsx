import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from './Button';
import { Dialog } from './Dialog';

/** Mounted only while confirming so typed text is discarded when the dialog closes. */
export function ConfirmDialog({
  title,
  description,
  requireWord,
  busy = false,
  children,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  requireWord?: string;
  busy?: boolean;
  children?: ReactNode;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [typed, setTyped] = useState('');
  const ready = !requireWord || typed === requireWord;
  return (
    <Dialog open title={title} description={description} busy={busy} onClose={onClose}>
      <form
        className="dialog-body"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && ready) onConfirm();
        }}
      >
        {requireWord && (
          <label className="form-field">
            Type {requireWord} to confirm
            <input
              autoComplete="off"
              value={typed}
              disabled={busy}
              onChange={(event) => setTyped(event.target.value)}
            />
          </label>
        )}
        {children}
        <div className="dialog-actions">
          <Button variant="secondary" autoFocus disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" type="submit" busy={busy} disabled={!ready}>
            Delete permanently
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
