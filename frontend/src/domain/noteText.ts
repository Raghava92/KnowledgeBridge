/** The words of a note without formatting, for search, previews and plain-text export. */
const textCache = new Map<string, string>();
export function noteText(content: string | null | undefined): string {
  const key = content ?? '';
  const known = textCache.get(key);
  if (known !== undefined) return known;
  const value = computeNoteText(key);
  if (textCache.size > 400) textCache.delete(textCache.keys().next().value as string);
  textCache.set(key, value);
  return value;
}

function computeNoteText(content: string): string {
  const text = content.trim();
  if (!text) return '';
  if (!text.startsWith('<')) return tidy(markdownWords(text));
  const body = new DOMParser().parseFromString(
    text.replace(/<\/(p|h[1-6]|li|tr|blockquote|pre|div)>/gi, '$&\n'),
    'text/html',
  ).body;
  return tidy(body.textContent ?? '');
}

/** Collapses runs of spaces and blank lines. */
function tidy(text: string): string {
  return text
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * The readable words of an older Markdown note (headings, lists, quotes, links, images, tables, emphasis, code), so
 * search and previews never need the Markdown renderer. Underscores stay, because they are common inside names.
 */
export function markdownWords(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, '\n')
    .replace(/^`{3,}[^\n]*$/gm, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/^\s*\|?(\s*:?-{3,}:?\s*\|?)+\s*$/gm, '')
    .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/gm, '')
    .replace(/^\s*([-*_]\s*){3,}$/gm, '')
    .replace(/\|/g, ' ')
    .replace(/\*\*|~~|`/g, '')
    .replace(/(^|\W)\*(\S[^*]*?)\*(?=\W|$)/g, '$1$2');
}

/** Formatted note HTML as Markdown, for export. Covers what the editor can make. */
export function htmlToMarkdown(html: string): string {
  const root = new DOMParser().parseFromString(html, 'text/html').body;
  const inline = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\s+/g, ' ');
    if (!(node instanceof HTMLElement)) return '';
    const inner = [...node.childNodes].map(inline).join('');
    switch (node.tagName) {
      case 'STRONG':
      case 'B':
        return inner.trim() ? '**' + inner.trim() + '**' : inner;
      case 'EM':
      case 'I':
        return inner.trim() ? '*' + inner.trim() + '*' : inner;
      case 'S':
      case 'DEL':
        return inner.trim() ? '~~' + inner.trim() + '~~' : inner;
      case 'U':
        return inner;
      case 'MARK':
        return inner.trim() ? '==' + inner.trim() + '==' : inner;
      case 'CODE':
        return '`' + (node.textContent ?? '') + '`';
      case 'A':
        return '[' + inner + '](' + (node.getAttribute('href') ?? '') + ')';
      case 'BR':
        return '  \n';
      case 'INPUT':
        return '';
      default:
        return inner;
    }
  };
  const block = (node: Node, depth = 0): string => {
    if (node.nodeType === Node.TEXT_NODE)
      return (node.textContent ?? '').trim() ? (node.textContent ?? '').trim() + '\n\n' : '';
    if (!(node instanceof HTMLElement)) return '';
    const pad = '  '.repeat(depth);
    switch (node.tagName) {
      case 'H1':
      case 'H2':
      case 'H3':
      case 'H4':
      case 'H5':
      case 'H6':
        return '#'.repeat(Number(node.tagName[1])) + ' ' + inline(node).trim() + '\n\n';
      case 'P': {
        const text = inline(node).trim();
        return text ? text + '\n\n' : '';
      }
      case 'BLOCKQUOTE':
        return (
          [...node.childNodes]
            .map((child) => block(child))
            .join('')
            .trim()
            .split('\n')
            .map((line) => '> ' + line)
            .join('\n') + '\n\n'
        );
      case 'PRE':
        return '```\n' + (node.textContent ?? '').replace(/\n$/, '') + '\n```\n\n';
      case 'HR':
        return '---\n\n';
      case 'UL':
      case 'OL': {
        const task = node.getAttribute('data-type') === 'taskList';
        const items = [...node.children].map((item, index) => {
          const checked = item.getAttribute('data-checked') === 'true';
          const marker = task
            ? '- [' + (checked ? 'x' : ' ') + '] '
            : node.tagName === 'OL'
              ? index + 1 + '. '
              : '- ';
          const parts = [...item.childNodes].filter(
            (child) => !(child instanceof HTMLElement && child.tagName === 'LABEL'),
          );
          const nested = parts.filter(
            (child): child is HTMLElement =>
              child instanceof HTMLElement && ['UL', 'OL'].includes(child.tagName),
          );
          const own = parts
            .filter((child) => !nested.includes(child as HTMLElement))
            .map((child) =>
              child instanceof HTMLElement && child.tagName === 'DIV'
                ? [...child.childNodes].map(inline).join('')
                : inline(child),
            )
            .join('')
            .trim();
          return (
            pad +
            marker +
            own +
            (nested.length
              ? '\n' + nested.map((list) => block(list, depth + 1).trimEnd()).join('\n')
              : '')
          );
        });
        return items.join('\n') + (depth === 0 ? '\n\n' : '\n');
      }
      case 'TABLE': {
        const rows = [...node.querySelectorAll('tr')].map((row) =>
          [...row.children].map((cell) => inline(cell).replace(/\|/g, '\\|').trim() || ' '),
        );
        if (!rows.length) return '';
        const width = Math.max(...rows.map((row) => row.length));
        const full = rows.map((row) => [
          ...row,
          ...Array.from({ length: width - row.length }, () => ' '),
        ]);
        const line = (row: string[]) => '| ' + row.join(' | ') + ' |';
        return (
          [
            line(full[0]!),
            line(Array.from({ length: width }, () => '---')),
            ...full.slice(1).map(line),
          ].join('\n') + '\n\n'
        );
      }
      default:
        return [...node.childNodes].map((child) => block(child, depth)).join('');
    }
  };
  return (
    [...root.childNodes]
      .map((child) => block(child))
      .join('')
      .replace(/\n{3,}/g, '\n\n')
      .trim() + '\n'
  );
}
