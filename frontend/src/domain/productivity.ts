import { z } from 'zod';
export const personSchema = z.object({ id: z.string().min(1), name: z.string().min(1) });
export const reviewInputSchema = z.object({
  sourceId: z.string().min(1),
  ownerId: z.string().min(1),
  dueAt: z.string().datetime().nullable(),
  outdated: z.boolean(),
  markReviewed: z.boolean().default(false),
});
export const reviewSchema = reviewInputSchema
  .omit({ markReviewed: true })
  .extend({ lastReviewedAt: z.string().datetime().nullable(), reviewedBy: z.string().nullable() });
export const requestInputSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  context: z.string().trim().max(1000).default(''),
  assigneeId: z.string().min(1),
});
export const requestStatusSchema = z.enum(['open', 'in-progress', 'resolved']);
export const requestUpdateSchema = z
  .object({
    id: z.string().min(1),
    status: requestStatusSchema,
    resolutionSourceId: z.string().min(1).nullable(),
  })
  .refine(
    (value) => value.status !== 'resolved' || Boolean(value.resolutionSourceId),
    'Choose a source to resolve the request.',
  );
export const requestSchema = requestInputSchema.extend({
  id: z.string().min(1),
  createdBy: z.string().min(1),
  createdAt: z.string().datetime(),
  status: requestStatusSchema,
  resolutionSourceId: z.string().nullable(),
});
export type SourceReview = z.infer<typeof reviewSchema>;
export type ReviewInput = z.input<typeof reviewInputSchema>;
export type KnowledgeRequest = z.infer<typeof requestSchema>;
export type RequestInput = z.input<typeof requestInputSchema>;
export type RequestUpdate = z.infer<typeof requestUpdateSchema>;
export type WorkspacePerson = z.infer<typeof personSchema>;
