import { z } from 'zod';
import { usageReportSchema } from '../domain/usage';
import type { UsageReport } from '../domain/usage';
import { parseResponse } from './httpClient';
import { normalizeServiceError, ServiceError } from './errors';
const identity = z.string().min(1).max(200);
const token = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable().default(null);
export const personalUsageSchema = z.object({
  ownerId: identity,
  generatedAt: z.string().datetime({ offset: true }).optional(),
  truncated: z.boolean().optional(),
  requests: z
    .array(
      z.object({
        requestId: identity,
        occurredAt: z.string().datetime({ offset: true }),
        operation: z.string().min(1).max(100),
        modelId: identity.nullable().default(null),
        modelName: z.string().min(1).max(200).nullable().default(null),
        inputTokens: token,
        outputTokens: token,
        totalTokens: token,
      }),
    )
    .max(10000)
    .refine(
      (rows) => new Set(rows.map((row) => row.requestId)).size === rows.length,
      'Request identities must be unique.',
    ),
});
export const usageEmployeesSchema = z
  .array(z.object({ id: identity, name: z.string().min(1).max(200) }))
  .max(1000)
  .refine(
    (rows) => new Set(rows.map((row) => row.id)).size === rows.length,
    'Employee identities must be unique.',
  );
export type PersonalUsageReport = z.infer<typeof personalUsageSchema>;
export type UsageEmployee = z.infer<typeof usageEmployeesSchema>[number];
export interface UsageAccessTransport {
  history?(signal?: AbortSignal): Promise<unknown>;
  reset?(): Promise<unknown>;
  undoReset?(): Promise<unknown>;
  searchEmployees?(name: string, signal?: AbortSignal): Promise<unknown>;
  employeeCosts?(id: string, signal?: AbortSignal): Promise<unknown>;
  self(signal?: AbortSignal): Promise<unknown>;
  employees?(signal?: AbortSignal): Promise<unknown>;
  employee?(id: string, signal?: AbortSignal): Promise<unknown>;
}
export interface UsageService {
  /** The whole recorded history, including what came before the last reset. */ getHistory?(
    signal?: AbortSignal,
  ): Promise<UsageReport>;
  /** Starts analytics afresh from now. */ reset?(): Promise<void>;
  /** Counts the whole history again. */ undoReset?(): Promise<void>;
  searchEmployees?(name: string, signal?: AbortSignal): Promise<UsageEmployee[]>;
  getEmployeeCosts?(id: string, signal?: AbortSignal): Promise<UsageReport>;
  get(signal?: AbortSignal): Promise<UsageReport>;
  getSelf?(expectedOwner: string, signal?: AbortSignal): Promise<PersonalUsageReport>;
  employees?(signal?: AbortSignal): Promise<UsageEmployee[]>;
  getEmployee?(id: string, signal?: AbortSignal): Promise<PersonalUsageReport>;
}
function personal(value: unknown, owner: string): PersonalUsageReport {
  const data = parseResponse(personalUsageSchema, value);
  if (
    data.ownerId !== owner ||
    data.requests.some(
      (row) =>
        row.inputTokens !== null &&
        row.outputTokens !== null &&
        row.totalTokens !== null &&
        row.totalTokens !== row.inputTokens + row.outputTokens,
    )
  )
    throw new ServiceError('invalid-response');
  return data;
}
export function createUsageService(
  read: (signal?: AbortSignal) => Promise<unknown>,
  access?: UsageAccessTransport,
): UsageService {
  const boundary = async <T>(operation: () => Promise<T>): Promise<T> => {
    try {
      return await operation();
    } catch (error) {
      throw normalizeServiceError(error);
    }
  };
  return {
    ...(access?.history
      ? {
          getHistory: (signal?: AbortSignal) =>
            boundary(async () => parseResponse(usageReportSchema, await access.history!(signal))),
        }
      : {}),
    ...(access?.reset
      ? {
          reset: () =>
            boundary(async () => {
              await access.reset!();
            }),
        }
      : {}),
    ...(access?.undoReset
      ? {
          undoReset: () =>
            boundary(async () => {
              await access.undoReset!();
            }),
        }
      : {}),
    ...(access?.searchEmployees
      ? {
          searchEmployees: (name: string, signal?: AbortSignal) =>
            boundary(async () =>
              parseResponse(
                usageEmployeesSchema,
                await access.searchEmployees!(
                  z.string().trim().min(1).max(200).parse(name),
                  signal,
                ),
              ),
            ),
        }
      : {}),
    ...(access?.employeeCosts
      ? {
          getEmployeeCosts: (id: string, signal?: AbortSignal) =>
            boundary(async () => {
              const target = identity.parse(id);
              const data = parseResponse(
                usageReportSchema.extend({ ownerId: identity }),
                await access.employeeCosts!(target, signal),
              );
              if (
                data.ownerId !== target ||
                data.requests?.some((row) => row.userId != null && row.userId !== target)
              )
                throw new ServiceError('invalid-response');
              return usageReportSchema.parse(data);
            }),
        }
      : {}),
    get: (signal) => boundary(async () => parseResponse(usageReportSchema, await read(signal))),
    ...(access
      ? {
          getSelf: (expectedOwner: string, signal?: AbortSignal) =>
            boundary(async () =>
              personal(await access.self(signal), identity.parse(expectedOwner)),
            ),
        }
      : {}),
    ...(access?.employees
      ? {
          employees: (signal?: AbortSignal) =>
            boundary(async () =>
              parseResponse(usageEmployeesSchema, await access.employees!(signal)),
            ),
        }
      : {}),
    ...(access?.employee
      ? {
          getEmployee: (id: string, signal?: AbortSignal) =>
            boundary(async () => {
              const target = identity.parse(id);
              return personal(await access.employee!(target, signal), target);
            }),
        }
      : {}),
  };
}
