import { useEffect } from 'react';
import { matchRanges } from '../../domain/search';

type Registry = { set(name: string, value: unknown): void; delete(name: string): void };
const NAME = 'search-match';
const MAX_MATCHES = 600;
const SKIPPED =
  'script, style, svg, textarea, input, select, .sr-only, [aria-hidden="true"], .search-field, .page-header h1, .app-tooltip';

/**
 * The area a search box searches: the list it controls (aria-controls), else the dialog or popup it sits in, else the page.
 */
function scopeOf(input: HTMLInputElement): Element {
  const controlled = input.getAttribute('aria-controls');
  const list = controlled ? input.ownerDocument.getElementById(controlled) : null;
  return (
    list ??
    input.closest('dialog, [data-motion-popup], [data-search-scope]') ??
    input.ownerDocument.querySelector('.content-canvas') ??
    input.ownerDocument.body
  );
}

/**
 * Marks the words typed in any search box wherever they match in the area that box searches: page lists, dialogs (Universal
 * search, Add sources, Query settings, pickers) and dropdowns. It uses the same any-order word rules as the search itself
 * (domain/search matchRanges) and the browser's highlight layer, so nothing in the page changes, and a list that updates
 * while typing is marked again on its own. Browsers without that layer simply show no marks.
 */
export function SearchHighlight() {
  useEffect(() => {
    const registry = (CSS as unknown as { highlights?: Registry }).highlights;
    const Marks = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown })
      .Highlight;
    if (!registry || !Marks || typeof document.createTreeWalker !== 'function') return undefined;
    let source: HTMLInputElement | null = null;
    let timer = 0;
    let watching = false;
    const watcher = new MutationObserver(() => schedule());
    const watch = (on: boolean) => {
      if (on === watching) return;
      watching = on;
      if (on)
        watcher.observe(document.body, { childList: true, subtree: true, characterData: true });
      else watcher.disconnect();
    };
    const paint = () => {
      timer = 0;
      registry.delete(NAME);
      // Read the box itself, so clearing it with the clear button (no input event) removes the marks too.
      const term = source?.isConnected ? source.value.trim() : '';
      if (!source || !term) {
        if (!source?.isConnected) source = null;
        watch(false);
        return;
      }
      const walker = document.createTreeWalker(scopeOf(source), NodeFilter.SHOW_TEXT);
      const ranges: Range[] = [];
      for (
        let node = walker.nextNode();
        node && ranges.length < MAX_MATCHES;
        node = walker.nextNode()
      ) {
        const text = node.nodeValue ?? '';
        if (!text.trim() || node.parentElement?.closest(SKIPPED)) continue;
        for (const [start, end] of matchRanges(text, term, MAX_MATCHES - ranges.length)) {
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, end);
          ranges.push(range);
        }
      }
      if (ranges.length > 0) registry.set(NAME, new Marks(...ranges));
      watch(true);
    };
    function schedule() {
      if (!timer) timer = window.setTimeout(paint, 80);
    }
    const typed = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement) || target.type !== 'search') return;
      source = target;
      schedule();
    };
    document.addEventListener('input', typed, true);
    return () => {
      document.removeEventListener('input', typed, true);
      watcher.disconnect();
      window.clearTimeout(timer);
      registry.delete(NAME);
    };
  }, []);
  return null;
}
