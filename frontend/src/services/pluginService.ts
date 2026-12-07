import { z } from 'zod';
import { normalizeServiceError } from './errors';
import { parseResponse } from './httpClient';

/** A plugin's API connection as the server shows it to administrators (never the key). */
export const pluginApiSchema = z.object({
  listUrl: z.string(),
  itemsPointer: z.string(),
  idField: z.string(),
  titleField: z.string(),
  textField: z.string(),
  versionField: z.string(),
  nextPointer: z.string(),
  authHeader: z.string(),
  hasKey: z.boolean(),
  groupId: z.string().nullish(),
});
/** A plugin's MCP connection as shown to administrators (never the key). */
export const pluginMcpSchema = z.object({
  url: z.string(),
  groups: z.array(z.string()),
  allowedTools: z.array(z.string()),
  hasKey: z.boolean(),
});
/** A plugin: built in (Slack, GitHub, ...) or added by an administrator, with the connection in use. */
export const pluginProfileSchema = z.object({
  key: z.string().min(1).max(60),
  custom: z.boolean(),
  name: z.string().min(1),
  homepage: z.string().nullish(),
  description: z.string().nullish(),
  icon: z.string().max(70_000).nullish(),
  enabled: z.boolean(),
  active: z.enum(['api', 'mcp']),
  api: pluginApiSchema.nullish(),
  mcp: pluginMcpSchema.nullish(),
  /** The viewer's own account on a plugin that runs through MCP: linked, can be linked, or none (null). */
  account: z.enum(['linked', 'available']).nullish(),
});
export type PluginProfile = z.infer<typeof pluginProfileSchema>;
/** A plugin waiting in Trash (switched off and hidden): its key, whether an admin added it, its name and when it was moved. */
export const trashedPluginSchema = z.object({
  key: z.string(),
  custom: z.boolean(),
  name: z.string(),
  trashedAt: z.string(),
});
export type TrashedPlugin = z.infer<typeof trashedPluginSchema>;

/** The API connection as sent; key undefined keeps the stored one, "" removes it. A blank list URL removes the connection. */
export interface PluginApiInput {
  listUrl: string;
  itemsPointer: string;
  idField: string;
  titleField: string;
  textField: string;
  versionField: string;
  nextPointer: string;
  authHeader: string;
  key?: string;
  groupId?: string | null;
}
/** The MCP connection as sent; key as for {@link PluginApiInput}. A blank server URL removes the connection. */
export interface PluginMcpInput {
  url: string;
  groups: string[];
  allowedTools: string[];
  key?: string;
}
/** A whole plugin as sent by the add or configure form. */
export interface PluginInput {
  name: string;
  homepage: string;
  description: string;
  api?: PluginApiInput;
  mcp?: PluginMcpInput;
  active: 'api' | 'mcp';
}

/** Raw calls; the service validates every answer. */
export interface PluginTransport {
  custom(signal?: AbortSignal): Promise<unknown>;
  get(key: string, signal?: AbortSignal): Promise<unknown>;
  create(input: PluginInput): Promise<unknown>;
  update(key: string, input: Partial<PluginInput>): Promise<unknown>;
  setEnabled(key: string, enabled: boolean): Promise<unknown>;
  setActive(key: string, active: 'api' | 'mcp'): Promise<unknown>;
  remove(key: string): Promise<void>;
  setLook(key: string, look: { name: string; icon: string }): Promise<unknown>;
  trash(key: string): Promise<void>;
  restore(key: string): Promise<unknown>;
  trashed(signal?: AbortSignal): Promise<unknown>;
  removed(signal?: AbortSignal): Promise<unknown>;
  addBack(key: string): Promise<unknown>;
  linkAccount(key: string, token: string): Promise<unknown>;
  unlinkAccount(key: string): Promise<void>;
}

/** Plugins with an API and an MCP connection (exactly one active). Errors come back as ServiceError. */
export interface PluginService {
  custom(signal?: AbortSignal): Promise<PluginProfile[]>;
  get(key: string, signal?: AbortSignal): Promise<PluginProfile>;
  create(input: PluginInput): Promise<PluginProfile>;
  update(key: string, input: Partial<PluginInput>): Promise<PluginProfile>;
  setEnabled(key: string, enabled: boolean): Promise<PluginProfile>;
  setActive(key: string, active: 'api' | 'mcp'): Promise<PluginProfile>;
  remove(key: string): Promise<void>;
  /** Renames a plugin and sets its icon; blank values go back to the defaults. */
  setLook(key: string, look: { name: string; icon: string }): Promise<void>;
  /** Moves any plugin, built in or added, to Trash: switched off and hidden until restored. */
  trash(key: string): Promise<void>;
  /** Brings a plugin back from Trash, still switched off. */
  restore(key: string): Promise<PluginProfile>;
  /** Plugins in Trash, newest first. */
  trashed(signal?: AbortSignal): Promise<TrashedPlugin[]>;
  /** Built-in plugins deleted for good, which can be added back. */
  removed(signal?: AbortSignal): Promise<string[]>;
  /** Adds a removed built-in plugin back, unconfigured. */
  addBack(key: string): Promise<PluginProfile>;
  /** Links the signed-in person's own account (a token the plugin's MCP server accepts); the server tries it first. */
  linkAccount(key: string, token: string): Promise<PluginProfile>;
  /** Removes the signed-in person's own account from a plugin. */
  unlinkAccount(key: string): Promise<void>;
}

async function boundary<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw normalizeServiceError(error);
  }
}

/** Wraps a transport with response validation and error normalization. */
export function createPluginService(transport: PluginTransport): PluginService {
  const one = async (call: Promise<unknown>) => parseResponse(pluginProfileSchema, await call);
  return {
    custom: (signal) =>
      boundary(async () =>
        parseResponse(z.array(pluginProfileSchema).max(500), await transport.custom(signal)),
      ),
    get: (key, signal) => boundary(() => one(transport.get(key, signal))),
    create: (input) => boundary(() => one(transport.create(input))),
    update: (key, input) => boundary(() => one(transport.update(key, input))),
    setEnabled: (key, enabled) => boundary(() => one(transport.setEnabled(key, enabled))),
    setActive: (key, active) => boundary(() => one(transport.setActive(key, active))),
    remove: (key) => boundary(() => transport.remove(key)),
    setLook: (key, look) =>
      boundary(async () => {
        await transport.setLook(key, look);
      }),
    trash: (key) => boundary(() => transport.trash(key)),
    restore: (key) => boundary(() => one(transport.restore(key))),
    trashed: (signal) =>
      boundary(async () =>
        parseResponse(z.array(trashedPluginSchema).max(500), await transport.trashed(signal)),
      ),
    removed: (signal) =>
      boundary(async () =>
        parseResponse(z.array(z.string()).max(50), await transport.removed(signal)),
      ),
    addBack: (key) => boundary(() => one(transport.addBack(key))),
    linkAccount: (key, token) => boundary(() => one(transport.linkAccount(key, token))),
    unlinkAccount: (key) => boundary(() => transport.unlinkAccount(key)),
  };
}
