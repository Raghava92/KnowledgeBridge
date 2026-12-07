import { z } from 'zod';
import {
  apiTokenSchema,
  bridgeSchema,
  connectorSchema,
  retrievalSettingsSchema,
  connectorTestSchema,
  createdTokenSchema,
  mcpApprovalSchema,
  mcpServerSchema,
  mcpToolSchema,
  developerStatusSchema,
  mediaStatusMapSchema,
  mediaStatusSchema,
  restConnectorSchema,
  tokenOwnerSchema,
} from '../domain/media';
import type {
  ApiToken,
  Bridge,
  Connector,
  RetrievalSettings,
  ConnectorTest,
  CreatedToken,
  McpApproval,
  McpServer,
  McpServerInput,
  McpTool,
  MediaStatus,
  RestConnector,
  RestConnectorInput,
  DeveloperStatus,
  TokenOwner,
} from '../domain/media';
import { ServiceError, normalizeServiceError } from './errors';
import { parseResponse } from './httpClient';

/** Raw calls to the backend for recordings, connectors, MCP and personal access tokens. */
export interface ConnectorTransport {
  mediaStatuses(signal?: AbortSignal): Promise<unknown>;
  mediaStatus(id: string, signal?: AbortSignal): Promise<unknown>;
  cancelMedia(id: string): Promise<unknown>;
  retryMedia(id: string): Promise<unknown>;
  catalog(signal?: AbortSignal): Promise<unknown>;
  test(provider: string): Promise<unknown>;
  restList(signal?: AbortSignal): Promise<unknown>;
  restSave(input: RestConnectorInput): Promise<unknown>;
  restRemove(name: string): Promise<void>;
  mcpServers(signal?: AbortSignal): Promise<unknown>;
  mcpSave(input: McpServerInput): Promise<unknown>;
  mcpRemove(name: string): Promise<void>;
  mcpTest(name: string): Promise<unknown>;
  mcpApprovals(signal?: AbortSignal): Promise<unknown>;
  mcpDecide(id: string, approve: boolean): Promise<unknown>;
  mcpTools(signal?: AbortSignal): Promise<unknown>;
  mcpCall(server: string, tool: string, args: Record<string, unknown>): Promise<unknown>;
  tokens(signal?: AbortSignal): Promise<unknown>;
  createToken(name: string, days: number): Promise<unknown>;
  revokeToken(id: number): Promise<void>;
  developer(signal?: AbortSignal): Promise<unknown>;
  /** Calls GET /api/v1/me with the token, as an outside app would. */
  checkToken(secret: string): Promise<unknown>;
  bridge(signal?: AbortSignal): Promise<unknown>;
  bridgeLink(code: string): Promise<unknown>;
  bridgeUnlink(provider: 'slack' | 'teams'): Promise<unknown>;
  bridgeSettings(mirrorSlack: boolean, teamsWorkflowUrl: string | null): Promise<unknown>;
  retrieval(signal?: AbortSignal): Promise<unknown>;
  saveRetrieval(settings: RetrievalSettings): Promise<unknown>;
}

/** Validated access to recordings, connectors, MCP servers and access tokens; every response is checked by a schema. */
export interface ConnectorService {
  mediaStatuses(signal?: AbortSignal): Promise<Record<string, MediaStatus>>;
  mediaStatus(id: string, signal?: AbortSignal): Promise<MediaStatus>;
  cancelMedia(id: string): Promise<MediaStatus>;
  retryMedia(id: string): Promise<MediaStatus>;
  /** The playable URL of a recording (same origin, the session cookie authorizes it). */
  mediaUrl(id: string): string;
  catalog(signal?: AbortSignal): Promise<Connector[]>;
  test(provider: string): Promise<ConnectorTest>;
  restList(signal?: AbortSignal): Promise<RestConnector[]>;
  restSave(input: RestConnectorInput): Promise<RestConnector>;
  restRemove(name: string): Promise<void>;
  mcpServers(signal?: AbortSignal): Promise<McpServer[]>;
  mcpSave(input: McpServerInput): Promise<McpServer>;
  mcpRemove(name: string): Promise<void>;
  mcpTest(name: string): Promise<McpTool[]>;
  mcpApprovals(signal?: AbortSignal): Promise<McpApproval[]>;
  mcpDecide(id: string, approve: boolean): Promise<McpApproval>;
  mcpTools(signal?: AbortSignal): Promise<McpTool[]>;
  mcpCall(server: string, tool: string, args: Record<string, unknown>): Promise<McpApproval>;
  tokens(signal?: AbortSignal): Promise<ApiToken[]>;
  createToken(name: string, days: number): Promise<CreatedToken>;
  revokeToken(id: number): Promise<void>;
  developer(signal?: AbortSignal): Promise<DeveloperStatus>;
  /** Whose token this is, asked the way an outside app asks; fails when the API is off or the token is invalid. */
  checkToken(secret: string): Promise<TokenOwner>;
  bridge(signal?: AbortSignal): Promise<Bridge>;
  /** Links the chat account that showed this one-time code to the signed-in person. */
  bridgeLink(code: string): Promise<Bridge>;
  bridgeUnlink(provider: 'slack' | 'teams'): Promise<Bridge>;
  /** teamsWorkflowUrl null keeps the stored URL, an empty string removes it. */
  bridgeSettings(mirrorSlack: boolean, teamsWorkflowUrl: string | null): Promise<Bridge>;
  retrieval(signal?: AbortSignal): Promise<RetrievalSettings>;
  /** Saves the search-quality switches; a sections change applies to items as they are re-indexed. */
  saveRetrieval(settings: RetrievalSettings): Promise<RetrievalSettings>;
}

const name = z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/);

export function createConnectorService(
  transport: ConnectorTransport,
  mediaBase = '',
): ConnectorService {
  async function boundary<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw error instanceof z.ZodError
        ? new ServiceError('validation')
        : normalizeServiceError(error);
    }
  }
  const id = (value: string) => z.string().uuid().parse(value);
  return {
    mediaStatuses: (signal) =>
      boundary(async () =>
        parseResponse(mediaStatusMapSchema, await transport.mediaStatuses(signal)),
      ),
    mediaStatus: (value, signal) =>
      boundary(async () =>
        parseResponse(mediaStatusSchema, await transport.mediaStatus(id(value), signal)),
      ),
    cancelMedia: (value) =>
      boundary(async () =>
        parseResponse(mediaStatusSchema, await transport.cancelMedia(id(value))),
      ),
    retryMedia: (value) =>
      boundary(async () => parseResponse(mediaStatusSchema, await transport.retryMedia(id(value)))),
    mediaUrl: (value) => mediaBase + '/api/knowledge/' + encodeURIComponent(id(value)) + '/media',
    catalog: (signal) =>
      boundary(async () =>
        parseResponse(z.array(connectorSchema), await transport.catalog(signal)),
      ),
    test: (provider) =>
      boundary(async () =>
        parseResponse(
          connectorTestSchema,
          await transport.test(
            z
              .string()
              .regex(/^[a-z]{2,20}$/)
              .parse(provider),
          ),
        ),
      ),
    restList: (signal) =>
      boundary(async () =>
        parseResponse(z.array(restConnectorSchema), await transport.restList(signal)),
      ),
    restSave: (input) =>
      boundary(async () => {
        name.parse(input.name);
        return parseResponse(restConnectorSchema, await transport.restSave(input));
      }),
    restRemove: (value) => boundary(() => transport.restRemove(name.parse(value))),
    mcpServers: (signal) =>
      boundary(async () =>
        parseResponse(z.array(mcpServerSchema), await transport.mcpServers(signal)),
      ),
    mcpSave: (input) =>
      boundary(async () => {
        name.parse(input.name);
        return parseResponse(mcpServerSchema, await transport.mcpSave(input));
      }),
    mcpRemove: (value) => boundary(() => transport.mcpRemove(name.parse(value))),
    mcpTest: (value) =>
      boundary(async () =>
        parseResponse(z.array(mcpToolSchema), await transport.mcpTest(name.parse(value))),
      ),
    mcpApprovals: (signal) =>
      boundary(async () =>
        parseResponse(z.array(mcpApprovalSchema), await transport.mcpApprovals(signal)),
      ),
    mcpDecide: (value, approve) =>
      boundary(async () =>
        parseResponse(mcpApprovalSchema, await transport.mcpDecide(id(value), approve)),
      ),
    mcpTools: (signal) =>
      boundary(async () => parseResponse(z.array(mcpToolSchema), await transport.mcpTools(signal))),
    mcpCall: (server, tool, args) =>
      boundary(async () =>
        parseResponse(mcpApprovalSchema, await transport.mcpCall(name.parse(server), tool, args)),
      ),
    tokens: (signal) =>
      boundary(async () => parseResponse(z.array(apiTokenSchema), await transport.tokens(signal))),
    createToken: (label, days) =>
      boundary(async () =>
        parseResponse(
          createdTokenSchema,
          await transport.createToken(
            z.string().trim().min(1).max(80).parse(label),
            z.number().int().min(1).max(365).parse(days),
          ),
        ),
      ),
    revokeToken: (value) => boundary(() => transport.revokeToken(value)),
    developer: (signal) =>
      boundary(async () => parseResponse(developerStatusSchema, await transport.developer(signal))),
    checkToken: (secret) =>
      boundary(async () =>
        parseResponse(
          tokenOwnerSchema,
          await transport.checkToken(z.string().startsWith('kbp_').parse(secret)),
        ),
      ),
    bridge: (signal) =>
      boundary(async () => parseResponse(bridgeSchema, await transport.bridge(signal))),
    bridgeLink: (code) =>
      boundary(async () =>
        parseResponse(
          bridgeSchema,
          await transport.bridgeLink(
            z
              .string()
              .trim()
              .regex(/^[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}$/)
              .parse(code),
          ),
        ),
      ),
    bridgeUnlink: (provider) =>
      boundary(async () => parseResponse(bridgeSchema, await transport.bridgeUnlink(provider))),
    retrieval: (signal) =>
      boundary(async () =>
        parseResponse(retrievalSettingsSchema, await transport.retrieval(signal)),
      ),
    saveRetrieval: (settings) =>
      boundary(async () =>
        parseResponse(
          retrievalSettingsSchema,
          await transport.saveRetrieval(retrievalSettingsSchema.parse(settings)),
        ),
      ),
    bridgeSettings: (mirrorSlack, url) =>
      boundary(async () =>
        parseResponse(bridgeSchema, await transport.bridgeSettings(mirrorSlack, url)),
      ),
  };
}
