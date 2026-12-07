import type { UsageRequest } from './usage';

/** Tokens of one request: the provider's total, else input plus output; null when the provider reported neither. */
export function requestTokens(row: UsageRequest): number | null {
  return (
    row.totalTokens ??
    (row.inputTokens !== null && row.outputTokens !== null
      ? row.inputTokens + row.outputTokens
      : null)
  );
}

/** The middle value (the mean of the two middle values for an even count); null for no values. */
export function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return !sorted.length
    ? null
    : sorted.length % 2
      ? sorted[middle]!
      : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
