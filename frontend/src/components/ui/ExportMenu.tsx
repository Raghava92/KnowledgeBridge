import { Presence } from '../../motion/Presence';
import { MotionPopup } from '../../motion/MotionPopup';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown16Filled as ChevronDown, Checkmark16Filled } from './appIcons';
import { safeDocumentHtml } from '../../services/safeHtml';
import { saveBlob as download } from './download';

export type ExportSection = { heading: string; body: string };
type Format = 'md' | 'csv' | 'txt' | 'pdf' | 'docx' | 'json';
export function textToCsv(text: string): string {
  const safe = /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
  return '"Content"\r\n"' + safe.replaceAll('"', '""') + '"';
}
function printPdf(title: string, text: string, sections?: ExportSection[], html?: () => string) {
  const preview = window.open('', '_blank', 'popup');
  if (!preview) throw new Error('Allow the print window, then choose PDF again.');
  preview.opener = null;
  preview.document.title = title;
  const style = preview.document.createElement('style');
  style.textContent =
    'body{font:14px/1.6 system-ui;color:#111;background:#fff;margin:32px}h1,h2{break-after:avoid}h2{font-size:18px;margin-top:28px}pre{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}@page{margin:18mm}';
  preview.document.head.append(style);
  const heading = preview.document.createElement('h1');
  heading.textContent = title;
  const content = preview.document.createElement('pre');
  content.textContent = text;
  preview.document.body.replaceChildren(heading);
  if (html) {
    // The note HTML is cleaned first, then its nodes are copied into the print window: it is never written as a string.
    const clean = new DOMParser().parseFromString(safeDocumentHtml(html()), 'text/html');
    const article = preview.document.createElement('article');
    article.append(
      ...[...clean.body.childNodes].map((node) => preview.document.importNode(node, true)),
    );
    preview.document.body.append(article);
    preview.focus();
    preview.print();
    return;
  }
  if (sections)
    for (const section of sections) {
      const h = preview.document.createElement('h2');
      h.textContent = section.heading;
      const body = preview.document.createElement('pre');
      body.textContent = section.body;
      preview.document.body.append(h, body);
    }
  else preview.document.body.append(content);
  preview.focus();
  preview.print();
}
/**
 * A short, readable file name from what is exported ("Project Knowledge Bridge" becomes "Project-Knowledge-Bridge"): letters,
 * digits and hyphens, at most 48 characters, cut at a word; {@code fallback} when nothing usable is left.
 */
export function exportName(name: string, fallback: string): string {
  const words = name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  let out = '';
  for (const word of words) {
    if ((out ? out.length + 1 : 0) + word.length > 48) break;
    out = out ? out + '-' + word : word;
  }
  return out || fallback;
}

export function ExportMenu({
  title,
  filename,
  text,
  markdown,
  csv,
  sections,
  json,
  formats,
  html,
  openBelow = false,
}: {
  title: string;
  filename: string;
  text: string | (() => string);
  markdown?: string;
  csv?: string | (() => string);
  formats?: readonly Format[];
  openBelow?: boolean;
  /** Safe HTML printed to PDF instead of plain text (formatted notes). */ html?: () => string;
  sections?: ExportSection[];
  json?: () => unknown;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lastFormat, setLastFormat] = useState<Format | null>(null);
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const [maxHeight, setMaxHeight] = useState(212);
  const disclosure = useRef<HTMLDetailsElement>(null);
  const optionsPanel = useRef<HTMLDivElement>(null);
  const focusFirst = useRef(false);
  const current = useRef(text);
  current.current = text;
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const dismissOutside = (event: Event) => {
      if (
        event.target instanceof Node &&
        !disclosure.current?.contains(event.target) &&
        !optionsPanel.current?.contains(event.target)
      )
        disclosure.current?.removeAttribute('open');
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !disclosure.current?.open) return;
      event.preventDefault();
      disclosure.current.removeAttribute('open');
      disclosure.current.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('click', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('click', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  async function exportAs(format: Format) {
    if (busy) return;
    disclosure.current?.removeAttribute('open');
    disclosure.current?.querySelector('summary')?.focus({ preventScroll: true });
    setError('');
    setBusy(true);
    const source = text;
    try {
      const snapshot =
        (format === 'json' && json !== undefined) || (format === 'csv' && csv !== undefined)
          ? ''
          : typeof source === 'function'
            ? source()
            : source;
      if (format === 'json') {
        const body = JSON.stringify(
          json
            ? json()
            : { version: 1, title, content: snapshot, ...(sections ? { sections } : {}) },
          null,
          2,
        );
        if (body === undefined) throw new Error('No JSON data is available for this export.');
        if (mounted.current && current.current === source) {
          download(
            new Blob([body], { type: 'application/json' }),
            exportName(title, filename) + '.json',
          );
          setLastFormat(format);
        }
        return;
      }
      if (format === 'pdf') {
        printPdf(title, snapshot, sections, html);
        if (mounted.current) setLastFormat(format);
        return;
      }
      let blob: Blob;
      if (format === 'docx') {
        const { Document, Packer, Paragraph, TextRun } = await import('docx');
        const document = new Document({
          sections: [
            {
              children: [
                new Paragraph({ children: [new TextRun({ text: title, bold: true })] }),
                ...(sections
                  ? sections.flatMap((section) => [
                      new Paragraph({
                        children: [new TextRun({ text: section.heading, bold: true, size: 28 })],
                      }),
                      ...section.body
                        .split('\n')
                        .map((line) => new Paragraph({ children: [new TextRun(line)] })),
                    ])
                  : snapshot
                      .split('\n')
                      .map((line) => new Paragraph({ children: [new TextRun(line)] }))),
              ],
            },
          ],
        });
        blob = await Packer.toBlob(document);
      } else {
        const body =
          format === 'csv'
            ? '\uFEFF' + (typeof csv === 'function' ? csv() : (csv ?? textToCsv(snapshot)))
            : format === 'md'
              ? (markdown ?? snapshot)
              : snapshot;
        blob = new Blob([body], {
          type:
            format === 'csv'
              ? 'text/csv;charset=utf-8'
              : format === 'md'
                ? 'text/markdown;charset=utf-8'
                : 'text/plain;charset=utf-8',
        });
      }
      if (mounted.current && current.current === source) {
        download(blob, exportName(title, filename) + '.' + format);
        setLastFormat(format);
      }
    } catch (failure) {
      if (mounted.current)
        setError(failure instanceof Error ? failure.message : 'Export failed. Try again.');
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  function placeOptions(element: HTMLDetailsElement) {
    if (!element.open) return;
    const rect = element.getBoundingClientRect();
    const height = Math.min((formats?.length ?? 6) * 34 + 12, 212);
    const bounds = element.closest('dialog, main')?.getBoundingClientRect();
    const below = Math.max(
      0,
      Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight) - rect.bottom - 8,
    );
    const over = Math.max(0, rect.top - Math.max(0, bounds?.top ?? 0) - 8);
    const upward = !openBelow && below < height && over > below;
    setAbove(upward);
    setMaxHeight(Math.min(212, upward ? over : below));
  }
  return (
    <div className="export-control">
      <details
        ref={disclosure}
        className="export-menu"
        onToggle={(event) => {
          setOpen(event.currentTarget.open);
          placeOptions(event.currentTarget);
        }}
      >
        <summary
          className="select-trigger"
          aria-label="Export formats"
          aria-busy={busy}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown' || busy) return;
            event.preventDefault();
            focusFirst.current = true;
            if (disclosure.current) {
              disclosure.current.open = true;
              placeOptions(disclosure.current);
            }
            optionsPanel.current
              ?.querySelector<HTMLButtonElement>('.export-option:not(:disabled)')
              ?.focus({ preventScroll: true });
          }}
        >
          <span>{busy ? 'Preparing…' : 'Export'}</span>
          <ChevronDown aria-hidden="true" />
        </summary>
      </details>
      <Presence>
        {open && (
          <MotionPopup
            key="export"
            ref={(node) => {
              optionsPanel.current = node;
              if (node && focusFirst.current) {
                focusFirst.current = false;
                node
                  .querySelector<HTMLButtonElement>('.export-option:not(:disabled)')
                  ?.focus({ preventScroll: true });
              }
            }}
            className="select-options export-options"
            data-above={above}
            style={{ maxHeight }}
            aria-label="Export formats"
            onKeyDown={(event) => {
              if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
              const options = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
              );
              if (!options.length) return;
              event.preventDefault();
              const currentIndex = options.findIndex((option) => option === document.activeElement);
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? options.length - 1
                    : (currentIndex + (event.key === 'ArrowDown' ? 1 : -1) + options.length) %
                      options.length;
              options[next]?.focus({ preventScroll: true });
            }}
          >
            {(formats ?? (['md', 'csv', 'txt', 'pdf', 'docx', 'json'] as const)).map((format) => (
              <button
                key={format}
                className="select-option export-option"
                data-last-used={lastFormat === format}
                type="button"
                disabled={busy}
                onClick={() => {
                  void exportAs(format);
                }}
              >
                <span className="select-option-label">{format.toUpperCase()}</span>
                {lastFormat === format && <Checkmark16Filled aria-hidden="true" />}
              </button>
            ))}
          </MotionPopup>
        )}
      </Presence>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
