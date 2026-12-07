import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** The element at the right end of a tab row, provided by a page whose tabs show other pages (Collections). */
export const TabActionsSlot = createContext<HTMLElement | null>(null);

/**
 * A tab's main action (New note, New prompt, New request): drawn at the right end of the parent's tab row when there
 * is one, and in place otherwise, so the same panel still works as a page of its own.
 */
export function TabActions({ children }: { children: ReactNode }) {
  const slot = useContext(TabActionsSlot);
  return slot ? createPortal(children, slot) : <>{children}</>;
}
