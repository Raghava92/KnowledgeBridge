import type { ComponentProps } from 'react';
import { Dialog } from '../ui/Dialog';

/** A panel that slides in from the left or right edge, with the shared Material 3 drawer spring and synced exit. */
export function AppDrawer({
  side,
  ...props
}: Omit<ComponentProps<typeof Dialog>, 'drawer'> & { side: 'left' | 'right' }) {
  return <Dialog {...props} drawer={side} />;
}
