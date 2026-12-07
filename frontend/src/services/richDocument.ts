import { Marked } from 'marked';
import { csvRows, safeDocumentHtml } from './safeHtml';

export { csvRows, safeDocumentHtml };
const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
const markdown = new Marked({
  gfm: true,
  breaks: false,
  async: false,
  renderer: {
    heading({ tokens, depth, text }) {
      return (
        '<h' +
        depth +
        ' id="' +
        slug(text) +
        '">' +
        this.parser.parseInline(tokens) +
        '</h' +
        depth +
        '>\n'
      );
    },
    html({ text }) {
      return escape(text);
    },
  },
});
/** Markdown (headings, lists, task lists, tables, code, quotes, links, images, strikethrough, rules) to safe HTML. */
export function markdownHtml(text: string): string {
  const body = text
    .replace(/\r\n?/g, '\n')
    .replace(/^\uFEFF/, '')
    .replace(/^---\n[\s\S]*?\n---\n?/, '');
  return safeDocumentHtml(String(markdown.parse(body)));
}
