/**
 * Recovers from a deploy while the app is open. Pages are separate files with hashed names; after a new version is
 * deployed the old names are gone, so opening a page that was not loaded yet fails with Vite's "vite:preloadError".
 * The fix is to reload once, which fetches the new index.html and its new file names. A reload already done in the last
 * minute is not repeated, so a file that is really missing shows the normal error instead of reloading forever.
 */
const KEY = 'kb-stale-build-reload';
const WINDOW_MS = 60_000;

/** The parts of the browser this needs, so tests can pass their own. */
export interface ReloadHost {
  addEventListener(type: 'vite:preloadError', listener: (event: Event) => void): void;
  sessionStorage: Pick<Storage, 'getItem' | 'setItem'>;
  location: Pick<Location, 'reload'>;
}

/** Reloads the page once when a newer build has replaced the one that is running. */
export function reloadOnStaleBuild(host: ReloadHost, now: () => number = Date.now): void {
  host.addEventListener('vite:preloadError', (event) => {
    const last = Number(host.sessionStorage.getItem(KEY) ?? 0);
    if (now() - last < WINDOW_MS) return;
    host.sessionStorage.setItem(KEY, String(now()));
    event.preventDefault();
    host.location.reload();
  });
}
