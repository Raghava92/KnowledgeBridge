import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { Dismiss20Regular } from './appIcons';
import { Button } from './Button';
import { EXIT_MS, exitPlays } from '../../motion/overlay';

function outside(event: ReactPointerEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

/**
 * A light modal for search pickers (Universal search, Add sources): one native <dialog> that fades in with CSS
 * (@starting-style), then on close stays open marked data-state="closing" while it fades out, and is closed after,
 * so its size and paint never change mid-exit. Escape or a click outside asks the owner to close through onClose.
 */
export function PaletteDialog({
  open,
  title,
  className = '',
  onClose,
  onExited,
  children,
}: {
  open: boolean;
  title: string;
  className?: string;
  onClose: () => void;
  /** Runs once the exit has finished (or at once with reduced motion); the owner may unmount the dialog then. */
  onExited?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const pressedOutside = useRef(false);
  const kept = useRef<ReactNode>(children);
  if (open) kept.current = children;
  const exited = useRef(onExited);
  exited.current = onExited;
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    if (open) {
      delete dialog.dataset.state;
      if (!dialog.open) {
        dialog.showModal();
        dialog.querySelector<HTMLElement>('[data-dialog-focus]')?.focus({ preventScroll: true });
      }
      return undefined;
    }
    const finish = () => {
      delete dialog.dataset.state;
      if (dialog.open) dialog.close();
      setMounted(false);
      exited.current?.();
    };
    if (!dialog.open || !exitPlays()) {
      finish();
      return undefined;
    }
    dialog.dataset.state = 'closing';
    const timer = window.setTimeout(finish, EXIT_MS + 20);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);
  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, [mounted]);

  if (!mounted) return null;
  return (
    <dialog
      ref={ref}
      className={'palette-dialog ' + className}
      aria-labelledby={titleId}
      inert={!open || undefined}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (open) onClose();
      }}
      onKeyDown={(event) => {
        // Handling Escape here keeps the browser's own close request (which skips the exit) from running.
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        if (open) onClose();
      }}
      onPointerDown={(event) => {
        pressedOutside.current = outside(event);
      }}
      onPointerUp={(event) => {
        const dismiss = pressedOutside.current && outside(event);
        pressedOutside.current = false;
        if (dismiss && open) onClose();
      }}
      onSubmit={(event) => event.stopPropagation()}
    >
      <div className="palette-heading">
        <h2 id={titleId}>{title}</h2>
        <Button
          iconOnly
          variant="ghost"
          aria-label="Close dialog"
          disabled={!open}
          onClick={onClose}
        >
          <Dismiss20Regular aria-hidden="true" />
        </Button>
      </div>
      {open ? children : kept.current}
    </dialog>
  );
}
