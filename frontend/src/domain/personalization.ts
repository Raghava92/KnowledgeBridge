import { z } from 'zod';

const tones = ['balanced', 'professional', 'detailed', 'short', 'cheerful'] as const;
/** Earlier versions saved other names; they are read as the nearest of today's five voices. */
const legacyTones: Record<string, (typeof tones)[number]> = {
  friendly: 'cheerful',
  emojify: 'cheerful',
  'step-by-step': 'balanced',
};
export const toneSchema = z.enum(tones);
/** For stored or received values that may carry an older name. */
export const lenientToneSchema = z.preprocess(
  (value) => (typeof value === 'string' ? (legacyTones[value] ?? value) : value),
  toneSchema,
);
export type ResponseTone = (typeof tones)[number];
export const toneOptions: { value: ResponseTone; label: string; hint: string }[] = [
  { value: 'balanced', label: 'Balanced', hint: 'Clear and moderate' },
  { value: 'professional', label: 'Professional', hint: 'Formal, for reports' },
  { value: 'detailed', label: 'Detailed', hint: 'Every point and condition' },
  { value: 'short', label: 'Save tokens', hint: 'Only the answer, nothing else' },
  { value: 'cheerful', label: 'Cheerful', hint: 'Friendly, with emojis' },
];
export const personalizationSchema = z.object({
  mode: z.enum(['search', 'synthesis']),
  modelId: z.string().min(1).max(200).nullable(),
  tone: lenientToneSchema,
  entitySearch: z.boolean().default(true),
  /** Deep thinking switched on in every new chat; off unless the person turns it on. */
  deepThinking: z.boolean().default(false),
  /** Regex in every new chat: pattern-like parts of a question are matched exactly. On by default. */
  regex: z.boolean().default(true),
  /** OCR in every new chat: text read from pictures and scans is searched. On by default. */
  ocr: z.boolean().default(true),
});
export type Personalization = z.infer<typeof personalizationSchema>;
export const defaultPersonalization: Personalization = {
  mode: 'synthesis',
  modelId: null,
  tone: 'balanced',
  entitySearch: true,
  deepThinking: false,
  regex: true,
  ocr: true,
};
