import { z } from 'zod';
export const defaultModelViewSchema = z.object({
  category: z.enum(['manual', 'fastest', 'cheapest']),
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]),
});
export type DefaultModelView = z.infer<typeof defaultModelViewSchema>;
const key = (userId: string) =>
  'knowledgebridge.default-model-view.v1:' + encodeURIComponent(userId);
export function readDefaultModelView(userId: string) {
  try {
    const stored = localStorage.getItem(key(userId));
    return { view: stored ? defaultModelViewSchema.parse(JSON.parse(stored)) : null, error: '' };
  } catch {
    return { view: null, error: 'The last model-picker view could not be read on this device.' };
  }
}
export function writeDefaultModelView(userId: string, view: DefaultModelView) {
  try {
    localStorage.setItem(key(userId), JSON.stringify(defaultModelViewSchema.parse(view)));
    return '';
  } catch {
    return 'The last model-picker view could not be saved on this device.';
  }
}
