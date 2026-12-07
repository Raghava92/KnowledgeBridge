import { z } from 'zod';
import { ServiceError, normalizeServiceError } from './errors';
import { parseResponse } from './httpClient';

const runSchema = z.object({
  job: z.string().min(1).max(64),
  startedAt: z.string().datetime({ offset: true }).nullish(),
  finishedAt: z.string().datetime({ offset: true }).nullish(),
  result: z.string().max(300).nullish(),
  running: z.boolean(),
});
/** The scheduled upkeep as the operator configured it ("-" = off) and the last run of each job. */
export const maintenanceStatusSchema = z.object({
  reindexCron: z.string().max(200),
  duplicatesCron: z.string().max(200),
  duplicatesMode: z.enum(['report', 'trash-exact']),
  runs: z.array(runSchema).max(50),
});
export type MaintenanceStatus = z.infer<typeof maintenanceStatusSchema>;
export const sampleOfferSchema = z.object({
  documents: z.number().int().min(0),
  libraryEmpty: z.boolean(),
});
export type SampleOffer = z.infer<typeof sampleOfferSchema>;

export interface MaintenanceTransport {
  status(signal?: AbortSignal): Promise<unknown>;
  run(job: 'reindex' | 'duplicates'): Promise<unknown>;
  sampleOffer(signal?: AbortSignal): Promise<unknown>;
  loadSamples(): Promise<unknown>;
}

/** Scheduled re-indexing and duplicate clean-up, and the starter documents for an empty library (administrators). */
export interface MaintenanceService {
  status(signal?: AbortSignal): Promise<MaintenanceStatus>;
  /** Runs a job now; resolves with its one-line result. */
  run(job: 'reindex' | 'duplicates'): Promise<string>;
  sampleOffer(signal?: AbortSignal): Promise<SampleOffer>;
  /** Uploads the starter documents; resolves with how many were added. */
  loadSamples(): Promise<number>;
}

export function createMaintenanceService(transport: MaintenanceTransport): MaintenanceService {
  async function boundary<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw error instanceof z.ZodError
        ? new ServiceError('invalid-response')
        : normalizeServiceError(error);
    }
  }
  return {
    status: (signal) =>
      boundary(async () => parseResponse(maintenanceStatusSchema, await transport.status(signal))),
    run: (job) =>
      boundary(
        async () =>
          parseResponse(z.object({ result: z.string().max(300) }), await transport.run(job)).result,
      ),
    sampleOffer: (signal) =>
      boundary(async () => parseResponse(sampleOfferSchema, await transport.sampleOffer(signal))),
    loadSamples: () =>
      boundary(
        async () =>
          parseResponse(
            z.object({ loaded: z.number().int().min(0) }),
            await transport.loadSamples(),
          ).loaded,
      ),
  };
}
