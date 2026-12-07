/** Live progress of the question being answered, published by the streaming transport and shown by the waiting indicator. */
export type QueryProgress = {
  stage: string | null;
  sources: string[];
  /** Extended thinking steps so far. */ thoughts: string[];
};

type Listener = (progress: QueryProgress) => void;
const listeners = new Set<Listener>();
let current: QueryProgress = { stage: null, sources: [], thoughts: [] };

export function queryProgress(): QueryProgress {
  return current;
}

export function subscribeQueryProgress(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishQueryProgress(next: Partial<QueryProgress> | null): void {
  current = next === null ? { stage: null, sources: [], thoughts: [] } : { ...current, ...next };
  for (const listener of listeners) listener(current);
}

export function csrfToken(): string | null {
  const match = /(?:^|;\s*)XSRF-TOKEN=([^;]+)/.exec(document.cookie);
  return match ? decodeURIComponent(match[1]!) : null;
}

/**
 * POSTs the question to the streaming endpoint and reads its server-sent events: stages and source titles are published
 * as they arrive, the final result is returned. Returns null when streaming is not possible here (no stream support, an
 * old server, an error status), so the caller falls back to the normal request.
 */
export async function streamQuery(
  url: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<unknown | null> {
  if (typeof fetch !== 'function' || typeof TextDecoder === 'undefined') return null;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
  };
  const token = csrfToken();
  if (token) headers['X-XSRF-TOKEN'] = token;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify(body),
      signal: signal ?? null,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    return null;
  }
  if (!response.ok || !response.body) return null;
  publishQueryProgress({ stage: 'searching', sources: [], thoughts: [] });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let cut: number;
      while ((cut = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 2);
        let event = 'message';
        let data = '';
        for (const line of block.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) data += line.slice(5).trim();
        }
        if (!data) continue;
        const parsed: unknown = JSON.parse(data);
        if (
          event === 'stage' &&
          parsed &&
          typeof parsed === 'object' &&
          'name' in parsed &&
          typeof parsed.name === 'string'
        ) {
          publishQueryProgress({ stage: parsed.name });
        } else if (event === 'sources' && Array.isArray(parsed)) {
          publishQueryProgress({
            sources: parsed
              .map((s) =>
                s && typeof s === 'object' && 'title' in s && typeof s.title === 'string'
                  ? s.title
                  : '',
              )
              .filter(Boolean)
              .slice(0, 8),
          });
        } else if (
          event === 'thought' &&
          parsed &&
          typeof parsed === 'object' &&
          'text' in parsed &&
          typeof parsed.text === 'string'
        ) {
          publishQueryProgress({
            thoughts: [...current.thoughts, parsed.text.slice(0, 2000)].slice(-40),
          });
        } else if (event === 'result') {
          return parsed;
        } else if (event === 'error') {
          return null;
        }
      }
    }
  } finally {
    publishQueryProgress(null);
  }
  return null;
}
