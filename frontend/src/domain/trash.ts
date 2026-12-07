import { z } from 'zod';

export const retentionDaysSchema = z.number().int().min(1).max(365);
export const retentionOptions = [7, 14, 30, 50, 90, 100, 180, 365] as const;
export const trashEntrySchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1),
    trashedAt: z.string().datetime(),
    purgeAt: z.string().datetime(),
    hidden: z.boolean(),
    files: z.array(
      z.object({
        id: z.string().min(1),
        name: z.string().min(1),
        size: z.number().finite().nonnegative(),
      }),
    ),
  })
  .superRefine((entry, context) => {
    if (
      Date.parse(entry.purgeAt) <= Date.parse(entry.trashedAt) ||
      new Set(entry.files.map((file) => file.id)).size !== entry.files.length
    )
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid Trash dates or duplicate files.',
      });
  });
/** A deleted folder: it went to Trash with its subfolders and the items inside, and comes back with them. */
export const trashFolderSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  path: z.string(),
  trashedAt: z.string().datetime(),
  purgeAt: z.string().datetime(),
  folders: z.number().int().nonnegative(),
  items: z.number().int().nonnegative(),
});
export const trashStateSchema = z
  .object({
    retentionDays: retentionDaysSchema,
    entries: z.array(trashEntrySchema),
    folders: z.array(trashFolderSchema).default([]),
  })
  .superRefine((state, context) => {
    if (new Set(state.entries.map((entry) => entry.id)).size !== state.entries.length)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Trash identifiers must be unique.',
      });
  });
export type TrashState = z.infer<typeof trashStateSchema>;
export function purgeTime(trashedAt: string, days: number): number {
  return Date.parse(trashedAt) + days * 86_400_000;
}
