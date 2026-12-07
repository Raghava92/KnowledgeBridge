import axios from 'axios';
import type { AxiosRequestConfig } from 'axios';
import type { ZodType } from 'zod';
import { normalizeServiceError, ServiceError } from './errors';
import { askStepUp, isStepUpRequired } from './stepUp';

type HttpConfiguration = {
  springBootBaseUrl: string;
  timeoutMs: number;
  withCredentials: boolean;
};

/** Validates a server response; a mismatch is logged by rule and field path only (never the values) and then refused. */
export function parseResponse<T>(schema: ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);
    console.warn('KnowledgeBridge: response did not match its schema', issues);
    throw new ServiceError('invalid-response');
  }
  return parsed.data;
}

// Not instantiated in demo mode. Authentication/endpoint mapping belongs to the confirmed adapter.
export function createHttpClient(configuration: HttpConfiguration) {
  const base = new URL(configuration.springBootBaseUrl);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
  if (
    (base.protocol !== 'https:' && !(local && base.protocol === 'http:')) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    !Number.isFinite(configuration.timeoutMs) ||
    configuration.timeoutMs <= 0
  ) {
    throw new Error('Invalid Spring Boot HTTP configuration.');
  }
  const client = axios.create({
    baseURL: base.href,
    timeout: configuration.timeoutMs,
    withCredentials: configuration.withCredentials,
    headers: { Accept: 'application/json' },
  });

  return {
    async request<T>(request: AxiosRequestConfig<unknown>, schema: ZodType<T>): Promise<T> {
      async function send(): Promise<T> {
        const target = new URL(request.url ?? '', base);
        if (target.origin !== base.origin || target.username || target.password) {
          throw new ServiceError(
            'validation',
            'Requests must stay on the configured Spring Boot origin.',
          );
        }
        const response = await client.request<unknown>({
          ...request,
          url: target.href,
          baseURL: base.href,
          // A recording upload may take longer than the default; such a request sets its own timeout (0 = none).
          timeout: request.timeout ?? configuration.timeoutMs,
          withCredentials: configuration.withCredentials,
        });
        return parseResponse(schema, response.data);
      }
      try {
        return await send();
      } catch (error) {
        // A sensitive admin action asks for the password once, then runs again; a cancelled box shows the refusal.
        if (isStepUpRequired(error) && (await askStepUp())) {
          try {
            return await send();
          } catch (again) {
            throw normalizeServiceError(again);
          }
        }
        throw normalizeServiceError(error);
      }
    },
  };
}
