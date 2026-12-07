import { useEffect, useState } from 'react';

/**
 * The value once it has stopped changing for `delayMs`. Used for search boxes that ask the server, so typing a word
 * sends one request after the pause instead of one per key press. Earlier requests still in flight are cancelled by
 * TanStack Query, which passes its abort signal to every service call.
 */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return settled;
}
