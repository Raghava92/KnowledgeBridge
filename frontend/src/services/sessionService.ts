import { z } from 'zod';
import { devicesSchema, stepUpStateSchema } from '../domain/devices';
import type { Device, StepUpState } from '../domain/devices';
import { loginInputSchema, sessionUserSchema } from '../domain/session';
import type { LoginInput, SessionUser } from '../domain/session';
import { normalizeServiceError, ServiceError } from './errors';
import { parseResponse } from './httpClient';

export interface SessionService {
  getSession(signal?: AbortSignal): Promise<SessionUser | null>;
  signIn(input: LoginInput): Promise<SessionUser>;
  signOut(): Promise<void>;
  // Present only when the backend supports changing the signed-in user's own password.
  changePassword?(current: string, next: string): Promise<void>;
  // Present only when the backend keeps a list of signed-in devices.
  devices?(signal?: AbortSignal): Promise<Device[]>;
  revokeDevice?(id: string): Promise<void>;
  /** Ends every session except this one; resolves with how many were ended. */
  revokeOtherDevices?(): Promise<number>;
  /** Re-checks the password and opens the short window in which sensitive admin actions run. */
  stepUp?(password: string): Promise<StepUpState>;
  /** Whether the window is open and which proof this person gives (typed check or a fresh sign-in). */
  stepUpStatus?(): Promise<StepUpState>;
}

export interface SessionTransport {
  getSession(signal?: AbortSignal): Promise<unknown>;
  // Credentials and identity only: local light/dark continuity is owned by the UI, not auth DTOs.
  signIn(input: LoginInput): Promise<unknown>;
  // Resolve only after server session revocation; reject failures so the UI retains its session.
  signOut(): Promise<void>;
  changePassword?(current: string, next: string): Promise<void>;
  devices?(signal?: AbortSignal): Promise<unknown>;
  revokeDevice?(id: string): Promise<void>;
  revokeOtherDevices?(): Promise<unknown>;
  stepUp?(password: string): Promise<unknown>;
  stepUpStatus?(): Promise<unknown>;
}

export function createSessionService(transport: SessionTransport): SessionService {
  return {
    ...(transport.devices
      ? {
          async devices(signal?: AbortSignal) {
            try {
              return parseResponse(devicesSchema, await transport.devices!(signal));
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    ...(transport.revokeDevice
      ? {
          async revokeDevice(id: string) {
            const input = z.string().min(1).max(64).safeParse(id);
            if (!input.success) throw new ServiceError('validation');
            try {
              await transport.revokeDevice!(input.data);
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    ...(transport.revokeOtherDevices
      ? {
          async revokeOtherDevices() {
            try {
              return parseResponse(
                z.object({ ended: z.number().int().min(0) }),
                await transport.revokeOtherDevices!(),
              ).ended;
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    ...(transport.stepUpStatus
      ? {
          async stepUpStatus() {
            try {
              return parseResponse(stepUpStateSchema, await transport.stepUpStatus!());
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    ...(transport.stepUp
      ? {
          async stepUp(password: string) {
            const input = z.string().min(1).max(128).safeParse(password);
            if (!input.success) throw new ServiceError('validation', 'Enter your password.');
            try {
              return parseResponse(stepUpStateSchema, await transport.stepUp!(input.data));
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    ...(transport.changePassword
      ? {
          async changePassword(current: string, next: string) {
            const input = z
              .object({ current: z.string().min(1).max(128), next: z.string().min(12).max(75) })
              .safeParse({ current, next });
            if (!input.success)
              throw new ServiceError('validation', 'Use 12 to 75 characters for the new password.');
            try {
              await transport.changePassword!(input.data.current, input.data.next);
            } catch (error) {
              throw normalizeServiceError(error);
            }
          },
        }
      : {}),
    async getSession(signal) {
      try {
        return parseResponse(sessionUserSchema.nullable(), await transport.getSession(signal));
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    async signIn(input) {
      const validated = loginInputSchema.safeParse(input);
      if (!validated.success) throw new ServiceError('validation');
      try {
        return parseResponse(sessionUserSchema, await transport.signIn(validated.data));
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
    async signOut() {
      try {
        await transport.signOut();
      } catch (error) {
        throw normalizeServiceError(error);
      }
    },
  };
}
