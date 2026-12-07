/**
 * KnowledgeBridge SDK for TypeScript and JavaScript (Node 18+ and browsers): a typed client for the REST API in
 * docs/api/openapi.yaml. Every call acts as the owner of the personal access token.
 */

export type Citation = { itemId: string; title: string; quote: string; locator?: string | null };
export type Answer = { kind: 'answer' | 'gap' | 'reply'; answer: string; citations: Citation[] };
export type SearchHit = { id: string; title: string; passages: string[] };
export type Item = { id: string; title: string; markdown: string; truncated: boolean };
export type Folder = { id: string; name: string; parentId?: string | null; items: number };
/** The person a token acts as; every call sees only what this person can read. */
export type Owner = { id: number; name: string; email: string; role: 'admin' | 'user' };

/** A refused call: {@code status} is the HTTP status, {@code code} the API's error code, {@code retryAfter} seconds for 429. */
export class KnowledgeBridgeError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter: number | undefined;

  constructor(status: number, code: string, retryAfter?: number) {
    super('KnowledgeBridge API error ' + status + ': ' + code);
    this.name = 'KnowledgeBridgeError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export type ClientOptions = {
  /** The app's address, such as https://kb.example.com. */
  baseUrl: string;
  /** A personal access token (kbp_...). Read it from an environment variable; never hard-code it. */
  token: string;
  /** Milliseconds before a call is abandoned; answers can take a while. Default 60 000. */
  timeoutMs?: number;
  fetch?: typeof fetch;
};

export class KnowledgeBridge {
  private readonly base: string;
  private readonly token: string;
  private readonly timeoutMs: number;
  private readonly fetcher: typeof fetch;

  constructor(options: ClientOptions) {
    if (!options.baseUrl) throw new Error('baseUrl is required');
    if (!options.token) throw new Error('token is required');
    this.base = options.baseUrl.replace(/\/+$/, '');
    this.token = options.token;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.fetcher = options.fetch ?? fetch;
  }

  /** A cited answer; kind "gap" means the knowledge base does not answer it. */
  ask(question: string): Promise<Answer> {
    return this.call<Answer>('POST', '/api/v1/ask', { question });
  }

  /** Passages that answer {@code query}, best first (1 to 10). */
  async search(query: string, limit = 5): Promise<SearchHit[]> {
    const params = new URLSearchParams({ q: query, limit: String(limit) });
    return (await this.call<{ results: SearchHit[] }>('GET', '/api/v1/search?' + params.toString())).results;
  }

  /** One item as Markdown. */
  item(id: string): Promise<Item> {
    return this.call<Item>('GET', '/api/v1/items/' + encodeURIComponent(id));
  }

  /** Folders that hold knowledge the token owner can read. */
  async folders(): Promise<Folder[]> {
    return (await this.call<{ folders: Folder[] }>('GET', '/api/v1/folders')).folders;
  }

  /** The token's owner; a quick way to check that the address and token work. */
  me(): Promise<Owner> {
    return this.call<Owner>('GET', '/api/v1/me');
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const headers: Record<string, string> = { Authorization: 'Bearer ' + this.token, Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      const response = await this.fetcher(this.base + path, {
        method, signal: controller.signal, headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        const retry = Number(response.headers.get('Retry-After'));
        throw new KnowledgeBridgeError(response.status, data.error ?? 'error', Number.isFinite(retry) && retry > 0 ? retry : undefined);
      }
      return data as T;
    } catch (error) {
      if (error instanceof KnowledgeBridgeError) throw error;
      if (controller.signal.aborted) throw new KnowledgeBridgeError(0, 'timeout');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}
