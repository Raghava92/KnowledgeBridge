import { z } from 'zod';
import { isMediaFile, maxMediaBytes, mediaExtensions, transcriptExtensions } from './media';
import { toneSchema, lenientToneSchema } from './personalization';

export const knowledgeTagSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(['person', 'project', 'team']),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().min(1).max(40).optional(),
  aliases: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  teams: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  projects: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
});
export const knowledgeMetadataSchema = z.object({
  title: z.string().trim().min(1, 'Enter a title.').max(120, 'Use 120 characters or fewer.'),
  description: z.string().trim().max(500, 'Use 500 characters or fewer.').optional(),
  fileName: z.string().trim().min(1).max(255).optional(),
  downloadAllowed: z.boolean().optional(),
  entities: z.array(knowledgeTagSchema).optional(),
  // Which access group the item belongs to; omitted means the default group. Only a backend that supports groups reads it.
  accessGroup: z.string().trim().max(100).optional(),
  // The knowledge folder to file the item in; omitted means the top level.
  folderId: z.string().uuid().optional(),
});
export const knowledgeInputSchema = knowledgeMetadataSchema.extend({
  content: z.string().trim().min(1, 'Enter some knowledge.'),
});
export const queryInputSchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, 'Enter a question.')
    .max(2_000, 'Use 2,000 characters or fewer.'),
  mode: z.enum(['search', 'synthesis']),
  modelId: z.string().min(1).max(200).optional(),
  tone: toneSchema.optional(),
  entitySearch: z.boolean().optional(),
  /** Skip the saved answer and do the real work; the new answer replaces the saved one. */
  fresh: z.boolean().optional(),
  conversationId: z.string().uuid().optional(),
  previousQuestions: z.array(z.string().trim().min(1).max(2_000)).max(20).optional(),
  /** The last few turns (question, start of the answer, cited items), so a follow-up can be resolved against them. */
  history: z
    .array(
      z.object({
        question: z.string().max(2_000),
        answer: z.string().max(1_200).optional(),
        sourceIds: z.array(z.string().min(1).max(200)).max(12).optional(),
        titles: z.array(z.string().max(300)).max(12).optional(),
      }),
    )
    .max(6)
    .optional(),
  /** Extended thinking: sub-question planning, passage grading and claim-by-claim verification before answering. */
  deep: z.boolean().optional(),
  /** Regex: a part of the question written as a pattern (INV-\d{6}) is matched exactly, as re:"…" does. */
  regex: z.boolean().optional(),
  /** Only items made from files (API option; the app does not send it). */
  files: z.boolean().optional(),
  /** OCR: false leaves out pictures and screenshots, whose text was read by OCR. Included unless false. */
  ocr: z.boolean().optional(),
  /** Only search this knowledge folder and its subfolders. */
  folderId: z.string().uuid().optional(),
  /** @-tagged knowledge folders (each with its subfolders); with plugin sources, the only places searched. */
  folderIds: z.array(z.string().uuid()).max(20).optional(),
  /** @-tagged single knowledge files; with folders and plugin sources, the only places searched. */
  itemIds: z.array(z.string().uuid()).max(20).optional(),
  /** @-tagged plugins, or one of their sources (a Teams channel, a Slack channel, a Drive folder). */
  sources: z
    .array(
      z.object({
        provider: z.string().regex(/^[a-z][a-z0-9-]{1,39}$/),
        source: z.string().min(1).max(300).optional(),
      }),
    )
    .max(20)
    .optional(),
  /** Search mode only: "keywords" returns the items holding the words typed, with no meaning-based matching. */
  match: z.literal('keywords').optional(),
  /** #-tagged people, projects and teams: supporting metadata that lifts the items and folders about them. */
  entities: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  /** Q1, Q2 ... when several numbered questions were sent together; shown before the question, never sent to the model. */
  label: z.string().max(12).optional(),
});
export const knowledgeAttachmentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  size: z.number().finite().nonnegative(),
  mime: z.string(),
  status: z.enum(['ready', 'stored', 'failed']),
  message: z.string().optional(),
});
export const knowledgeItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  content: z.string(),
  attachments: z
    .array(knowledgeAttachmentSchema)
    .refine(
      (files) => new Set(files.map((file) => file.id)).size === files.length,
      'File identifiers must be unique.',
    )
    .optional(),
  workspaceNotes: z.string().optional(),
  downloadAllowed: z.boolean().optional(),
  fileName: z.string().trim().min(1).max(255).optional(),
  description: z.string().optional(),
  entities: z.array(knowledgeTagSchema).optional(),
  type: z.enum([
    'note',
    'text',
    'pdf',
    'docx',
    'md',
    'csv',
    'json',
    'vtt',
    'srt',
    'audio',
    'video',
    'image',
    'xlsx',
    'pptx',
  ]),
  owner: z.string().min(1),
  createdAt: z.string().datetime(),
  status: z.enum(['pending', 'processing', 'completed', 'failed']),
  // Legacy wire name: retrieval lock, not deletion or admin editing protection.
  hidden: z.boolean(),
  // The knowledge group (backends with groups only).
  accessGroup: z.string().min(1).optional(),
  // The knowledge folder the item is filed in (backends with folders only).
  folderId: z.string().uuid().optional(),
});
export const knowledgeListItemSchema = z.union([
  knowledgeItemSchema.extend({ hidden: z.literal(false) }),
  knowledgeItemSchema.omit({ content: true }).extend({ hidden: z.literal(true) }),
]);
export type KnowledgeListItem = z.infer<typeof knowledgeListItemSchema>;
export const knowledgePinSchema = z.string().regex(/^\d{6}$/, 'Use a six-digit PIN.');

export const sourceSchema = knowledgeItemSchema
  .pick({
    id: true,
    title: true,
    type: true,
    owner: true,
    createdAt: true,
  })
  .extend({
    rank: z.number().int().positive(),
    snippet: z.string(),
    // Keyword search only: the folder path, the words matched out of all words typed, matching sections and marked excerpts.
    path: z.string().optional(),
    matched: z.array(z.string()).optional(),
    terms: z.number().int().nonnegative().optional(),
    sections: z.number().int().nonnegative().optional(),
    excerpts: z.array(z.string()).optional(),
  });

const sources = z.array(sourceSchema);
const matchedEntities = z
  .array(z.object({ entity: knowledgeTagSchema, sourceIds: z.array(z.string().min(1)).min(1) }))
  .optional();
const cachedMetadata = z
  .object({ state: z.enum(['saved', 'new']), at: z.string().min(1).max(64).nullish() })
  .optional();
/** What the provider reported for the model calls behind one response. `reported` is false when a call came back without usage (never guessed). */
export const tokenUsageSchema = z.object({
  input: z.number().int().nonnegative(),
  output: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  calls: z.number().int().nonnegative(),
  reported: z.boolean(),
});
const requestMetadata = z
  .object({
    requestId: z.string().min(1).max(200),
    modelId: z.string().min(1).max(200).nullish(),
    tokens: tokenUsageSchema.optional(),
    /** A follow-up as the server understood it, after resolving it with the conversation. */
    understoodAs: z.string().max(2_000).nullish(),
  })
  .optional();
/** Extended thinking only: the steps the answer went through, in order. */
const thinking = z.array(z.string().min(1).max(2000)).max(40).optional();
export const queryResultSchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('search'),
      sources,
      matchedEntities,
      request: requestMetadata,
      cached: cachedMetadata,
      coverageTruncated: z.boolean().optional(),
    }),
    z.object({
      kind: z.literal('gap'),
      message: z.string().min(1),
      sources,
      matchedEntities,
      request: requestMetadata,
      cached: cachedMetadata,
      coverageTruncated: z.boolean().optional(),
      thinking,
    }),
    /** A reply to conversation (a greeting, thanks, "what can you do?"): no search was needed, so it has no sources or citations. */
    z.object({
      kind: z.literal('reply'),
      answer: z.string().min(1).max(8_000),
      sources,
      matchedEntities,
      request: requestMetadata,
      cached: cachedMetadata,
    }),
    z.object({
      kind: z.literal('answer'),
      matchedEntities,
      answer: z.string().min(1),
      sources,
      request: requestMetadata,
      cached: cachedMetadata,
      coverageTruncated: z.boolean().optional(),
      tone: lenientToneSchema.optional(),
      thinking,
      summary: z
        .object({
          text: z.string().min(1).max(2_000),
          sourceIds: z.array(z.string().min(1)).min(1),
        })
        .optional(),
      sections: z
        .array(
          z.object({
            title: z.string().min(1).max(120),
            content: z.string().min(1),
            sourceIds: z.array(z.string().min(1)).min(1),
          }),
        )
        .max(30)
        .optional(),
      citations: z
        .array(
          z.object({
            sourceId: z.string().min(1),
            snippet: z.string(),
            locator: z.string().max(200).optional(),
          }),
        )
        .min(1),
    }),
  ])
  .superRefine((result, context) => {
    if (
      new Set(result.sources.map((source) => source.id)).size !== result.sources.length ||
      new Set(result.sources.map((source) => source.rank)).size !== result.sources.length
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Sources must have unique identifiers and ranks.',
      });
    }
    if (
      result.matchedEntities?.some(
        (match) =>
          new Set(match.sourceIds).size !== match.sourceIds.length ||
          match.sourceIds.some((id) => !result.sources.some((source) => source.id === id)),
      )
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Entity associations must reference supplied permitted sources.',
      });
    }
    if (
      result.kind === 'answer' &&
      result.citations.some(
        (citation) => !result.sources.some((source) => source.id === citation.sourceId),
      )
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Citation must reference supplied evidence.',
      });
    }
    if (result.kind === 'answer') {
      const groups = [result.summary, ...(result.sections ?? [])].filter(
        (group) => group !== undefined,
      );
      if (
        groups.some(
          (group) =>
            new Set(group.sourceIds).size !== group.sourceIds.length ||
            group.sourceIds.some(
              (id) =>
                !result.sources.some((source) => source.id === id) ||
                !result.citations.some((citation) => citation.sourceId === id),
            ),
        )
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Summary and sections must reference supplied cited evidence.',
        });
      }
    }
  });

/** Several numbered questions asked together: one response with each question's own answer, citations and sources. */
const multiResultSchema = z.object({
  kind: z.literal('multi'),
  parts: z
    .array(z.object({ question: z.string().min(1).max(2_000), result: queryResultSchema }))
    .min(2)
    .max(8),
  request: requestMetadata,
  cached: cachedMetadata,
});
/** What the chat shows: one result, or several (numbered questions) in one response. The service itself always returns one result. */
export const chatResultSchema = z.union([queryResultSchema, multiResultSchema]);
export type ChatResult = z.infer<typeof chatResultSchema>;

export type KnowledgeInput = z.infer<typeof knowledgeInputSchema>;
export type KnowledgeItem = z.infer<typeof knowledgeItemSchema>;
export type QueryInput = z.infer<typeof queryInputSchema>;
export type QueryResult = z.infer<typeof queryResultSchema>;
export type Source = z.infer<typeof sourceSchema>;

export type KnowledgeMetadata = z.infer<typeof knowledgeMetadataSchema>;
/** Pictures are read with OCR on the server (screenshots, photos of pages, receipts). */
export const pictureExtensions = [
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.bmp',
  '.tif',
  '.tiff',
  '.webp',
] as const;
export const uploadExtensions = [
  '.txt',
  '.pdf',
  '.docx',
  '.xlsx',
  '.xls',
  '.pptx',
  '.md',
  '.csv',
  '.json',
  ...pictureExtensions,
  ...transcriptExtensions,
  ...mediaExtensions,
] as const;
export function validateKnowledgeFile(file: File): string | null {
  if (!uploadExtensions.some((extension) => file.name.toLowerCase().endsWith(extension))) {
    return (
      'Choose a document (TXT, PDF, Word, Excel, PowerPoint, Markdown, JSON, CSV), a picture (PNG, JPG, WEBP), ' +
      'a transcript (VTT, SRT) or a recording (MP3, WAV, M4A, MP4, MOV, MKV, WEBM).'
    );
  }
  if (file.size === 0) return 'The file is empty.';
  if (isMediaFile(file.name) && file.size > maxMediaBytes) return 'Recordings can be at most 2 GB.';
  return null;
}
export const knowledgeTypeLabels: Record<KnowledgeItem['type'], string> = {
  note: 'Note',
  text: 'Text document',
  pdf: 'PDF',
  docx: 'Word document',
  md: 'Markdown',
  csv: 'CSV',
  json: 'JSON',
  vtt: 'Transcript (VTT)',
  srt: 'Transcript (SRT)',
  audio: 'Audio recording',
  video: 'Video recording',
  image: 'Picture (text read with OCR)',
  xlsx: 'Excel workbook',
  pptx: 'PowerPoint deck',
};
