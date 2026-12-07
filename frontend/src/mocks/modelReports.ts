import { createModelReportService } from '../services/modelReportService';
import type { ModelReport } from '../services/modelReportService';
import type { SessionUser } from '../domain/session';
import { ServiceError } from '../services/errors';
export function createDemoModelReports(readUser: () => SessionUser | null) {
  const rows: ModelReport[] = [];
  const user = () => {
    const current = readUser();
    if (!current) throw new ServiceError('unauthenticated');
    return current;
  };
  return createModelReportService({
    list: async (signal) => {
      if (signal?.aborted) throw new ServiceError('cancelled');
      const current = user();
      return rows
        .filter((row) => current.role === 'ADMIN' || row.submittedBy === current.id)
        .map((row) => ({ ...row }));
    },
    submit: async (input) => {
      const current = user();
      if (rows.length >= 5000) throw new ServiceError('validation', 'Report capacity reached.');
      const prior = rows.find(
        (row) =>
          row.turnId === input.turnId && row.submittedBy === current.id && row.status === 'open',
      );
      if (prior) return { ...prior };
      const row: ModelReport = {
        ...input,
        id: crypto.randomUUID(),
        submittedAt: new Date().toISOString(),
        submittedBy: current.id,
        submittedByName: current.name,
        status: 'open',
        resolution: null,
      };
      rows.push(row);
      return { ...row };
    },
    review: async (id, status, resolution) => {
      if (user().role !== 'ADMIN') throw new ServiceError('forbidden');
      const row = rows.find((value) => value.id === id);
      if (!row) throw new ServiceError('not-found');
      row.status = status;
      row.resolution = resolution;
      row.reviewedAt = new Date().toISOString();
      row.reviewedBy = user().id;
      return { ...row };
    },
  });
}
