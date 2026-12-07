import { z } from 'zod';
import { knowledgeItemSchema } from './knowledge';

const entityKindSchema = z.preprocess(
  (value) => (value === 'person' || value === 'project' || value === 'team' ? value : 'unknown'),
  z.enum(['person', 'project', 'team', 'unknown']),
);
export const entitySchema = z.object({
  id: z.string().min(1),
  name: z.string().nullish(),
  kind: entityKindSchema,
  sourceCount: z.number().int().nonnegative().optional(),
});
export const relatedSourceSchema = knowledgeItemSchema.pick({
  id: true,
  title: true,
  type: true,
  owner: true,
  createdAt: true,
});
export type Entity = z.infer<typeof entitySchema>;
export function entityName(entity: Entity): string {
  return entity.name?.trim() || 'Unnamed entity';
}
export const entityKindLabels: Record<Entity['kind'], string> = {
  person: 'Person',
  project: 'Project',
  team: 'Team',
  unknown: 'Uncategorized',
};

/** One entity the # picker offers: its tag name and kind, and how many readable items and folders carry it. */
export const entityChoiceSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: entityKindSchema,
  items: z.number().int().nonnegative(),
  folders: z.number().int().nonnegative(),
});
export type EntityChoice = z.infer<typeof entityChoiceSchema>;
