import { describe, expect, it, vi } from 'vitest';
import { reloadOnStaleBuild, type ReloadHost } from '../src/app/staleBuildReload';

/** A browser stand-in that records reloads and lets the test fire Vite's preload error. */
function fakeHost() {
  const store = new Map<string, string>();
  let listener: ((event: Event) => void) | undefined;
  const reload = vi.fn();
  const host: ReloadHost = {
    addEventListener: (_type, l) => {
      listener = l;
    },
    sessionStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
    },
    location: { reload },
  };
  const fire = () => {
    const event = new Event('vite:preloadError', { cancelable: true });
    listener?.(event);
    return event;
  };
  return { host, reload, fire };
}

describe('reload after a new deploy', () => {
  it('reloads once when a page file of the old build is gone', () => {
    const { host, reload, fire } = fakeHost();
    reloadOnStaleBuild(host, () => 1_000_000);
    const event = fire();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('does not reload again within a minute, so a really missing file cannot loop', () => {
    const { host, reload, fire } = fakeHost();
    let now = 1_000_000;
    reloadOnStaleBuild(host, () => now);
    fire();
    now += 30_000;
    const second = fire();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(second.defaultPrevented).toBe(false);
  });

  it('reloads again for a later deploy', () => {
    const { host, reload, fire } = fakeHost();
    let now = 1_000_000;
    reloadOnStaleBuild(host, () => now);
    fire();
    now += 120_000;
    fire();
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
