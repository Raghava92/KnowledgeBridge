import { useEffect } from 'react';
import type { ComponentPropsWithRef, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { exitPlays, POPUP_EXIT_MS } from './overlay';
import { usePresence } from './Presence';

export function MotionPortal({ target, children }: { target: Element; children: ReactNode }) {
  return createPortal(children, target);
}

/**
 * The one floating surface for menus, dropdowns and pickers. It paints its own fill, edge, shadow and (in Blur) glass,
 * glides in from its anchor over 150 ms and, inside a Presence, fades out over {@link POPUP_EXIT_MS} (see the overlay
 * section of styles/surfaces.css). While it leaves it ignores the pointer and keyboard. The inner wrapper scrolls only
 * when the list is longer than the space allows.
 */
export function MotionPopup({ children, ...props }: ComponentPropsWithRef<'div'>) {
  const [present, release] = usePresence();
  useEffect(() => {
    if (present || !release) return undefined;
    if (!exitPlays()) {
      release();
      return undefined;
    }
    const timer = window.setTimeout(release, POPUP_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [present, release]);
  return (
    <div
      {...props}
      data-popup=""
      data-state={present ? undefined : 'closing'}
      inert={!present || props.inert || undefined}
    >
      <div className="motion-popup-content">{children}</div>
    </div>
  );
}
