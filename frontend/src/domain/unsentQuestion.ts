/**
 * The question being typed in a new chat is kept for the rest of the browser session, so leaving the page to check something
 * and coming back finds it still there. It is removed when the question is sent, when the person signs out, and by the browser
 * itself when it closes (session storage). It never leaves this browser.
 */
const prefix = 'knowledgebridge.unsent.v1.';

export function readUnsent(userId: string | undefined): string {
  if (!userId) return '';
  try {
    return window.sessionStorage.getItem(prefix + userId) ?? '';
  } catch {
    return '';
  }
}

export function saveUnsent(userId: string | undefined, text: string): void {
  if (!userId) return;
  try {
    if (text.trim()) window.sessionStorage.setItem(prefix + userId, text.slice(0, 2000));
    else window.sessionStorage.removeItem(prefix + userId);
  } catch {
    /* storage can be blocked: the draft still lives in memory */
  }
}

export function clearAllUnsent(): void {
  try {
    for (const key of Object.keys(window.sessionStorage))
      if (key.startsWith(prefix)) window.sessionStorage.removeItem(key);
  } catch {
    /* nothing to clear */
  }
}

/** The question was sent (or turned into a reminder): nothing is left to keep. */
export function clearUnsent(userId: string | undefined): void {
  saveUnsent(userId, '');
}

const chatPrefix = 'knowledgebridge.chats.v1.';
/** Chats kept for the browser session, so a reload or a link from a reminder still finds them. They go with the session: removed on sign-out and when the browser closes. */
export function readChats<T>(userId: string | undefined): T[] {
  if (!userId) return [];
  try {
    const parsed: unknown = JSON.parse(window.sessionStorage.getItem(chatPrefix + userId) ?? '[]');
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}
export function saveChats(userId: string | undefined, chats: readonly unknown[]): void {
  if (!userId) return;
  const key = chatPrefix + userId;
  for (let keep = chats.length; keep >= 0; keep = Math.floor(keep / 2) - (keep === 1 ? 1 : 0)) {
    try {
      if (keep === 0) window.sessionStorage.removeItem(key);
      else window.sessionStorage.setItem(key, JSON.stringify(chats.slice(0, keep)));
      return;
    } catch {
      /* too big for the storage: keep fewer, newest first */
    }
    if (keep <= 1) {
      try {
        window.sessionStorage.removeItem(key);
      } catch {
        /* nothing to remove */
      }
      return;
    }
  }
}
export function clearAllChats(): void {
  try {
    for (const key of Object.keys(window.sessionStorage))
      if (key.startsWith(chatPrefix)) window.sessionStorage.removeItem(key);
  } catch {
    /* nothing to clear */
  }
}
