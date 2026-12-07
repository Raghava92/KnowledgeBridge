import { useState } from 'react';
import { Button } from './Button';

/**
 * An inline question under an item, with its answers on the right. Moving to Trash needs one click; deleting for good also
 * needs the word DELETE typed, so it can never happen by accident.
 */
export function ConfirmRow({
  message,
  confirmLabel,
  requireWord,
  busy = false,
  onConfirm,
  onCancel,
  cancelLabel = 'Cancel',
}: {
  message: string;
  confirmLabel: string;
  requireWord?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  cancelLabel?: string;
}) {
  const [typed, setTyped] = useState('');
  const ready = !requireWord || typed.trim() === requireWord;
  return (
    <div className="confirm-row" role="group" aria-label={confirmLabel}>
      <span className="confirm-message">{message}</span>
      {requireWord && (
        <input
          className="confirm-word"
          aria-label={'Type ' + requireWord + ' to confirm'}
          placeholder={'Type ' + requireWord}
          autoComplete="off"
          value={typed}
          disabled={busy}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && ready && !busy) {
              event.preventDefault();
              onConfirm();
            }
          }}
        />
      )}
      <span className="confirm-actions">
        <Button variant="ghost" disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button variant="danger" busy={busy} disabled={!ready} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </span>
    </div>
  );
}
