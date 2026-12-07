import type { UsageReport, UsageRequest } from '../../domain/usage';
import { median, requestTokens } from '../../domain/usageAnalytics';

export type Range = '1' | '7' | '30' | '60' | '90' | 'all';
export const rangeOptions: Array<{ id: Range; label: string }> = [
  { id: '1', label: '24h' },
  { id: '7', label: '7d' },
  { id: '30', label: '30d' },
  { id: '60', label: '60d' },
  { id: '90', label: '90d' },
  { id: 'all', label: 'All' },
];

export const isSearch = (row: UsageRequest) => /^search$/i.test(row.operation);
export const isAI = (row: UsageRequest) =>
  !isSearch(row) &&
  Boolean(
    row.modelId || /^(ai requests?|answer|summary|synthesis|chat|generation)$/i.test(row.operation),
  );

export function filterRecords(report: UsageReport, range: Range, modelId: string): UsageRequest[] {
  const anchor = report.generatedAt ? Date.parse(report.generatedAt) : Date.now();
  const cutoff = range === 'all' ? -Infinity : anchor - Number(range) * 86_400_000;
  return (report.requests ?? []).filter(
    (row) => Date.parse(row.occurredAt) >= cutoff && (!modelId || row.modelId === modelId),
  );
}

export const percentile = (values: number[], p: number): number | null => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]!;
};

export type Bucket = {
  label: string;
  start: number;
  requests: number;
  ai: number;
  search: number;
  tokens: number;
  cost: number;
};
/** Requests per time slot between the first and last record (or the chosen range), oldest first. */
export function series(
  rows: UsageRequest[],
  grain: 'hour' | 'day' | 'week' | 'month',
  anchor: number,
  span: number,
): Bucket[] {
  const size =
    grain === 'hour'
      ? 3_600_000
      : grain === 'day'
        ? 86_400_000
        : grain === 'week'
          ? 7 * 86_400_000
          : 30 * 86_400_000;
  const end = Math.ceil(anchor / size) * size;
  const count = Math.max(2, Math.min(91, Math.ceil(span / size) + 1));
  const buckets: Bucket[] = Array.from({ length: count }, (_, index) => {
    const start = end - (count - index) * size;
    const date = new Date(start);
    return {
      label:
        grain === 'hour'
          ? date.toLocaleTimeString([], { hour: 'numeric' })
          : date.toLocaleDateString([], { month: 'short', day: 'numeric' }),
      start,
      requests: 0,
      ai: 0,
      search: 0,
      tokens: 0,
      cost: 0,
    };
  });
  for (const row of rows) {
    const at = Date.parse(row.occurredAt);
    const bucket = buckets[Math.floor((at - (end - count * size)) / size)];
    if (!bucket) continue;
    bucket.requests++;
    if (isSearch(row)) bucket.search++;
    else if (isAI(row)) bucket.ai++;
    bucket.tokens += requestTokens(row) ?? 0;
    bucket.cost += row.cost?.amount ?? 0;
  }
  return buckets;
}

export type ModelStat = {
  id: string;
  name: string;
  requests: number;
  tokens: number;
  input: number;
  output: number;
  cost: number;
  currency: string | null;
  avg: number | null;
  priced: number;
  p50: number | null;
  p95: number | null;
  first: number | null;
  speed: number | null;
  failed: number;
};
export function byModel(rows: UsageRequest[]): ModelStat[] {
  const groups = new Map<string, UsageRequest[]>();
  for (const row of rows) {
    if (isSearch(row) && !row.modelId) continue;
    const key = row.modelId ?? 'none';
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups]
    .map(([id, entries]) => {
      const done = entries.filter((row) => row.status === 'completed');
      const latency = done.flatMap((row) => (row.latencyMs !== null ? [row.latencyMs] : []));
      const first = done.flatMap((row) =>
        row.timeToFirstTokenMs !== null ? [row.timeToFirstTokenMs] : [],
      );
      const speeds = done.flatMap((row) =>
        row.outputTokens !== null && row.inferenceMs
          ? [row.outputTokens / (row.inferenceMs / 1000)]
          : [],
      );
      const priced = entries.filter((row) => row.cost);
      return {
        id,
        name:
          id === 'none'
            ? 'No model (stopped before a model ran)'
            : (entries[0]!.modelName ?? id).replace(/^[^:]+:\s*/, ''),
        requests: entries.length,
        tokens: entries.reduce((sum, row) => sum + (requestTokens(row) ?? 0), 0),
        input: entries.reduce((sum, row) => sum + (row.inputTokens ?? 0), 0),
        output: entries.reduce((sum, row) => sum + (row.outputTokens ?? 0), 0),
        cost: priced.reduce((sum, row) => sum + row.cost!.amount, 0),
        currency: priced[0]?.cost?.currency ?? null,
        avg: latency.length
          ? latency.reduce((sum, value) => sum + value, 0) / latency.length
          : null,
        priced: priced.length,
        p50: median(latency),
        p95: percentile(latency, 0.95),
        first: median(first),
        speed: median(speeds),
        failed: entries.filter((row) => row.status === 'failed').length,
      };
    })
    .sort((a, b) => b.requests - a.requests);
}

export function byHour(rows: UsageRequest[]): number[] {
  const hours = Array.from({ length: 24 }, () => 0);
  for (const row of rows) hours[new Date(row.occurredAt).getHours()]!++;
  return hours;
}
export const latencyBuckets = (rows: UsageRequest[]) => {
  const edges = [
    { label: '<1s', max: 1000 },
    { label: '1–2s', max: 2000 },
    { label: '2–4s', max: 4000 },
    { label: '4–8s', max: 8000 },
    { label: '8s+', max: Infinity },
  ];
  const counts = edges.map(() => 0);
  for (const row of rows)
    if (row.status === 'completed' && row.latencyMs !== null)
      counts[edges.findIndex((edge) => row.latencyMs! < edge.max)]!++;
  return edges.map((edge, index) => ({ label: edge.label, value: counts[index]! }));
};

export const compact = (value: number) =>
  value >= 1e9
    ? (value / 1e9).toFixed(1) + 'B'
    : value >= 1e6
      ? (value / 1e6).toFixed(1) + 'M'
      : value >= 1e4
        ? (value / 1e3).toFixed(1) + 'K'
        : value.toLocaleString();
export const ms = (value: number | null) =>
  value === null
    ? '—'
    : value >= 1000
      ? (value / 1000).toFixed(1) + ' s'
      : Math.round(value) + ' ms';
export const money = (amount: number, currency: string | null) => {
  if (!currency) return '—';
  const digits = amount === 0 ? 2 : amount < 0.01 ? 4 : 2;
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: Math.max(digits, 4),
  }).format(amount);
};
