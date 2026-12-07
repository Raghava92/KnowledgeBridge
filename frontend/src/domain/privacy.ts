import { z } from 'zod';

export const classificationLevels = ['public', 'internal', 'confidential', 'restricted'] as const;
export const classificationSchema = z.enum(classificationLevels);
export type Classification = z.infer<typeof classificationSchema>;

export const classificationLabels: Record<Classification, string> = {
  public: 'Public',
  internal: 'Internal',
  confidential: 'Confidential',
  restricted: 'Restricted',
};

export const classificationHints: Record<Classification, string> = {
  public: 'Available to all models.',
  internal: 'Available to all models. This is the default.',
  confidential: 'Available to self-hosted models and to providers with zero data retention.',
  restricted: 'Available to self-hosted models only. Never sent to an external provider.',
};

export const policyDocumentSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  groupId: z.string(),
  classification: classificationSchema,
  /** The folder the item sits in; null or absent at the top level (servers before folders did not send it). */
  folderId: z.string().nullable().optional(),
});
/** What a folder-wide change did: how many items inside the folder and its subfolders now have the level. */
export const folderLevelSchema = z.object({ updated: z.number().int().min(0) });
export const policyModelSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  hosting: z.enum(['api', 'local']),
  zeroRetention: z.boolean(),
});
export const policyPersonSchema = z.object({
  id: z.number().int().positive(),
  email: z.string(),
  name: z.string(),
});
export const erasedSchema = z.object({ deleted: z.record(z.string(), z.number().int().min(0)) });

export type PolicyDocument = z.infer<typeof policyDocumentSchema>;
export type PolicyModel = z.infer<typeof policyModelSchema>;
export type PolicyPerson = z.infer<typeof policyPersonSchema>;

/** A short line for the result of an erase: "3 notes and bookmarks, 1 reminder", from the counts the server returns. */
export function eraseSummary(deleted: Record<string, number>): string {
  const names: Record<string, string> = {
    chats: 'chats',
    library_items: 'notes, saved answers and prompts',
    reminders: 'reminders',
    notifications: 'notifications',
    user_sessions: 'signed-in devices',
    usage_events_detached: 'usage records made anonymous',
    chat_reports_detached: 'chat reports made anonymous',
  };
  const parts = Object.entries(deleted)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => `${count} ${names[key] ?? key}`);
  return parts.length ? parts.join(', ') : 'nothing was stored for this person';
}
