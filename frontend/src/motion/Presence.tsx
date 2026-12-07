import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useLayoutEffect,
  useReducer,
  useRef,
} from 'react';
import type { Key, ReactElement, ReactNode } from 'react';

type Slot = { present: boolean; register: () => void; release: () => void };
const PresenceContext = createContext<Slot | null>(null);

/**
 * For a component that plays its own exit (a dialog fading out): `present` turns false when its parent removes it, and
 * it calls `release` once its exit has finished. Outside a Presence it is always present and there is nothing to release.
 */
export function usePresence(): [boolean, (() => void) | undefined] {
  const slot = useContext(PresenceContext);
  useLayoutEffect(() => {
    slot?.register();
  }, [slot]);
  return slot ? [slot.present, slot.release] : [true, undefined];
}

const keyOf = (element: ReactElement, index: number): Key => element.key ?? '.' + index;

/**
 * Keeps a removed child on screen until it says its exit is done (see usePresence). A child that never asked to play an
 * exit (a menu) is removed at once. With mode "wait", a new child appears only after the old one has left.
 * This replaces Motion's AnimatePresence: all animation is CSS, so only this bookkeeping is needed.
 */
export function Presence({
  children,
  mode = 'sync',
  onExitComplete,
}: {
  children?: ReactNode;
  mode?: 'sync' | 'wait';
  onExitComplete?: () => void;
}) {
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  const current: ReactElement[] = [];
  Children.forEach(children, (child) => {
    if (isValidElement(child)) current.push(child);
  });
  const currentKeys = new Set(current.map(keyOf));
  const state = useRef({
    last: new Map<Key, ReactElement>(),
    leaving: new Map<Key, ReactElement>(),
    registered: new Set<Key>(),
    slots: new Map<string, Slot>(),
    done: onExitComplete,
  }).current;
  state.done = onExitComplete;
  for (const [key, element] of state.last) {
    if (!currentKeys.has(key) && state.registered.has(key)) state.leaving.set(key, element);
  }
  for (const key of currentKeys) state.leaving.delete(key);
  state.last = new Map(current.map((element, index) => [keyOf(element, index), element]));
  for (const [key, element] of state.leaving) state.last.set(key, element);

  const slot = (key: Key, present: boolean): Slot => {
    const id = String(key) + (present ? ':in' : ':out');
    let found = state.slots.get(id);
    if (!found) {
      found = {
        present,
        register: () => {
          state.registered.add(key);
        },
        release: () => {
          if (!state.leaving.delete(key)) return;
          state.registered.delete(key);
          state.last.delete(key);
          rerender();
          if (!state.leaving.size) state.done?.();
        },
      };
      state.slots.set(id, found);
    }
    return found;
  };
  // One keyed list, so a child that starts leaving keeps its identity (two lists would remount it).
  const holdNew = mode === 'wait' && state.leaving.size > 0;
  const shown = [...state.last].filter(([key]) => !holdNew || state.leaving.has(key));
  return (
    <>
      {shown.map(([key, element]) => {
        const leaving = state.leaving.has(key);
        return (
          <PresenceContext.Provider key={key} value={slot(key, !leaving)}>
            {element}
          </PresenceContext.Provider>
        );
      })}
    </>
  );
}
