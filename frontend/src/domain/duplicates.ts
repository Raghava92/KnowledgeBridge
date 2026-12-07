import { z } from 'zod';

export const duplicateItemSchema = z.object({
  id: z.string().min(1),
  groupId: z.string(),
  title: z.string(),
  type: z.string(),
  owner: z.string(),
  createdAt: z.string(),
});
export const duplicateClusterSchema = z.object({
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  items: z.array(duplicateItemSchema).min(2),
});
/** Two documents that are almost the same; similarity runs from 0 to 1. */
export const duplicatePairSchema = z.object({
  first: duplicateItemSchema,
  second: duplicateItemSchema,
  similarity: z.number().min(0).max(1),
});
export const duplicatesSchema = z.object({
  count: z.number().int().min(0),
  clusters: z.array(duplicateClusterSchema),
  similar: z.array(duplicatePairSchema).default([]),
});
/** A stored document that matches text about to be added; similarity 1 means the same text. */
export const duplicateMatchSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  groupId: z.string(),
  similarity: z.number().min(0).max(1),
});
export const duplicateCheckSchema = z.object({
  matches: z.array(duplicateMatchSchema),
  unreadable: z.string().optional(),
});
const comparedSchema = z.object({ id: z.string(), title: z.string(), text: z.string() });
export const duplicateCompareSchema = z.object({ first: comparedSchema, second: comparedSchema });
export const keptSchema = z.object({ trashed: z.number().int().min(0) });

export type DuplicateItem = z.infer<typeof duplicateItemSchema>;
export type DuplicateCluster = z.infer<typeof duplicateClusterSchema>;
export type Duplicates = z.infer<typeof duplicatesSchema>;
export type DuplicatePair = z.infer<typeof duplicatePairSchema>;
export type DuplicateMatch = z.infer<typeof duplicateMatchSchema>;
export type DuplicateCheck = z.infer<typeof duplicateCheckSchema>;
export type DuplicateCompare = z.infer<typeof duplicateCompareSchema>;

/** "96% alike": the share of the fingerprint two texts have in common, rounded down so 99.9% never reads as 100%. */
export function alikeLabel(similarity: number): string {
  return Math.floor(similarity * 100) + '% alike';
}
