import { z } from 'zod';
import { parseResponse } from './httpClient';
import { normalizeServiceError, ServiceError } from './errors';
import { modelPricingSchema } from '../domain/modelPricing';

const endpoint = z
  .string()
  .trim()
  .url()
  .max(500)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        ['https:', 'http:'].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash
      );
    } catch {
      return false;
    }
  }, 'Use an HTTP(S) base URL without credentials, query parameters or fragments.');
const fields = {
  provider: z
    .enum(['openrouter', 'huggingface', 'ollama', 'openai', 'anthropic', 'gemini', 'other'])
    .optional(),
  purpose: z.enum(['generation', 'embedding']).optional(),
  name: z.string().trim().min(1).max(120),
  providerModel: z.string().trim().min(1).max(200),
  enabled: z.boolean(),
  availableToUsers: z.boolean(),
  pricing: modelPricingSchema.optional(),
  temperature: z.number().finite().min(0).max(2),
  maxOutputTokens: z.number().int().min(128).max(1_048_576),
  contextWindow: z.number().int().min(128).max(2_097_152).optional(),
  topP: z.number().finite().min(0).max(1).optional(),
  timeoutSeconds: z.number().int().min(5).max(600).optional(),
  streaming: z.boolean().optional(),
  structuredOutput: z.boolean().optional(),
};
export const modelProtocolSchema = z.enum([
  'openai-compatible',
  'anthropic',
  'gemini',
  'ollama',
  'server-runtime',
  'custom',
]);
const configuration = z.object({
  ...fields,
  hosting: z.enum(['api', 'local']),
  protocol: modelProtocolSchema,
  endpoint: endpoint.optional(),
  deploymentRef: z.string().trim().min(1).max(500).optional(),
  authentication: z.enum(['none', 'api-key']).optional(),
  adapterId: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/)
    .optional(),
});
function validateConfiguration(value: z.infer<typeof configuration>, context: z.RefinementCtx) {
  if (
    value.authentication === 'api-key' &&
    value.endpoint &&
    !value.endpoint.startsWith('https://')
  )
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endpoint'],
      message: 'Authenticated connections require HTTPS.',
    });
  if (value.protocol === 'server-runtime') {
    if (
      value.hosting !== 'local' ||
      !value.deploymentRef ||
      value.endpoint ||
      value.authentication === 'api-key'
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['deploymentRef'],
        message:
          'A server-managed local model needs a deployment reference, without a URL or API key.',
      });
  } else {
    if (!value.endpoint || (value.hosting === 'api' && !value.endpoint.startsWith('https://')))
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endpoint'],
        message: 'Supply an HTTPS API base URL or an HTTP(S) local service URL.',
      });
    if (value.deploymentRef)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['deploymentRef'],
        message: 'Deployment references are only used by server-managed local models.',
      });
  }
  if (value.protocol === 'custom' ? !value.adapterId : Boolean(value.adapterId))
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['adapterId'],
      message:
        'Use a registered adapter identifier only with the registered-adapter connection format.',
    });
  if (value.contextWindow !== undefined && value.maxOutputTokens > value.contextWindow)
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['maxOutputTokens'],
      message: 'Maximum output tokens cannot exceed the context window.',
    });
}
const modelId = z.string().min(1).max(200);
export const managedModelSchema = configuration
  .extend({
    id: modelId,
    credentialConfigured: z.boolean(),
    status: z.enum(['demo', 'untested', 'ready', 'failed']),
    icon: z.string().max(70_000).nullish(),
    /** A saved key's last four characters behind dots, or "unreadable"; never the key itself. */
    keyHint: z.string().max(40).nullish(),
  })
  .superRefine(validateConfiguration);
export const modelWriteSchema = configuration
  .extend({ id: modelId.optional(), apiKey: z.string().trim().min(1).max(10_000).optional() })
  .superRefine((value, context) => {
    validateConfiguration(value, context);
    const authentication = value.authentication ?? (value.hosting === 'api' ? 'api-key' : 'none');
    if (authentication === 'api-key' && !value.id && !value.apiKey)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['apiKey'],
        message: 'Enter an API key for a new authenticated connection.',
      });
    if ((authentication === 'none' || value.protocol === 'server-runtime') && value.apiKey)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['apiKey'],
        message: 'This connection does not use an API key.',
      });
  });
export type ManagedModel = z.infer<typeof managedModelSchema>;
export type ModelWrite = z.infer<typeof modelWriteSchema>;
export const retrievalPolicySchema = z.object({
  mode: z.enum(['keyword', 'hybrid']),
  modelId: z.string().nullable(),
  approved: z.boolean(),
  minimumSimilarity: z.number().finite().min(0).max(1),
});
export type RetrievalPolicy = z.infer<typeof retrievalPolicySchema>;
export const defaultModelPolicySchema = z.object({
  strategy: z.enum(['manual', 'fastest', 'cheapest']),
  selectionCategory: z.enum(['manual', 'fastest', 'cheapest']).optional(),
  modelId: z.string().min(1).max(200).nullable(),
  lookbackDays: z.number().int().min(1).max(90),
  minimumSamples: z.number().int().min(5).max(1000),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
export type DefaultModelPolicy = z.infer<typeof defaultModelPolicySchema>;
export const pricingCheckSchema = z.object({
  modelId: z.string().min(1),
  checkedAt: z.string().datetime(),
  status: z.enum(['matched', 'changed', 'unavailable']),
  message: z.string().min(1).max(2000),
  detectedPricing: modelPricingSchema.optional(),
});
export type PricingCheck = z.infer<typeof pricingCheckSchema>;
/** One model's recent provider failures on this server; skippedUntil is set while answers go to the next model. */
export const modelHealthSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(200),
  health: z.object({
    consecutiveFailures: z.number().int().min(0),
    lastError: z.string().max(100).nullish(),
    lastFailureAt: z.string().datetime({ offset: true }).nullish(),
    lastSuccessAt: z.string().datetime({ offset: true }).nullish(),
    skippedUntil: z.string().datetime({ offset: true }).nullish(),
  }),
});
export type ModelHealthRow = z.infer<typeof modelHealthSchema>;
export const localWeightSchema = z.object({
  path: z.string().min(1).max(500),
  kind: z.enum(['gguf', 'gguf-split', 'safetensors']),
  sizeBytes: z.number().int().min(0),
});
export const localOptionsSchema = z.object({
  configured: z.boolean(),
  weights: z.array(localWeightSchema).max(200),
  remoteHosts: z.array(z.string().max(255)).max(50),
  importAvailable: z.boolean(),
});
export type LocalOptions = z.infer<typeof localOptionsSchema>;
export const importJobSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(100),
  path: z.string().max(500),
  status: z.enum(['queued', 'running', 'done', 'failed']),
  message: z.string().max(1000).nullish(),
});
export type ImportJob = z.infer<typeof importJobSchema>;
export const trashedModelSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().min(1).max(200),
  providerModel: z.string().max(200),
  hosting: z.string().max(20),
  deletedAt: z.string().min(1),
});
export type TrashedModel = z.infer<typeof trashedModelSchema>;
export interface ModelAdminService {
  listTrash?(signal?: AbortSignal): Promise<TrashedModel[]>;
  restore?(id: string): Promise<void>;
  purge?(id: string): Promise<void>;
  localOptions?(signal?: AbortSignal): Promise<LocalOptions>;
  importWeights?(path: string, name: string): Promise<ImportJob>;
  importStatus?(id: string, signal?: AbortSignal): Promise<ImportJob>;
  getRetrievalPolicy?(signal?: AbortSignal): Promise<RetrievalPolicy>;
  setRetrievalPolicy?(policy: RetrievalPolicy): Promise<RetrievalPolicy>;
  discoverLocal?(endpoint: string, signal?: AbortSignal): Promise<string[]>;
  test?(id: string): Promise<ManagedModel>;
  reorder?(ids: string[]): Promise<ManagedModel[]>;
  /** Sets a model's icon: "icon:<name>", a small data:image URL, or "" for the automatic brand mark. */
  setIcon?(id: string, icon: string): Promise<void>;
  verifyPricing?(id: string): Promise<PricingCheck>;
  pricingAlerts?(signal?: AbortSignal): Promise<PricingCheck[]>;
  /** Each model's recent failures and whether answers skip it for now (automatic fallback). */
  modelHealth?(signal?: AbortSignal): Promise<ModelHealthRow[]>;
  getDefaultPolicy?(signal?: AbortSignal): Promise<DefaultModelPolicy>;
  setDefaultPolicy?(policy: DefaultModelPolicy): Promise<DefaultModelPolicy>;
  list(signal?: AbortSignal): Promise<ManagedModel[]>;
  save(input: ModelWrite): Promise<ManagedModel>;
  remove(id: string): Promise<void>;
  setEnabled?(id: string, enabled: boolean): Promise<ManagedModel>;
}
export interface ModelAdminTransport {
  listTrash?(signal?: AbortSignal): Promise<unknown>;
  restore?(id: string): Promise<void>;
  purge?(id: string): Promise<void>;
  localOptions?(signal?: AbortSignal): Promise<unknown>;
  importWeights?(path: string, name: string): Promise<unknown>;
  importStatus?(id: string, signal?: AbortSignal): Promise<unknown>;
  getRetrievalPolicy?(signal?: AbortSignal): Promise<unknown>;
  setRetrievalPolicy?(policy: RetrievalPolicy): Promise<unknown>;
  discoverLocal?(endpoint: string, signal?: AbortSignal): Promise<unknown>;
  test?(id: string): Promise<unknown>;
  reorder?(ids: string[]): Promise<unknown>;
  setIcon?(id: string, icon: string): Promise<unknown>;
  verifyPricing?(id: string): Promise<unknown>;
  pricingAlerts?(signal?: AbortSignal): Promise<unknown>;
  modelHealth?(signal?: AbortSignal): Promise<unknown>;
  getDefaultPolicy?(signal?: AbortSignal): Promise<unknown>;
  setDefaultPolicy?(policy: DefaultModelPolicy): Promise<unknown>;
  list(signal?: AbortSignal): Promise<unknown>;
  save(input: ModelWrite): Promise<unknown>;
  remove(id: string): Promise<void>;
  setEnabled?(id: string, enabled: boolean): Promise<unknown>;
}
const catalog = z
  .array(managedModelSchema)
  .max(500)
  .refine(
    (models) => new Set(models.map((model) => model.id)).size === models.length,
    'Model IDs must be unique.',
  );
function input<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ServiceError('validation');
  return parsed.data;
}
async function boundary<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw new ServiceError(normalizeServiceError(error).code);
  }
}
export function createModelAdminService(transport: ModelAdminTransport): ModelAdminService {
  const setEnabled = transport.setEnabled;
  return {
    ...(transport.listTrash
      ? {
          listTrash: (signal?: AbortSignal) =>
            boundary(async () =>
              parseResponse(
                z.array(trashedModelSchema).max(500),
                await transport.listTrash!(signal),
              ),
            ),
        }
      : {}),
    ...(transport.restore
      ? {
          restore: (id: string) =>
            boundary(async () => {
              await transport.restore!(modelId.parse(id));
            }),
        }
      : {}),
    ...(transport.purge
      ? {
          purge: (id: string) =>
            boundary(async () => {
              await transport.purge!(modelId.parse(id));
            }),
        }
      : {}),
    ...(transport.getRetrievalPolicy
      ? {
          getRetrievalPolicy: (signal?: AbortSignal) =>
            boundary(async () =>
              parseResponse(retrievalPolicySchema, await transport.getRetrievalPolicy!(signal)),
            ),
        }
      : {}),
    ...(transport.setRetrievalPolicy
      ? {
          setRetrievalPolicy: (value: RetrievalPolicy) =>
            boundary(async () => {
              const policy = input(retrievalPolicySchema, value);
              if (policy.mode === 'hybrid' && (!policy.modelId || !policy.approved))
                throw new ServiceError('validation');
              return parseResponse(
                retrievalPolicySchema,
                await transport.setRetrievalPolicy!(policy),
              );
            }),
        }
      : {}),
    ...(transport.discoverLocal
      ? {
          discoverLocal: (endpoint: string, signal?: AbortSignal) =>
            boundary(async () => {
              if (!['http://127.0.0.1:11434', 'http://127.0.0.1:11435'].includes(endpoint))
                throw new ServiceError('validation');
              return parseResponse(
                z
                  .array(
                    z
                      .string()
                      .max(200)
                      .regex(/^[A-Za-z0-9][A-Za-z0-9/_.:-]{0,199}$/),
                  )
                  .max(500),
                await transport.discoverLocal!(endpoint, signal),
              );
            }),
        }
      : {}),
    ...(transport.localOptions
      ? {
          localOptions: (signal?: AbortSignal) =>
            boundary(async () =>
              parseResponse(localOptionsSchema, await transport.localOptions!(signal)),
            ),
        }
      : {}),
    ...(transport.importWeights
      ? {
          importWeights: (path: string, name: string) =>
            boundary(async () => {
              const wanted = input(
                z.object({
                  path: z.string().trim().min(1).max(500),
                  name: z
                    .string()
                    .trim()
                    .toLowerCase()
                    .regex(/^[a-z0-9][a-z0-9._-]{0,62}$/),
                }),
                { path, name },
              );
              return parseResponse(
                importJobSchema,
                await transport.importWeights!(wanted.path, wanted.name),
              );
            }),
        }
      : {}),
    ...(transport.importStatus
      ? {
          importStatus: (id: string, signal?: AbortSignal) =>
            boundary(async () =>
              parseResponse(
                importJobSchema,
                await transport.importStatus!(input(z.string().min(1).max(100), id), signal),
              ),
            ),
        }
      : {}),
    ...(transport.test
      ? {
          test: (id: string) =>
            boundary(async () => {
              const target = modelId.parse(id);
              const record = parseResponse(managedModelSchema, await transport.test!(target));
              if (record.id !== target) throw new ServiceError('invalid-response');
              return record;
            }),
        }
      : {}),
    ...(transport.setIcon
      ? {
          setIcon: (id: string, icon: string) =>
            boundary(async () => {
              await transport.setIcon!(modelId.parse(id), icon);
            }),
        }
      : {}),
    ...(transport.reorder
      ? {
          reorder: (ids: string[]) =>
            boundary(async () => {
              const order = z
                .array(modelId)
                .max(500)
                .refine((values) => new Set(values).size === values.length)
                .parse(ids);
              const response = parseResponse(catalog, await transport.reorder!(order));
              if (
                response.length !== order.length ||
                response.some((model, index) => model.id !== order[index])
              )
                throw new ServiceError('invalid-response');
              return response;
            }),
        }
      : {}),
    ...(transport.verifyPricing
      ? {
          verifyPricing: (id: string) =>
            boundary(async () => {
              const target = modelId.parse(id);
              const row = parseResponse(pricingCheckSchema, await transport.verifyPricing!(target));
              if (row.modelId !== target) throw new ServiceError('invalid-response');
              return row;
            }),
        }
      : {}),
    ...(transport.pricingAlerts
      ? {
          pricingAlerts: (signal?: AbortSignal) =>
            boundary(async () =>
              parseResponse(
                z.array(pricingCheckSchema).max(500),
                await transport.pricingAlerts!(signal),
              ),
            ),
        }
      : {}),
    ...(transport.modelHealth
      ? {
          modelHealth: (signal?: AbortSignal) =>
            boundary(async () =>
              parseResponse(
                z.array(modelHealthSchema).max(500),
                await transport.modelHealth!(signal),
              ),
            ),
        }
      : {}),
    ...(transport.getDefaultPolicy
      ? {
          getDefaultPolicy: (signal?: AbortSignal) =>
            boundary(async () =>
              parseResponse(defaultModelPolicySchema, await transport.getDefaultPolicy!(signal)),
            ),
        }
      : {}),
    ...(transport.setDefaultPolicy
      ? {
          setDefaultPolicy: (value: DefaultModelPolicy) =>
            boundary(async () => {
              const policy = defaultModelPolicySchema.parse(value);
              if (policy.strategy === 'manual' && !policy.modelId)
                throw new ServiceError('validation');
              const response = parseResponse(
                defaultModelPolicySchema,
                await transport.setDefaultPolicy!(policy),
              );
              if (
                response.strategy !== policy.strategy ||
                response.modelId !== policy.modelId ||
                (policy.selectionCategory !== undefined &&
                  response.selectionCategory !== policy.selectionCategory)
              )
                throw new ServiceError('invalid-response');
              return response;
            }),
        }
      : {}),
    list: (signal) => boundary(async () => parseResponse(catalog, await transport.list(signal))),
    save: (value) =>
      boundary(async () => {
        const write = input(modelWriteSchema, value);
        const record = parseResponse(managedModelSchema, await transport.save(write));
        if (
          (write.id && record.id !== write.id) ||
          record.enabled !== write.enabled ||
          record.availableToUsers !== write.availableToUsers
        )
          throw new ServiceError('invalid-response');
        if (
          JSON.stringify(record.pricing ?? { mode: 'unknown' }) !==
          JSON.stringify(write.pricing ?? { mode: 'unknown' })
        )
          throw new ServiceError('invalid-response');
        return record;
      }),
    remove: (id) => boundary(() => transport.remove(input(modelId, id))),
    ...(setEnabled
      ? {
          setEnabled: (id: string, enabled: boolean) =>
            boundary(async () => {
              const target = input(modelId, id);
              const state = input(z.boolean(), enabled);
              const record = parseResponse(
                managedModelSchema,
                await setEnabled.call(transport, target, state),
              );
              if (record.id !== target || record.enabled !== state)
                throw new ServiceError('invalid-response');
              return record;
            }),
        }
      : {}),
  };
}
