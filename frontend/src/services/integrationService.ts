import { z } from 'zod';
import { parseResponse } from './httpClient';
import { normalizeServiceError, ServiceError } from './errors';
export const integrationProviderSchema = z.enum([
  'teams',
  'slack',
  'github',
  'confluence',
  'jira',
  'drive',
  'rest',
  'gmail',
  'outlook',
  'onedrive',
]);
export const integrationDraftSchema = z.object({
  provider: integrationProviderSchema,
  scopes: z.array(z.string().trim().min(1).max(200)).max(100),
  syncPolicy: z.enum(['manual', 'hourly', 'daily']),
  groupId: z.string().max(100).nullish(),
  // S4: a source sent to its own access group instead of groupId.
  sourceGroups: z.record(z.string(), z.string()).optional(),
});
const integrationSchema = integrationDraftSchema.extend({
  name: z.string().min(1),
  message: z.string().max(100).nullish(),
  enabled: z.boolean().optional(),
  connection: z
    .object({
      status: z.enum(['not-connected', 'connected', 'error']),
      accountLabel: z.string().max(200).nullable(),
    })
    .optional(),
  status: z.enum(['not-connected', 'connected', 'syncing', 'error']),
  lastSyncedAt: z.string().datetime().nullable(),
  // Health: failed runs in a row, and when a rate-limited plugin may sync again (absent on older servers).
  failureStreak: z.number().int().nonnegative().optional(),
  retryAfter: z.string().datetime().nullish(),
  // An administrator's icon: "icon:<name>" or a small data:image URL; absent means the automatic brand mark.
  icon: z.string().max(70_000).nullish(),
  // Which connection is live: the plugin's own sync (api) or its MCP server (mcp).
  active: z.enum(['api', 'mcp']).optional(),
  // Whether people can connect their own account: ready, missing (no OAuth application on the server) or none needed.
  signIn: z.enum(['ready', 'missing', 'none']).optional(),
});
const integrationListSchema = z
  .array(integrationSchema)
  .refine(
    (items) => new Set(items.map((item) => item.provider)).size === items.length,
    'Providers must be unique.',
  );
export type Integration = z.infer<typeof integrationSchema>;
/** One sync run: when, what started it, its outcome and counts, and what it could not read (item null: a whole source). */
export const integrationRunSchema = z.object({
  id: z.number().int(),
  trigger: z.string(),
  startedAt: z.string().datetime(),
  finishedAt: z.string().datetime().nullable(),
  outcome: z.string().nullable(),
  created: z.number().int(),
  updated: z.number().int(),
  unchanged: z.number().int(),
  removed: z.number().int(),
  skippedSources: z.number().int(),
  failures: z.array(
    z.object({ source: z.string(), item: z.string().nullable(), code: z.string() }),
  ),
});
export type IntegrationRun = z.infer<typeof integrationRunSchema>;
export type IntegrationDraft = z.infer<typeof integrationDraftSchema>;
export interface IntegrationService {
  list(signal?: AbortSignal): Promise<Integration[]>;
  saveDraft(value: IntegrationDraft): Promise<Integration>;
  setEnabled?(provider: Integration['provider'], enabled: boolean): Promise<Integration>;
  connect?(
    provider: Integration['provider'],
  ): Promise<{ provider: Integration['provider']; authorizationUrl: string }>;
  disconnect?(provider: Integration['provider']): Promise<void>;
  sync?(provider: Integration['provider']): Promise<Integration>;
  /** The plugin's last sync runs, newest first (administrators only). */
  runs?(provider: Integration['provider'], signal?: AbortSignal): Promise<IntegrationRun[]>;
  /** Renames a plugin and sets its icon (administrators only); blank values go back to the defaults. */
  setLook?(provider: Integration['provider'], look: Look): Promise<void>;
  /** The sign-in applications behind the built-in plugins (administrators only). */
  signInApps?(signal?: AbortSignal): Promise<SignInApp[]>;
  /** Stores a sign-in application registered with the provider; a blank secret keeps the stored one. */
  saveSignInApp?(id: string, value: SignInAppInput): Promise<SignInApp[]>;
  /** Removes a stored sign-in application; the server settings, if any, apply again. */
  removeSignInApp?(id: string): Promise<SignInApp[]>;
}
/** One provider registration (Microsoft 365, Google Workspace, GitHub, Slack, Atlassian) and the plugins that share it. */
export const signInAppSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(80),
  plugins: z.array(integrationProviderSchema),
  clientId: z.string().max(200),
  secretSet: z.boolean(),
  directory: z.string().max(253),
  serverSettings: z.boolean(),
  ready: z.boolean(),
  redirectUris: z.array(z.string().max(2048)),
});
export type SignInApp = z.infer<typeof signInAppSchema>;
/** What an administrator sends; the directory is used by Microsoft only. */
export interface SignInAppInput {
  clientId: string;
  clientSecret: string;
  directory?: string;
}
type SignInAppTransport = {
  signInApps?(signal?: AbortSignal): Promise<unknown>;
  saveSignInApp?(id: string, value: SignInAppInput): Promise<unknown>;
  removeSignInApp?(id: string): Promise<unknown>;
};
/** The sign-in application calls, validated like every other response. */
function signInAppCalls(
  transport: SignInAppTransport,
): Pick<IntegrationService, 'signInApps' | 'saveSignInApp' | 'removeSignInApp'> {
  const list = z.array(signInAppSchema);
  const guard = async (run: () => Promise<unknown>) => {
    try {
      return parseResponse(list, await run());
    } catch (error) {
      throw normalizeServiceError(error);
    }
  };
  return {
    ...(transport.signInApps
      ? { signInApps: (signal?: AbortSignal) => guard(() => transport.signInApps!(signal)) }
      : {}),
    ...(transport.saveSignInApp
      ? {
          saveSignInApp: (id: string, value: SignInAppInput) =>
            guard(() => transport.saveSignInApp!(id, value)),
        }
      : {}),
    ...(transport.removeSignInApp
      ? { removeSignInApp: (id: string) => guard(() => transport.removeSignInApp!(id)) }
      : {}),
  };
}
/** A display name and icon chosen by an administrator; empty strings mean "use the default". */
export interface Look {
  name: string;
  icon: string;
}
export function createIntegrationService(
  transport: {
    list(signal?: AbortSignal): Promise<unknown>;
    saveDraft(value: IntegrationDraft): Promise<unknown>;
    setEnabled?(provider: Integration['provider'], enabled: boolean): Promise<unknown>;
    connect?(provider: Integration['provider']): Promise<unknown>;
    disconnect?(provider: Integration['provider']): Promise<void>;
    sync?(provider: Integration['provider']): Promise<unknown>;
    runs?(provider: Integration['provider'], signal?: AbortSignal): Promise<unknown>;
    setLook?(provider: Integration['provider'], look: Look): Promise<unknown>;
  } & SignInAppTransport,
): IntegrationService {
  return {
    ...signInAppCalls(transport),
    ...(transport.connect
      ? {
          connect: async (provider: Integration['provider']) => {
            try {
              const target = integrationProviderSchema.parse(provider);
              const row = parseResponse(
                z.object({
                  provider: integrationProviderSchema,
                  authorizationUrl: z
                    .string()
                    .url()
                    .max(4096)
                    .refine((value) => {
                      const url = new URL(value);
                      return url.protocol === 'https:' && !url.username && !url.password;
                    }),
                }),
                await transport.connect!(target),
              );
              if (row.provider !== target) throw new ServiceError('invalid-response');
              return row;
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    ...(transport.sync
      ? {
          sync: async (provider: Integration['provider']) => {
            try {
              const target = integrationProviderSchema.parse(provider);
              const record = parseResponse(integrationSchema, await transport.sync!(target));
              if (record.provider !== target) throw new ServiceError('invalid-response');
              return record;
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    ...(transport.disconnect
      ? {
          disconnect: async (provider: Integration['provider']) => {
            try {
              await transport.disconnect!(integrationProviderSchema.parse(provider));
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    ...(transport.setEnabled
      ? {
          setEnabled: async (provider: Integration['provider'], enabled: boolean) => {
            try {
              const parsed = integrationProviderSchema.parse(provider);
              const flag = z.boolean().parse(enabled);
              const record = parseResponse(
                integrationSchema,
                await transport.setEnabled!(parsed, flag),
              );
              if (record.provider !== parsed || record.enabled !== flag)
                throw new ServiceError('invalid-response');
              return record;
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    ...(transport.setLook
      ? {
          setLook: async (provider: Integration['provider'], look: Look) => {
            try {
              await transport.setLook!(integrationProviderSchema.parse(provider), look);
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    ...(transport.runs
      ? {
          runs: async (provider: Integration['provider'], signal?: AbortSignal) => {
            try {
              return parseResponse(
                z.array(integrationRunSchema),
                await transport.runs!(integrationProviderSchema.parse(provider), signal),
              );
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    list: async (signal) => {
      try {
        return parseResponse(integrationListSchema, await transport.list(signal));
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    saveDraft: async (value) => {
      try {
        const parsed = integrationDraftSchema.safeParse(value);
        if (!parsed.success)
          throw new ServiceError(
            'validation',
            'Use up to 100 scopes, each 200 characters or fewer.',
          );
        return parseResponse(integrationSchema, await transport.saveDraft(parsed.data));
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
  };
}
