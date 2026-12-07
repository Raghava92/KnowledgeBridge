import { z } from 'zod';
import { ServiceError, normalizeServiceError } from './errors';
import { parseResponse } from './httpClient';

/** A group's monthly AI spending limit and what its members have spent this UTC month, in the limit's currency. */
export const groupBudgetSchema = z.object({
  groupId: z.string().min(1).max(64),
  groupName: z.string().min(1).max(200),
  monthlyLimit: z.number().min(0),
  currency: z.string().regex(/^[A-Z]{3}$/),
  spentThisMonth: z.number().min(0),
});
export type GroupBudget = z.infer<typeof groupBudgetSchema>;

export interface BudgetTransport {
  list(signal?: AbortSignal): Promise<unknown>;
  set(groupId: string, monthlyLimit: number, currency: string): Promise<unknown>;
  remove(groupId: string): Promise<void>;
}

/** Monthly AI spending limits per group (administrators only). */
export interface BudgetService {
  list(signal?: AbortSignal): Promise<GroupBudget[]>;
  /** Sets or replaces a group's limit; questions from its members are refused once it is reached. */
  set(groupId: string, monthlyLimit: number, currency: string): Promise<GroupBudget>;
  /** Removes a group's limit. */
  remove(groupId: string): Promise<void>;
}

const groupId = z.string().min(1).max(64);
const amount = z.number().finite().min(0).lt(10_000_000_000);
const currencyCode = z.string().regex(/^[A-Z]{3}$/);

export function createBudgetService(transport: BudgetTransport): BudgetService {
  async function boundary<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw error instanceof z.ZodError
        ? new ServiceError('validation')
        : normalizeServiceError(error);
    }
  }
  return {
    list: (signal) =>
      boundary(async () =>
        parseResponse(z.array(groupBudgetSchema).max(1000), await transport.list(signal)),
      ),
    set: (id, monthlyLimit, currency) =>
      boundary(async () =>
        parseResponse(
          groupBudgetSchema,
          await transport.set(
            groupId.parse(id),
            amount.parse(monthlyLimit),
            currencyCode.parse(currency),
          ),
        ),
      ),
    remove: (id) => boundary(() => transport.remove(groupId.parse(id))),
  };
}
