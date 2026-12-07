const navigationPages: Record<string, () => Promise<unknown>> = {
  '/collections': () => import('../features/library/LibraryPage'),
  '/notifications': () => import('../features/notifications/NotificationsPage'),
  '/knowledge': () => import('../features/knowledge/KnowledgePage'),
  '/access': () => import('../features/access/AccessPage'),
  '/models': () => import('../features/models/ModelsPage'),
  '/plugins': () => import('../features/integrations/IntegrationsPage'),
  '/usage': () => import('../features/usage/UsagePage'),
  '/settings': () => import('../components/layout/SettingsPage'),
  '/account': () => import('../components/layout/AccountPage'),
};

const warming = new Set<string>();

/** Warm only the sidebar route the pointer is over, without fetching its data. */
export function prefetchPage(path: string): void {
  const load = navigationPages[path];
  if (!load || warming.has(path)) return;

  const connection = (
    navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
  ).connection;
  if (
    connection?.saveData ||
    connection?.effectiveType === 'slow-2g' ||
    connection?.effectiveType === '2g'
  )
    return;

  warming.add(path);
  void load().catch(() => warming.delete(path));
}

/**
 * After sign-in, while the browser is idle, loads the given sidebar pages' code one at a time, so the first visit to one
 * shows it at once instead of waiting for its download. Skipped on a data-saving or very slow connection.
 */
export function warmPages(paths: readonly string[]): () => void {
  // On the dev server each page is compiled on request, so warming every page would slow the one in use.
  if (!import.meta.env.PROD) return () => undefined;
  const queue = paths.filter((path) => navigationPages[path] && !warming.has(path));
  const hasIdle = typeof window.requestIdleCallback === 'function';
  const idle = (callback: () => void): number =>
    hasIdle
      ? window.requestIdleCallback(callback, { timeout: 4_000 })
      : (setTimeout(callback, 600) as unknown as number);
  const cancelIdle = (id: number) => {
    if (hasIdle) window.cancelIdleCallback(id);
    else clearTimeout(id);
  };
  let handle = 0;
  let stopped = false;
  const next = () => {
    const path = queue.shift();
    if (stopped || !path) return;
    prefetchPage(path);
    handle = idle(next);
  };
  handle = idle(next);
  return () => {
    stopped = true;
    cancelIdle(handle);
  };
}
