import type { ComponentPropsWithRef } from 'react';
import { MotionPopup, MotionPortal } from '../../motion/MotionPopup';

/** A menu or popover rendered in a portal, so no parent overflow, z-index or transform can clip it. */
export function AppPopover({
  open,
  target,
  ...props
}: ComponentPropsWithRef<'div'> & { open: boolean; target?: Element | null }) {
  return open ? (
    <MotionPortal target={target ?? document.body}>
      <MotionPopup {...props} />
    </MotionPortal>
  ) : null;
}
