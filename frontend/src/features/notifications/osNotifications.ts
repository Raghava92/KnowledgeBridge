import type { AppNotification } from '../../services/alertsService';

/**
 * Native desktop notifications (Windows, macOS, Linux) through the browser's Notification API. On by default: the browser
 * asks for permission on the person's first click in the app, and Settings › Preferences switches them off. Only
 * notifications that arrive while the app is open pop up, each once; nothing is shown without the browser's permission.
 */
const KEY = 'kb.osNotifications';
const shown = new Set<string>();
let primed = false;

const DISTURB_KEY = 'kb.doNotDisturb';
const DISTURB_EVENT = 'kb-do-not-disturb';
let quiet = false;
const desktopNotices = new Set<Notification>();
function closeDesktopNotices() {
  for (const note of desktopNotices) note.close();
  desktopNotices.clear();
}

export function doNotDisturb(): boolean {
  try {
    return localStorage.getItem(DISTURB_KEY) === 'true';
  } catch {
    return quiet;
  }
}

export function watchDoNotDisturb(notify: () => void): () => void {
  window.addEventListener(DISTURB_EVENT, notify);
  const sync = (event: StorageEvent) => {
    if (event.key !== DISTURB_KEY && event.key !== null) return;
    if (doNotDisturb()) closeDesktopNotices();
    notify();
  };
  window.addEventListener('storage', sync);
  return () => {
    window.removeEventListener(DISTURB_EVENT, notify);
    window.removeEventListener('storage', sync);
  };
}

export function setDoNotDisturb(on: boolean) {
  quiet = on;
  try {
    localStorage.setItem(DISTURB_KEY, String(on));
  } catch {
    /* The current session still works. */
  }
  if (on) closeDesktopNotices();
  window.dispatchEvent(new Event(DISTURB_EVENT));
}

/** True when this browser has the Notification API at all (every current desktop browser on Windows, macOS, Linux). */
export function osNotificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

/** The person's choice, on unless they switched it off; independent of the browser's permission. */
export function osNotificationsWanted(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'false';
  } catch {
    return true;
  }
}

/** The browser's answer: 'granted', 'denied', 'default' (not asked yet) or 'unsupported'. */
export function osPermission(): NotificationPermission | 'unsupported' {
  return osNotificationsSupported() ? Notification.permission : 'unsupported';
}

/** True when the person wants desktop notifications and the browser allows them. */
export function osNotificationsOn(): boolean {
  return osPermission() === 'granted' && osNotificationsWanted();
}

/** Fired whenever the desktop notification setting or permission changes. */
export const OS_NOTIFICATIONS_EVENT = 'kb-os-notifications';
const changed = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(OS_NOTIFICATIONS_EVENT));
};

/** Stores the choice and, when turning on, asks the browser (must run inside a click); resolves to whether they are on. */
export async function enableOsNotifications(on: boolean): Promise<boolean> {
  try {
    localStorage.setItem(KEY, String(on));
  } catch {
    /* private window */
  }
  if (!on || !osNotificationsSupported()) {
    changed();
    return false;
  }
  if (Notification.permission === 'default') await Notification.requestPermission();
  changed();
  return osNotificationsOn();
}

/** Shows one desktop test notification. */
export function testOsNotification(): void {
  // A fresh tag each time: the browser silently replaces a notification that reuses a tag, so a second test would not show.
  showOsNotification(
    'Notifications are working',
    'Reminders appear in this format.',
    'kb-test-' + Date.now(),
  );
}

/**
 * Browsers only show their permission prompt from a user gesture, so the default-on setting asks on the first click or
 * key press after sign-in. Returns the clean-up function.
 */
export function askOnFirstGesture(): () => void {
  if (
    !osNotificationsSupported() ||
    Notification.permission !== 'default' ||
    !osNotificationsWanted()
  )
    return () => undefined;
  const ask = (event: Event) => {
    if (event.target instanceof Element && event.target.closest('.desktop-notifications-toggle'))
      return;
    if (!doNotDisturb() && osNotificationsWanted()) {
      remove();
      void Notification.requestPermission();
    }
  };
  const remove = () => {
    window.removeEventListener('pointerdown', ask);
    window.removeEventListener('keydown', ask);
  };
  window.addEventListener('pointerdown', ask);
  window.addEventListener('keydown', ask);
  return remove;
}

/** Shows one desktop notification now; clicking it focuses the app and calls {@code open}. */
export function showOsNotification(
  title: string,
  body: string | null | undefined,
  tag: string,
  open?: () => void,
): void {
  if (doNotDisturb() || !osNotificationsOn()) return;
  const note = new Notification(title, { ...(body ? { body } : {}), tag, icon: '/favicon.svg' });
  desktopNotices.add(note);
  note.onclose = () => {
    desktopNotices.delete(note);
  };
  note.onclick = () => {
    window.focus();
    open?.();
    note.close();
  };
}

/**
 * Shows the notifications that are new since the last call. The first call only records what already exists, so
 * opening the app never replays old notifications.
 */
export function showNewOsNotifications(
  items: AppNotification[],
  open: (item: AppNotification) => void,
): void {
  if (!primed) {
    items.forEach((item) => shown.add(item.id));
    primed = true;
    return;
  }
  for (const item of items) {
    if (shown.has(item.id) || item.readAt) continue;
    shown.add(item.id);
    showOsNotification(item.title, item.body, item.id, () => open(item));
  }
}
