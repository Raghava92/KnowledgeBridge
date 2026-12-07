import { markdownHtml } from '../services/richDocument';

/**
 * Notes are stored as HTML written by the editor. Older notes were Markdown text; they are converted when opened. Kept
 * apart from noteText.ts so search, which needs only a note's words, does not load the Markdown renderer.
 */
export function noteHtml(content: string | null | undefined): string {
  const text = (content ?? '').trim();
  if (!text) return '';
  return text.startsWith('<') ? text : markdownHtml(text);
}
