import type { UsageReport } from '../../domain/usage';
import type { ManagedModel } from '../../services/modelAdminService';
import { median } from '../../domain/usageAnalytics';
export function observedCandidates(
  report: UsageReport | undefined,
  models: ManagedModel[],
  kind: 'fastest' | 'cheapest',
  days: number,
) {
  const cutoff =
    (report?.generatedAt ? Date.parse(report.generatedAt) : Date.now()) - days * 86400000;
  const allowed = new Set(models.map((model) => model.id));
  const rows = (report?.requests ?? []).filter(
    (row) =>
      row.modelId &&
      allowed.has(row.modelId) &&
      row.execution === 'provider' &&
      row.status === 'completed' &&
      Date.parse(row.occurredAt) >= cutoff &&
      row.cost?.provenance !== 'illustrative',
  );
  const currencies = [...new Set(rows.flatMap((row) => (row.cost ? [row.cost.currency] : [])))];
  const buckets = new Map<string, typeof rows>();
  for (const row of rows) {
    const id = row.modelId!;
    const bucket = buckets.get(id);
    if (bucket) bucket.push(row);
    else buckets.set(id, [row]);
  }
  const candidates = [...buckets]
    .flatMap(([id, records]) => {
      const samples =
        kind === 'fastest'
          ? records.flatMap((row) => (row.latencyMs === null ? [] : [row.latencyMs]))
          : currencies.length === 1
            ? records.flatMap((row) =>
                row.cost && row.cost.currency === currencies[0] ? [row.cost.amount] : [],
              )
            : [];
      if (samples.length < 5) return [];
      const score =
        kind === 'fastest'
          ? median(samples)
          : samples.reduce((sum, value) => sum + value, 0) / samples.length;
      return score === null
        ? []
        : [
            {
              id,
              name: models.find((model) => model.id === id)!.name,
              score,
              samples: samples.length,
            },
          ];
    })
    .sort((a, b) => a.score - b.score || a.id.localeCompare(b.id))
    .slice(0, 3);
  return {
    candidates,
    currency: currencies.length === 1 ? currencies[0] : null,
    mixedCurrencies: kind === 'cheapest' && currencies.length > 1,
  };
}
