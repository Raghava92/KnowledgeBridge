import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { usePresence } from '../../motion/Presence';
import { EXIT_MS, exitPlays } from '../../motion/overlay';
import {
  Dismiss20Regular as X,
  ArrowExpand20Regular,
  FullScreenMinimize24Regular,
} from './appIcons';
import { Button } from './Button';

/**
 * The one modal (and side drawer) used across the app: a native <dialog> opened with showModal, with its surface,
 * border, shadow and blur painted on the dialog itself. It fades in with CSS (@starting-style). To close, it stays open
 * and is marked data-state="closing" while it fades out (opacity and transform only), and only then is it closed, so
 * its size and paint never change mid-exit. The last content stays on screen meanwhile. Escape and an outside click
 * (lightDismiss) ask the owner to close through onClose. Inside a Presence it stays mounted until the exit ends.
 */
export function Dialog({
  open,
  title,
  description,
  onClose,
  children,
  busy = false,
  className = '',
  actions,
  focusHeading = false,
  resizable = false,
  sizeKey = className || title,
  lightDismiss = false,
  spring,
  onAfterClose,
  drawer,
  closeLabel = 'Close dialog',
}: {
  open: boolean;
  title: string;
  /** One line under the title; left out when the title says enough. */
  description?: string;
  onClose: () => void;
  children: ReactNode;
  busy?: boolean;
  className?: string;
  actions?: ReactNode;
  focusHeading?: boolean;
  resizable?: boolean;
  sizeKey?: string;
  lightDismiss?: boolean;
  spring?: 'enter' | 'exit';
  onAfterClose?: () => void;
  drawer?: 'right' | 'left';
  closeLabel?: string;
}) {
  const storageKey = 'kb.dialog-size.' + sizeKey;
  const [size, setSize] = useState<{ key: string; expanded: boolean }>();
  const savedExpanded = useMemo(() => {
    if (!resizable) return false;
    try {
      return localStorage.getItem(storageKey) === 'maximized';
    } catch {
      return false;
    }
  }, [resizable, storageKey]);
  const expanded = size?.key === storageKey ? size.expanded : savedExpanded;
  const sizeLabel = expanded ? 'Minimize' : 'Maximize';
  function toggleSize() {
    const next = !expanded;
    setSize({ key: storageKey, expanded: next });
    try {
      localStorage.setItem(storageKey, next ? 'maximized' : 'normal');
    } catch {
      /* Storage can be unavailable. */
    }
  }
  const ref = useRef<HTMLDialogElement>(null);
  const [present, release] = usePresence();
  const visible = open && present && spring !== 'exit';
  const heading = useRef<HTMLHeadingElement>(null);
  const afterClose = useRef(onAfterClose);
  afterClose.current = onAfterClose;
  const pressedOutside = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  // The content stays rendered (with its last props) until the exit has finished.
  const [shown, setShown] = useState(visible);
  if (visible && !shown) setShown(true);
  const kept = useRef<ReactNode>(children);
  if (visible) kept.current = children;
  // The frame is kept too: an owner often clears its state as it closes (Add person drops its editor, so its title and
  // size class would switch mid-fade), and the dialog must leave exactly as it looked.
  const live = { title, description, className, actions, resizable, expanded, drawer };
  const frame = useRef(live);
  if (visible) frame.current = live;
  const view = visible ? live : frame.current;
  function isBackdrop(event: React.PointerEvent<HTMLDialogElement>) {
    if (event.target !== event.currentTarget) return false;
    const rect = event.currentTarget.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  }
  const titleId = useId();
  const descriptionId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return undefined;
    if (visible) {
      delete dialog.dataset.state;
      if (!dialog.open) {
        opener.current =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        dialog.showModal();
        // The dialog grows from the button that opened it (clamped to its own box), not from its centre.
        const from = opener.current?.getBoundingClientRect();
        const box = dialog.getBoundingClientRect();
        if (from && box.width > 0 && from.width > 0) {
          const x = Math.min(Math.max(from.left + from.width / 2 - box.left, 0), box.width);
          const y = Math.min(Math.max(from.top + from.height / 2 - box.top, 0), box.height);
          dialog.style.setProperty('--kb-origin', Math.round(x) + 'px ' + Math.round(y) + 'px');
        } else {
          dialog.style.removeProperty('--kb-origin');
        }
        const initial = focusHeading
          ? heading.current
          : dialog.querySelector<HTMLElement>('[data-dialog-focus]');
        initial?.focus({ preventScroll: true });
      }
      return undefined;
    }
    if (!shown) {
      if (!present) release?.();
      return undefined;
    }
    const finish = () => {
      delete dialog.dataset.state;
      if (dialog.open) dialog.close();
      // Return focus to whatever opened the dialog, unless the owner already moved it somewhere on purpose.
      const back = opener.current;
      opener.current = null;
      const lost =
        !document.activeElement ||
        document.activeElement === document.body ||
        dialog.contains(document.activeElement);
      if (back?.isConnected && lost) back.focus({ preventScroll: true });
      setShown(false);
      afterClose.current?.();
      if (!present) release?.();
    };
    if (!dialog.open || !exitPlays()) {
      finish();
      return undefined;
    }
    dialog.dataset.state = 'closing';
    const timer = window.setTimeout(finish, EXIT_MS + 20);
    return () => window.clearTimeout(timer);
  }, [visible, shown, present, release, focusHeading]);
  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={`app-dialog motion-dialog ${view.className}`}
      data-expanded={(view.resizable && view.expanded) || undefined}
      data-drawer={view.drawer}
      onSubmit={(event) => event.stopPropagation()}
      // Native closedby="any" would close at once (its cancel event is not cancelable in Chrome) and skip the exit, so
      // outside clicks and Escape are handled here and every close plays the same exit.
      onKeyDown={(event) => {
        // Stopping the key here prevents the browser's own (uncancelable) close request.
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        if (open && !busy && spring !== 'exit') onClose();
      }}
      onPointerDown={
        lightDismiss
          ? (event) => {
              pressedOutside.current = isBackdrop(event);
            }
          : undefined
      }
      onPointerUp={
        lightDismiss
          ? (event) => {
              const dismiss = pressedOutside.current && isBackdrop(event);
              pressedOutside.current = false;
              if (dismiss && !busy && spring !== 'exit') onClose();
            }
          : undefined
      }
      aria-labelledby={titleId}
      aria-describedby={view.description ? descriptionId : undefined}
      onCancel={(event) => {
        // A file input fires a bubbling "cancel" when its picker closes without a change; only the dialog's own
        // close request (Escape, back gesture) may close it.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (open && !busy && spring !== 'exit') onClose();
      }}
    >
      {shown && (
        <div className="dialog-content-motion panel-content-motion" inert={!visible || undefined}>
          <div className="dialog-heading">
            <h2 id={titleId} ref={heading} tabIndex={focusHeading ? -1 : undefined}>
              {view.title}
            </h2>
            <div className="dialog-heading-actions">
              {view.actions}
              {view.resizable && (
                <Button
                  iconOnly
                  variant="ghost"
                  title={sizeLabel}
                  aria-label={sizeLabel}
                  disabled={!open}
                  onClick={toggleSize}
                >
                  {expanded ? (
                    <FullScreenMinimize24Regular aria-hidden="true" />
                  ) : (
                    <ArrowExpand20Regular aria-hidden="true" />
                  )}
                </Button>
              )}
              <Button
                iconOnly
                variant="ghost"
                aria-label={closeLabel}
                disabled={busy || !open}
                onClick={onClose}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          </div>
          {view.description && (
            <p id={descriptionId} className="muted">
              {view.description}
            </p>
          )}
          {visible ? children : kept.current}
        </div>
      )}
    </dialog>
  );
}
