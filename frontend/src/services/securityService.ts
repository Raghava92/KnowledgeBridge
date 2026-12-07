import {
  publicAuthSchema,
  startOptionsSchema,
  securityCommandSchema,
  securityFlowSchema,
  securityProfileSchema,
  securityProofSchema,
} from '../domain/security';
import type { SecurityCommand, SecurityProof } from '../domain/security';
import { parseResponse } from './httpClient';
import { normalizeServiceError, ServiceError } from './errors';

// Server flows bind account, action, revision and recent authentication. No endpoint paths are assumed.
export interface SecurityTransport {
  publicConfiguration(signal?: AbortSignal): Promise<unknown>;
  profile(signal?: AbortSignal): Promise<unknown>;
  begin(command: SecurityCommand, signal?: AbortSignal): Promise<unknown>;
  advance(flowId: string, proof: SecurityProof, signal?: AbortSignal): Promise<unknown>;
  cancel(flowId: string): Promise<void>;
  ssoResult?(signal?: AbortSignal): Promise<unknown>;
  start?(signal?: AbortSignal): Promise<unknown>;
  firstAdmin?(input: FirstAdminInput): Promise<unknown>;
  replaceAdmin?(input: ReplaceAdminInput): Promise<unknown>;
  demoSignIn?(role: 'ADMIN' | 'USER'): Promise<unknown>;
}
/** The first administrator of a fresh workspace, with the setup token only when the server asks for one. */
export type FirstAdminInput = {
  email: string;
  name: string;
  password: string;
  setupToken?: string;
};
/** A new administrator from the sign-in page (demo installations); the old administrators go to Trash unless kept. */
export type ReplaceAdminInput = FirstAdminInput & { setupToken: string; removeOthers: boolean };
export function createSecurityService(transport: SecurityTransport) {
  return {
    async publicConfiguration(signal?: AbortSignal) {
      try {
        return parseResponse(publicAuthSchema, await transport.publicConfiguration(signal));
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    async profile(signal?: AbortSignal) {
      try {
        return parseResponse(securityProfileSchema, await transport.profile(signal));
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    async begin(command: SecurityCommand, signal?: AbortSignal) {
      const input = securityCommandSchema.safeParse(command);
      if (
        !input.success ||
        (input.data.action === 'login' && input.data.method === 'password' && !input.data.password)
      )
        throw new ServiceError('validation');
      if (
        input.data.action === 'remove-method' &&
        input.data.method === 'passkey' &&
        !input.data.credentialId
      )
        throw new ServiceError('validation');
      try {
        return parseResponse(securityFlowSchema, await transport.begin(input.data, signal));
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    async advance(flowId: string, proof: SecurityProof, signal?: AbortSignal) {
      if (!flowId || flowId.length > 512) throw new ServiceError('validation');
      const input = securityProofSchema.safeParse(proof);
      if (!input.success) throw new ServiceError('validation');
      try {
        return parseResponse(
          securityFlowSchema,
          await transport.advance(flowId, input.data, signal),
        );
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    /** The step left by a single sign-on callback (usually the second factor); it can be read once. */
    async ssoResult(signal?: AbortSignal) {
      if (!transport.ssoResult) throw new ServiceError('unavailable');
      try {
        return parseResponse(securityFlowSchema, await transport.ssoResult(signal));
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    /** The ways into this workspace before sign-in; none when the server does not offer them. */
    async start(signal?: AbortSignal) {
      if (!transport.start) return startOptionsSchema.parse({});
      try {
        return parseResponse(startOptionsSchema, await transport.start(signal));
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    async firstAdmin(input: FirstAdminInput) {
      if (!transport.firstAdmin) throw new ServiceError('unavailable');
      try {
        await transport.firstAdmin(input);
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    async replaceAdmin(input: ReplaceAdminInput) {
      if (!transport.replaceAdmin) throw new ServiceError('unavailable');
      try {
        await transport.replaceAdmin(input);
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    async demoSignIn(role: 'ADMIN' | 'USER') {
      if (!transport.demoSignIn) throw new ServiceError('unavailable');
      try {
        await transport.demoSignIn(role);
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    async cancel(flowId: string) {
      try {
        await transport.cancel(flowId);
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
  };
}
export type SecurityService = ReturnType<typeof createSecurityService>;
