import { z } from 'zod';
import { ServiceError, normalizeServiceError, validationError } from './errors';
import { parseResponse } from './httpClient';

/** The events a webhook can subscribe to, in the order the admin page lists them. */
export const webhookEvents = [
  { value: 'document.indexed', label: 'Document ready', hint: 'A document finished indexing.' },
  { value: 'document.failed', label: 'Document failed', hint: 'A document could not be indexed.' },
  {
    value: 'answer.gap',
    label: 'Unanswered question',
    hint: 'The sources did not hold an answer.',
  },
] as const;

/** One outgoing webhook as the server shows it; its signing secret is never included. */
export const webhookSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(120),
  url: z.string().url().max(2000),
  events: z.array(z.string().max(64)).max(20),
  enabled: z.boolean(),
  lastStatus: z.string().max(64).nullable(),
  lastDeliveredAt: z.string().max(64).nullable(),
  consecutiveFailures: z.number().int().min(0),
});
/** One webhook, checked against {@link webhookSchema}. */
export type Webhook = z.infer<typeof webhookSchema>;

/** A webhook just created, with the secret its receiver uses to check signatures. Shown once. */
export const createdWebhookSchema = z.object({
  webhook: webhookSchema,
  secret: z.string().min(16).max(200),
});
/** A created webhook and its one-time secret, checked against {@link createdWebhookSchema}. */
export type CreatedWebhook = z.infer<typeof createdWebhookSchema>;

/** A webhook to add: a name, a public https address and at least one event. */
export type WebhookInput = { name: string; url: string; events: string[] };

/** Raw calls to the server's /api/admin/webhooks routes; {@link createWebhookService} checks what they return. */
export interface WebhookTransport {
  list(signal?: AbortSignal): Promise<unknown>;
  create(input: WebhookInput): Promise<unknown>;
  remove(id: string): Promise<void>;
  test(id: string): Promise<unknown>;
}

/** Outgoing webhooks (administrators only): signed JSON posts to other systems when something happens. */
export interface WebhookService {
  list(signal?: AbortSignal): Promise<Webhook[]>;
  /** Adds a webhook; the answer holds its signing secret, which is not shown again. */
  create(input: WebhookInput): Promise<CreatedWebhook>;
  remove(id: string): Promise<void>;
  /** Sends a signed test event now and returns what the endpoint answered, such as "200" or "unreachable". */
  test(id: string): Promise<string>;
}

const known = new Set<string>(webhookEvents.map((event) => event.value));
const inputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  url: z
    .string()
    .trim()
    .url()
    .max(2000)
    .refine((value) => value.startsWith('https://')),
  events: z
    .array(z.string().refine((value) => known.has(value)))
    .min(1)
    .max(known.size),
});
const id = z.string().uuid();
const testSchema = z.object({ status: z.string().min(1).max(64) });

/** The reason key the error copy uses for each invalid field, so a bad form reads like a server refusal. */
function inputError(error: z.ZodError): ServiceError {
  const field = error.issues[0]?.path[0];
  if (field === 'url') return validationError('url');
  if (field === 'events') return validationError('webhook-events');
  return validationError('name');
}

/** Validates what goes out and what comes back, and turns transport failures into {@link ServiceError}s. */
export function createWebhookService(transport: WebhookTransport): WebhookService {
  async function boundary<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof ServiceError) throw error;
      throw error instanceof z.ZodError
        ? new ServiceError('validation')
        : normalizeServiceError(error);
    }
  }
  return {
    list: (signal) =>
      boundary(async () =>
        parseResponse(z.array(webhookSchema).max(100), await transport.list(signal)),
      ),
    create: (input) =>
      boundary(async () => {
        const checked = inputSchema.safeParse(input);
        if (!checked.success) throw inputError(checked.error);
        return parseResponse(createdWebhookSchema, await transport.create(checked.data));
      }),
    remove: (webhookId) => boundary(() => transport.remove(id.parse(webhookId))),
    test: (webhookId) =>
      boundary(
        async () => parseResponse(testSchema, await transport.test(id.parse(webhookId))).status,
      ),
  };
}
