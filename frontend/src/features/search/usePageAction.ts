import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';

/** A search command opens the same view as the page's button, then clears the one-time URL action. */
export function usePageAction(actions: Partial<Record<string, () => void>>) {
  const [params, setParams] = useSearchParams();
  const name = params.get('action');
  const open = name && Object.hasOwn(actions, name) ? actions[name] : undefined;
  const available = Boolean(open);
  const latest = useRef(open);
  latest.current = open;
  const consumed = useRef<URLSearchParams | null>(null);
  useEffect(() => {
    if (!available || consumed.current === params) return;
    consumed.current = params;
    const next = new URLSearchParams(params);
    next.delete('action');
    latest.current?.();
    setParams(next, { replace: true });
  }, [available, params, setParams]);
}
