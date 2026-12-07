import { useEffect } from 'react';

type Registry = { set(name: string, value: unknown): void; delete(name: string): void };
const NAME = 'note-mark';

/**
 * Paints the words a person highlighted in saved answers. Any element that carries data-marks (a JSON list of phrases) has
 * those phrases marked inside it, in the chat and in the Notebook alike, without changing the page.
 */
export function NoteMarks() {
  useEffect(() => {
    const registry = (CSS as unknown as { highlights?: Registry }).highlights;
    const Marks = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown })
      .Highlight;
    if (!registry || !Marks || typeof document.createTreeWalker !== 'function') return undefined;
    let timer = 0;
    const paint = () => {
      timer = 0;
      registry.delete(NAME);
      const ranges: Range[] = [];
      for (const holder of document.querySelectorAll<HTMLElement>('[data-marks]')) {
        let phrases: string[] = [];
        try {
          const parsed: unknown = JSON.parse(holder.dataset.marks ?? '[]');
          phrases = Array.isArray(parsed)
            ? parsed.filter(
                (value): value is string => typeof value === 'string' && value.trim().length > 0,
              )
            : [];
        } catch {
          phrases = [];
        }
        if (!phrases.length) continue;
        const wanted = phrases.map((phrase) => phrase.replace(/\s+/g, ' ').trim().toLowerCase());
        const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node && ranges.length < 800; node = walker.nextNode()) {
          if (node.parentElement?.closest('.turn-tools, button, textarea, input')) continue;
          const text = (node.nodeValue ?? '').replace(/\s/g, ' ').toLowerCase();
          for (const phrase of wanted) {
            for (
              let at = text.indexOf(phrase);
              at !== -1;
              at = text.indexOf(phrase, at + phrase.length)
            ) {
              const range = document.createRange();
              range.setStart(node, at);
              range.setEnd(node, at + phrase.length);
              ranges.push(range);
            }
          }
        }
      }
      if (ranges.length > 0) registry.set(NAME, new Marks(...ranges));
    };
    const schedule = () => {
      if (!timer) timer = window.setTimeout(paint, 100);
    };
    const containsMarks = (node: Node) =>
      node instanceof Element &&
      (node.matches('[data-marks]') || node.querySelector('[data-marks]') !== null);
    const watcher = new MutationObserver((records) => {
      // A tooltip, menu or unrelated route update must not rescan all saved highlights.
      if (
        records.some(
          (record) =>
            record.type === 'attributes' ||
            (record.target instanceof Element
              ? record.target
              : record.target.parentElement
            )?.closest('[data-marks]') ||
            (record.type === 'childList' &&
              [...record.addedNodes, ...record.removedNodes].some(containsMarks)),
        )
      )
        schedule();
    });
    watcher.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['data-marks'],
    });
    schedule();
    return () => {
      watcher.disconnect();
      window.clearTimeout(timer);
      registry.delete(NAME);
    };
  }, []);
  return null;
}
