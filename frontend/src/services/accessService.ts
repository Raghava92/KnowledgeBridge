import { z } from 'zod';
import { normalizeServiceError, ServiceError } from './errors';
import { parseResponse } from './httpClient';

export const accessRoleSchema = z.enum(['USER', 'ADMIN']);
export const accessUserSchema = z.object({
  id: z.string().min(1),
  email: z.string().min(1),
  name: z.string().min(1),
  role: accessRoleSchema,
  enabled: z.boolean(),
  locked: z.boolean(),
  groups: z.array(z.string().min(1)),
  createdAt: z.string().datetime(),
  lastLoginAt: z.string().datetime().nullish(),
  /** No sign-in method works until an administrator unfreezes the account. */
  frozen: z.boolean().optional(),
  /** How the person joined: added by an administrator, or on first sign-in through an allowed email domain. */
  source: z.enum(['manual', 'domain']).optional(),
});
/** An email domain whose people get an account on their first email-code sign-in, and the groups they join. */
export const accessDomainSchema = z.object({
  domain: z.string().min(3).max(253),
  groups: z.array(z.string().min(1)).default([]),
});
export type AccessDomain = z.infer<typeof accessDomainSchema>;
/** A single sign-on provider as an administrator sees it; the client secret is never returned, only whether one is stored. */
export const ssoProviderSchema = z.object({
  id: z.enum(['google', 'microsoft', 'okta']),
  name: z.string().min(1).max(40),
  enabled: z.boolean(),
  clientId: z.string().max(200),
  directory: z.string().max(253),
  secretSet: z.boolean(),
  redirectUri: z.string().url(),
  ready: z.boolean(),
});
export type SsoProvider = z.infer<typeof ssoProviderSchema>;
/** A provider update; a blank or missing secret keeps the stored one. */
export type SsoUpdate = {
  enabled?: boolean;
  clientId?: string;
  directory?: string;
  clientSecret?: string;
};
export const accessGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  system: z.boolean().default(false),
  members: z.number().int().nonnegative().default(0),
  documents: z.number().int().nonnegative().default(0),
  trashed: z.number().int().nonnegative().default(0),
  ready: z.boolean().default(true),
  createdAt: z.string().datetime().optional(),
  // The search source is still being set up in the background (the group can already be staffed).
  preparing: z.boolean().optional(),
});
export const groupMemberSchema = z.object({
  id: z.string().min(1),
  email: z.string().min(1),
  name: z.string().min(1),
  role: accessRoleSchema,
  enabled: z.boolean(),
});
export const trashedPersonSchema = z.object({
  id: z.string().min(1),
  email: z.string().min(1),
  name: z.string().min(1),
  role: accessRoleSchema,
  trashedAt: z.string().datetime(),
  purgeAt: z.string().datetime(),
  documents: z.number().int().nonnegative(),
});
export const trashedGroupSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  members: z.number().int().nonnegative(),
  documents: z.number().int().nonnegative(),
  trashed: z.number().int().nonnegative(),
  trashedAt: z.string().datetime(),
  purgeAt: z.string().datetime(),
  purgeable: z.boolean(),
});
export const accessTrashSchema = z.object({
  retentionDays: z.number().int().min(1).max(365),
  people: z.array(trashedPersonSchema),
  groups: z.array(trashedGroupSchema),
});
export const capabilitiesSchema = z.object({ groupProvisioning: z.boolean() });
export const auditEntrySchema = z.object({
  id: z.number(),
  at: z.string().datetime(),
  actor: z.string().nullable(),
  action: z.string(),
  target: z.string().nullable(),
  detail: z.string().nullable(),
});
export const cacheStatsSchema = z.object({
  enabled: z.boolean(),
  ttlHours: z.number().int().min(0).max(720),
  entries: z.number().int().nonnegative(),
  reuses: z.number().int().nonnegative(),
  hitsSinceStart: z.number().int().nonnegative(),
  missesSinceStart: z.number().int().nonnegative(),
  sizeBytes: z.number().int().nonnegative().optional(),
  location: z.string().optional(),
});
export const cacheEntryPageSchema = z.object({
  total: z.number().int().nonnegative(),
  entries: z.array(
    z.object({
      key: z.string(),
      question: z.string().nullable().optional(),
      answer: z.string().nullable().optional(),
      createdAt: z.string(),
      hits: z.number(),
      bytes: z.number(),
      sources: z.array(z.object({ id: z.string(), title: z.string() })),
    }),
  ),
});
export type CacheEntryPage = z.infer<typeof cacheEntryPageSchema>;
export type CacheStats = z.infer<typeof cacheStatsSchema>;
export const healthSchema = z.object({
  database: z.boolean(),
  databaseMillis: z.number().optional(),
  duplicatesWaiting: z.number().int().min(0).optional(),
  search: z.array(
    z.object({
      group: z.string(),
      name: z.string().optional(),
      ok: z.boolean(),
      code: z.string().optional(),
      millis: z.number().optional(),
    }),
  ),
  failedDocuments: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        error: z.string().nullable().optional(),
        group: z.string().optional(),
      }),
    )
    .optional(),
  answers: z
    .object({
      answered: z.number(),
      reusedExact: z.number(),
      reusedSimilar: z.number(),
      gaps: z.number(),
      providerFailures: z.number(),
      providerRetries: z.number(),
      gapReasons: z.record(z.string(), z.number()),
      recent: z.array(
        z.object({
          at: z.string(),
          kind: z.string(),
          reason: z.string().nullable().optional(),
          model: z.string().nullable().optional(),
        }),
      ),
    })
    .optional(),
  profile: z.string().optional(),
  version: z.string().optional(),
  diskFreeGb: z.number().optional(),
  diskTotalGb: z.number().optional(),
  threads: z.number().optional(),
  processors: z.number().optional(),
  cpuPercent: z.number().optional(),
  requests24h: z.number().optional(),
  problems24h: z.number().optional(),
  averageAnswerMillis24h: z.number().optional(),
  lockedAccounts: z.number().optional(),
  failedSignIns24h: z.number().optional(),
  uptimeSeconds: z.number().optional(),
  memoryUsedMb: z.number().optional(),
  memoryMaxMb: z.number().optional(),
  javaVersion: z.string().optional(),
  answerModels: z.number().int().nonnegative(),
  defaultModel: z.string().nullable(),
  secretStorage: z.boolean(),
  groupProvisioning: z.boolean(),
  documents: z.record(z.string(), z.number()),
  checkedAt: z.string().datetime(),
});
export const modelTestSchema = z.object({
  ok: z.boolean(),
  millis: z.number(),
  model: z.string().optional(),
  error: z.string().optional(),
});
export type ModelTest = z.infer<typeof modelTestSchema>;
export const reindexProgressSchema = z.object({
  total: z.number(),
  completed: z.number(),
  pending: z.number(),
  processing: z.number(),
  failed: z.number(),
  running: z.boolean(),
});

export const newUserSchema = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().min(1).max(120),
  role: accessRoleSchema,
  groups: z.array(z.string().min(1)).max(100),
  password: z.string().min(12).max(75),
});
export const userChangeSchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: accessRoleSchema,
  enabled: z.boolean(),
  groups: z.array(z.string().min(1)).max(100),
});
export const newGroupSchema = z.object({
  id: z
    .string()
    .regex(
      /^[a-z][a-z0-9-]{1,30}$/,
      'Use 2-31 lowercase letters, digits or hyphens, starting with a letter.',
    ),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500),
});
export const groupChangeSchema = newGroupSchema.omit({ id: true });

export type AccessUser = z.infer<typeof accessUserSchema>;
export type AccessGroup = z.infer<typeof accessGroupSchema>;
export type TrashedPerson = z.infer<typeof trashedPersonSchema>;
export type TrashedGroup = z.infer<typeof trashedGroupSchema>;
export type AccessTrash = z.infer<typeof accessTrashSchema>;
export type GroupMember = z.infer<typeof groupMemberSchema>;
export type AuditEntry = z.infer<typeof auditEntrySchema>;
export type SystemHealth = z.infer<typeof healthSchema>;
export type ReindexProgress = z.infer<typeof reindexProgressSchema>;
export type NewUser = z.infer<typeof newUserSchema>;
export type UserChange = z.infer<typeof userChangeSchema>;
export type NewGroup = z.infer<typeof newGroupSchema>;
export type GroupChange = z.infer<typeof groupChangeSchema>;

export interface AccessTransport {
  users(signal?: AbortSignal): Promise<unknown>;
  groups(signal?: AbortSignal): Promise<unknown>;
  createUser(input: NewUser): Promise<unknown>;
  updateUser(id: string, input: UserChange): Promise<unknown>;
  resetPassword(id: string, password: string): Promise<void>;
  unlock(id: string): Promise<unknown>;
  signOutEverywhere(id: string): Promise<unknown>;
  resetSecurity(id: string): Promise<unknown>;
  freeze?(id: string, frozen: boolean): Promise<unknown>;
  domains?(signal?: AbortSignal): Promise<unknown>;
  saveDomains?(rules: AccessDomain[]): Promise<unknown>;
  signUp?(signal?: AbortSignal): Promise<unknown>;
  setSignUp?(open: boolean): Promise<unknown>;
  sso?(signal?: AbortSignal): Promise<unknown>;
  saveSso?(provider: SsoProvider['id'], update: SsoUpdate): Promise<unknown>;
  trashUser(id: string): Promise<void>;
  restoreUser(id: string): Promise<unknown>;
  deleteUser(id: string, confirmEmail: string): Promise<void>;
  trash(signal?: AbortSignal): Promise<unknown>;
  setTrashRetention(days: number): Promise<unknown>;
  stepUp?(signal?: AbortSignal): Promise<unknown>;
  setStepUp?(required: boolean): Promise<unknown>;
  trashGroup(id: string): Promise<void>;
  restoreGroup(id: string): Promise<unknown>;
  capabilities(signal?: AbortSignal): Promise<unknown>;
  createGroup(input: NewGroup): Promise<unknown>;
  updateGroup(id: string, input: GroupChange): Promise<unknown>;
  deleteGroup(id: string, confirm: string): Promise<void>;
  groupMembers(id: string, signal?: AbortSignal): Promise<unknown>;
  changeMembers(id: string, add: string[], remove: string[]): Promise<unknown>;
  moveMembers(from: string, to: string, people: string[]): Promise<void>;
  audit(limit: number, signal?: AbortSignal): Promise<unknown>;
  clearAudit(confirm: string): Promise<void>;
  cache(signal?: AbortSignal): Promise<unknown>;
  saveCache(change: {
    enabled?: boolean | undefined;
    ttlHours?: number | undefined;
  }): Promise<unknown>;
  clearCache(): Promise<unknown>;
  cacheEntries?(query: string, page: number, size: number, signal?: AbortSignal): Promise<unknown>;
  removeCacheEntry?(key: string): Promise<unknown>;
  removeCacheBySource?(sourceId: string): Promise<unknown>;
  health(signal?: AbortSignal): Promise<unknown>;
  startReindex(): Promise<unknown>;
  testModel?(): Promise<unknown>;
  reindexProgress(signal?: AbortSignal): Promise<unknown>;
}
export interface AccessService {
  users(signal?: AbortSignal): Promise<AccessUser[]>;
  groups(signal?: AbortSignal): Promise<AccessGroup[]>;
  createUser(input: NewUser): Promise<AccessUser>;
  updateUser(id: string, input: UserChange): Promise<AccessUser>;
  resetPassword(id: string, password: string): Promise<void>;
  unlock(id: string): Promise<AccessUser>;
  signOutEverywhere(id: string): Promise<AccessUser>;
  /** Freezes or unfreezes an account: while frozen, no password, code, passkey, authenticator or recovery works. */
  freeze?(id: string, frozen: boolean): Promise<AccessUser>;
  /** Email domains whose people can join on their own by signing in with an email code. */
  domains?(signal?: AbortSignal): Promise<AccessDomain[]>;
  saveDomains?(rules: AccessDomain[]): Promise<AccessDomain[]>;
  /** Whether anyone may create a member account with an email code (off by default). */
  signUp?(signal?: AbortSignal): Promise<boolean>;
  setSignUp?(open: boolean): Promise<boolean>;
  /** Google, Microsoft and Okta sign-in, each off until an administrator sets it up. */
  sso?(signal?: AbortSignal): Promise<SsoProvider[]>;
  saveSso?(provider: SsoProvider['id'], update: SsoUpdate): Promise<SsoProvider[]>;
  /** Removes a person's authenticator, phone, recovery email, passkeys and backup codes and turns their password back on. */
  resetSecurity(id: string): Promise<AccessUser>;
  /** Moves a person to Trash: no sign-in, no access, nothing deleted. */
  trashUser(id: string): Promise<void>;
  restoreUser(id: string): Promise<AccessUser>;
  /** Permanent deletion; the person's content moves to the administrator. */
  deleteUser(id: string, confirmEmail: string): Promise<void>;
  trash(signal?: AbortSignal): Promise<AccessTrash>;
  /** Changes how long people and groups stay in this Trash; Knowledge Trash has its own period. */
  setTrashRetention(days: number): Promise<AccessTrash>;
  /** Whether administrators confirm sensitive actions with their password (absent on older servers). */
  stepUp?(signal?: AbortSignal): Promise<boolean>;
  setStepUp?(required: boolean): Promise<boolean>;
  trashGroup(id: string): Promise<void>;
  restoreGroup(id: string): Promise<AccessGroup>;
  capabilities(signal?: AbortSignal): Promise<{ groupProvisioning: boolean }>;
  createGroup(input: NewGroup): Promise<AccessGroup>;
  updateGroup(id: string, input: GroupChange): Promise<AccessGroup>;
  deleteGroup(id: string, confirm: string): Promise<void>;
  groupMembers(id: string, signal?: AbortSignal): Promise<GroupMember[]>;
  changeMembers(id: string, add: string[], remove: string[]): Promise<GroupMember[]>;
  moveMembers(from: string, to: string, people: string[]): Promise<void>;
  audit(limit?: number, signal?: AbortSignal): Promise<AuditEntry[]>;
  /** Removes the whole activity log; the clearing itself is recorded as the first new entry. */
  clearAudit(confirm: string): Promise<void>;
  cache(signal?: AbortSignal): Promise<CacheStats>;
  saveCache(change: {
    enabled?: boolean | undefined;
    ttlHours?: number | undefined;
  }): Promise<CacheStats>;
  clearCache(): Promise<number>;
  cacheEntries?(
    query: string,
    page: number,
    size: number,
    signal?: AbortSignal,
  ): Promise<CacheEntryPage>;
  removeCacheEntry?(key: string): Promise<void>;
  removeCacheBySource?(sourceId: string): Promise<number>;
  health(signal?: AbortSignal): Promise<SystemHealth>;
  startReindex(): Promise<number>;
  testModel?(): Promise<ModelTest>;
  reindexProgress(signal?: AbortSignal): Promise<ReindexProgress>;
}

function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ServiceError('validation', parsed.error.issues[0]?.message);
  return parsed.data;
}
async function boundary<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw normalizeServiceError(error);
  }
}
const identifier = z.string().min(1).max(200);
const people = z.array(z.string().regex(/^\d+$/)).max(500);

export function createAccessService(transport: AccessTransport): AccessService {
  return {
    users: (signal) =>
      boundary(async () => parseResponse(z.array(accessUserSchema), await transport.users(signal))),
    groups: (signal) =>
      boundary(async () =>
        parseResponse(z.array(accessGroupSchema), await transport.groups(signal)),
      ),
    createUser: (input) =>
      boundary(async () =>
        parseResponse(accessUserSchema, await transport.createUser(validate(newUserSchema, input))),
      ),
    updateUser: (id, input) =>
      boundary(async () =>
        parseResponse(
          accessUserSchema,
          await transport.updateUser(validate(identifier, id), validate(userChangeSchema, input)),
        ),
      ),
    resetPassword: (id, password) =>
      boundary(() =>
        transport.resetPassword(
          validate(identifier, id),
          validate(newUserSchema.shape.password, password),
        ),
      ),
    unlock: (id) =>
      boundary(async () =>
        parseResponse(accessUserSchema, await transport.unlock(validate(identifier, id))),
      ),
    signOutEverywhere: (id) =>
      boundary(async () =>
        parseResponse(
          accessUserSchema,
          await transport.signOutEverywhere(validate(identifier, id)),
        ),
      ),
    resetSecurity: (id) =>
      boundary(async () =>
        parseResponse(accessUserSchema, await transport.resetSecurity(validate(identifier, id))),
      ),
    ...(transport.freeze
      ? {
          freeze: (id: string, frozen: boolean) =>
            boundary(async () =>
              parseResponse(
                accessUserSchema,
                await transport.freeze!(validate(identifier, id), frozen),
              ),
            ),
        }
      : {}),
    ...(transport.domains
      ? {
          domains: (signal?: AbortSignal) =>
            boundary(
              async () =>
                parseResponse(
                  z.object({ rules: z.array(accessDomainSchema) }),
                  await transport.domains!(signal),
                ).rules,
            ),
        }
      : {}),
    ...(transport.sso
      ? {
          sso: (signal?: AbortSignal) =>
            boundary(async () =>
              parseResponse(z.array(ssoProviderSchema).max(10), await transport.sso!(signal)),
            ),
        }
      : {}),
    ...(transport.saveSso
      ? {
          saveSso: (provider: SsoProvider['id'], update: SsoUpdate) =>
            boundary(async () =>
              parseResponse(
                z.array(ssoProviderSchema).max(10),
                await transport.saveSso!(provider, update),
              ),
            ),
        }
      : {}),
    ...(transport.signUp
      ? {
          signUp: (signal?: AbortSignal) =>
            boundary(
              async () =>
                parseResponse(z.object({ open: z.boolean() }), await transport.signUp!(signal))
                  .open,
            ),
        }
      : {}),
    ...(transport.setSignUp
      ? {
          setSignUp: (open: boolean) =>
            boundary(
              async () =>
                parseResponse(
                  z.object({ open: z.boolean() }),
                  await transport.setSignUp!(validate(z.boolean(), open)),
                ).open,
            ),
        }
      : {}),
    ...(transport.saveDomains
      ? {
          saveDomains: (rules: AccessDomain[]) =>
            boundary(
              async () =>
                parseResponse(
                  z.object({ rules: z.array(accessDomainSchema) }),
                  await transport.saveDomains!(
                    validate(z.array(accessDomainSchema).max(50), rules),
                  ),
                ).rules,
            ),
        }
      : {}),
    trashUser: (id) => boundary(() => transport.trashUser(validate(identifier, id))),
    restoreUser: (id) =>
      boundary(async () =>
        parseResponse(accessUserSchema, await transport.restoreUser(validate(identifier, id))),
      ),
    trash: (signal) =>
      boundary(async () => parseResponse(accessTrashSchema, await transport.trash(signal))),
    ...(transport.stepUp
      ? {
          stepUp: (signal?: AbortSignal) =>
            boundary(
              async () =>
                parseResponse(z.object({ required: z.boolean() }), await transport.stepUp!(signal))
                  .required,
            ),
        }
      : {}),
    ...(transport.setStepUp
      ? {
          setStepUp: (required: boolean) =>
            boundary(
              async () =>
                parseResponse(
                  z.object({ required: z.boolean() }),
                  await transport.setStepUp!(z.boolean().parse(required)),
                ).required,
            ),
        }
      : {}),
    setTrashRetention: (days) =>
      boundary(async () =>
        parseResponse(
          accessTrashSchema,
          await transport.setTrashRetention(validate(z.number().int().min(1).max(365), days)),
        ),
      ),
    trashGroup: (id) => boundary(() => transport.trashGroup(validate(identifier, id))),
    restoreGroup: (id) =>
      boundary(async () =>
        parseResponse(accessGroupSchema, await transport.restoreGroup(validate(identifier, id))),
      ),
    deleteUser: (id, confirmEmail) =>
      boundary(() =>
        transport.deleteUser(
          validate(identifier, id),
          validate(z.string().min(3).max(254), confirmEmail),
        ),
      ),
    capabilities: (signal) =>
      boundary(async () => parseResponse(capabilitiesSchema, await transport.capabilities(signal))),
    createGroup: (input) =>
      boundary(async () =>
        parseResponse(
          accessGroupSchema,
          await transport.createGroup(validate(newGroupSchema, input)),
        ),
      ),
    updateGroup: (id, input) =>
      boundary(async () =>
        parseResponse(
          accessGroupSchema,
          await transport.updateGroup(validate(identifier, id), validate(groupChangeSchema, input)),
        ),
      ),
    deleteGroup: (id, confirm) =>
      boundary(() =>
        transport.deleteGroup(validate(identifier, id), validate(identifier, confirm)),
      ),
    groupMembers: (id, signal) =>
      boundary(async () =>
        parseResponse(
          z.array(groupMemberSchema),
          await transport.groupMembers(validate(identifier, id), signal),
        ),
      ),
    changeMembers: (id, add, remove) =>
      boundary(async () =>
        parseResponse(
          z.array(groupMemberSchema),
          await transport.changeMembers(
            validate(identifier, id),
            validate(people, add),
            validate(people, remove),
          ),
        ),
      ),
    moveMembers: (from, to, ids) =>
      boundary(() =>
        transport.moveMembers(
          validate(identifier, from),
          validate(identifier, to),
          validate(people.min(1), ids),
        ),
      ),
    audit: (limit = 100, signal) =>
      boundary(async () =>
        parseResponse(
          z.array(auditEntrySchema),
          await transport.audit(Math.min(Math.max(1, limit), 500), signal),
        ),
      ),
    clearAudit: (confirm) =>
      boundary(() => transport.clearAudit(validate(z.literal('CLEAR'), confirm))),
    cache: (signal) =>
      boundary(async () => parseResponse(cacheStatsSchema, await transport.cache(signal))),
    saveCache: (change) =>
      boundary(async () =>
        parseResponse(
          cacheStatsSchema,
          await transport.saveCache(
            validate(
              z.object({
                enabled: z.boolean().optional(),
                ttlHours: z.number().int().min(0).max(720).optional(),
              }),
              change,
            ),
          ),
        ),
      ),
    ...(transport.cacheEntries
      ? {
          cacheEntries: (query: string, page: number, size: number, signal?: AbortSignal) =>
            boundary(async () =>
              parseResponse(
                cacheEntryPageSchema,
                await transport.cacheEntries!(
                  query.slice(0, 200),
                  Math.max(0, page),
                  Math.min(100, Math.max(1, size)),
                  signal,
                ),
              ),
            ),
        }
      : {}),
    ...(transport.removeCacheEntry
      ? {
          removeCacheEntry: (key: string) =>
            boundary(async () => {
              await transport.removeCacheEntry!(validate(z.string().min(1).max(200), key));
            }),
        }
      : {}),
    ...(transport.removeCacheBySource
      ? {
          removeCacheBySource: (sourceId: string) =>
            boundary(
              async () =>
                parseResponse(
                  z.object({ removed: z.number().int().nonnegative() }),
                  await transport.removeCacheBySource!(
                    validate(z.string().min(1).max(200), sourceId),
                  ),
                ).removed,
            ),
        }
      : {}),
    clearCache: () =>
      boundary(
        async () =>
          parseResponse(
            z.object({ removed: z.number().int().nonnegative() }),
            await transport.clearCache(),
          ).removed,
      ),
    health: (signal) =>
      boundary(async () => parseResponse(healthSchema, await transport.health(signal))),
    startReindex: () =>
      boundary(
        async () =>
          parseResponse(
            z.object({ queued: z.number().int().nonnegative() }),
            await transport.startReindex(),
          ).queued,
      ),
    ...(transport.testModel
      ? {
          testModel: () =>
            boundary(async () => parseResponse(modelTestSchema, await transport.testModel!())),
        }
      : {}),
    reindexProgress: (signal) =>
      boundary(async () =>
        parseResponse(reindexProgressSchema, await transport.reindexProgress(signal)),
      ),
  };
}
