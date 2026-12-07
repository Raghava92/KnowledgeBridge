import { memo, useMemo } from 'react';
import type { ReactNode } from 'react';

/**
 * Shows a model's answer the way a good assistant does: paragraphs, lists, bold terms, quotes, code and tables, from the
 * Markdown the model writes. It builds React elements only (never HTML strings), links must be http(s) or mailto, and text
 * without any Markdown looks exactly as before: one paragraph per blank-line-separated block.
 */
type Block =
  | { t: 'p'; text: string }
  | { t: 'h'; level: 3 | 4 | 5; text: string }
  | { t: 'ul'; items: string[] }
  | { t: 'ol'; items: string[]; start: number }
  | { t: 'quote'; text: string }
  | { t: 'code'; text: string }
  | { t: 'table'; head: string[]; rows: string[][] }
  | { t: 'hr' };

const bullet = /^\s{0,3}(?:[-*•])\s+(.*)$/;
const numbered = /^\s{0,3}(\d{1,3})[.)]\s+(.*)$/;
const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const tableRow = /^\s*\|(.+)\|\s*$/;
const tableRule = /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{0,}:?\s*$/;

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());

/** A long unbroken paragraph is split after a sentence into shorter ones, so a wall of text reads in small steps. */
function breakLongParagraph(text: string): string[] {
  if (/\n/.test(text) || text.length < 300) return [text];
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z0-9“"(])/);
  if (sentences.length < 3) return [text];
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    current = current ? current + ' ' + sentence : sentence;
    if (current.length >= 170) {
      chunks.push(current);
      current = '';
    }
  }
  if (current) {
    if (chunks.length && current.length < 60) chunks[chunks.length - 1] += ' ' + current;
    else chunks.push(current);
  }
  return chunks;
}

export function parseBlocks(source: string): Block[] {
  return parseRaw(source).flatMap((block): Block[] =>
    block.t === 'p'
      ? breakLongParagraph(block.text).map((text): Block => ({ t: 'p', text }))
      : [block],
  );
}

function parseRaw(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  const paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) {
      blocks.push({ t: 'p', text: paragraph.join('\n') });
      paragraph.length = 0;
    }
  };
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (/^\s*```/.test(line)) {
      flush();
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i] ?? '')) {
        code.push(lines[i] ?? '');
        i++;
      }
      i++;
      blocks.push({ t: 'code', text: code.join('\n') });
      continue;
    }
    if (!line.trim()) {
      flush();
      i++;
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      blocks.push({ t: 'hr' });
      i++;
      continue;
    }
    const h = heading.exec(line);
    if (h) {
      flush();
      blocks.push({
        t: 'h',
        level: Math.min(5, Math.max(3, (h[1]?.length ?? 1) + 2)) as 3 | 4 | 5,
        text: h[2] ?? '',
      });
      i++;
      continue;
    }
    if (tableRow.test(line) && tableRule.test(lines[i + 1] ?? '')) {
      flush();
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && tableRow.test(lines[i] ?? '')) {
        rows.push(cells(lines[i] ?? ''));
        i++;
      }
      blocks.push({ t: 'table', head, rows });
      continue;
    }
    if (bullet.test(line)) {
      flush();
      const items: string[] = [];
      while (i < lines.length) {
        const m = bullet.exec(lines[i] ?? '');
        if (m) {
          items.push(m[1] ?? '');
          i++;
        } else if (/^\s{2,}\S/.test(lines[i] ?? '') && items.length) {
          items[items.length - 1] += '\n' + (lines[i] ?? '').trim();
          i++;
        } else break;
      }
      blocks.push({ t: 'ul', items });
      continue;
    }
    const n = numbered.exec(line);
    if (n) {
      flush();
      const items: string[] = [];
      const start = Number(n[1]);
      while (i < lines.length) {
        const m = numbered.exec(lines[i] ?? '');
        if (m) {
          items.push(m[2] ?? '');
          i++;
        } else if (/^\s{2,}\S/.test(lines[i] ?? '') && items.length) {
          items[items.length - 1] += '\n' + (lines[i] ?? '').trim();
          i++;
        } else break;
      }
      blocks.push({ t: 'ol', items, start });
      continue;
    }
    if (/^\s{0,3}>\s?/.test(line)) {
      flush();
      const quote: string[] = [];
      while (i < lines.length && /^\s{0,3}>\s?/.test(lines[i] ?? '')) {
        quote.push((lines[i] ?? '').replace(/^\s{0,3}>\s?/, ''));
        i++;
      }
      blocks.push({ t: 'quote', text: quote.join('\n') });
      continue;
    }
    paragraph.push(line);
    i++;
  }
  flush();
  return blocks;
}

const inlinePattern =
  /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*|__[^_\n]+?__)|(\[[^\]\n]+\]\((?:https?:\/\/|mailto:)[^)\s]+\))|(\*[^*\s][^*\n]*?\*|_[^_\s][^_\n]*?_)/g;

/** Inline Markdown: `code`, **bold**, *italic* and [text](https://link). Anything else stays as written. */
export function Inline({ text }: { text: string }): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(inlinePattern)) {
    const at = match.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const [token = ''] = match;
    if (match[1]) out.push(<code key={key++}>{token.slice(1, -1)}</code>);
    else if (match[2])
      out.push(
        <strong key={key++}>
          <Inline text={token.slice(2, -2)} />
        </strong>,
      );
    else if (match[3]) {
      const split = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      out.push(
        <a key={key++} href={split?.[2] ?? '#'} target="_blank" rel="noreferrer noopener">
          {split?.[1]}
        </a>,
      );
    } else
      out.push(
        <em key={key++}>
          <Inline text={token.slice(1, -1)} />
        </em>,
      );
    last = at + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out.length === 1 && typeof out[0] === 'string' ? out[0] : <>{out}</>;
}

export const AnswerMarkdown = memo(function AnswerMarkdown({
  text,
  reveal = false,
}: {
  text: string;
  reveal?: boolean;
}) {
  const blocks = useMemo(() => parseBlocks(text), [text]);
  return (
    <div className="answer-md" data-reveal={reveal || undefined}>
      {blocks.map((block, index) => {
        switch (block.t) {
          case 'p':
            return (
              <p key={index} className="answer-text">
                <Inline text={block.text} />
              </p>
            );
          case 'h':
            return block.level === 3 ? (
              <h4 key={index}>
                <Inline text={block.text} />
              </h4>
            ) : (
              <h5 key={index}>
                <Inline text={block.text} />
              </h5>
            );
          case 'ul':
            return (
              <ul key={index}>
                {block.items.map((item, position) => (
                  <li key={position}>
                    <Inline text={item} />
                  </li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={index} start={block.start}>
                {block.items.map((item, position) => (
                  <li key={position}>
                    <Inline text={item} />
                  </li>
                ))}
              </ol>
            );
          case 'quote':
            return (
              <blockquote key={index}>
                <Inline text={block.text} />
              </blockquote>
            );
          case 'code':
            return (
              <pre key={index}>
                <code>{block.text}</code>
              </pre>
            );
          case 'hr':
            return <hr key={index} />;
          case 'table':
            return (
              <div key={index} className="answer-table">
                <table>
                  <thead>
                    <tr>
                      {block.head.map((cell, position) => (
                        <th key={position}>
                          <Inline text={cell} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, c) => (
                          <td key={c}>
                            <Inline text={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
});
