import { useEffect } from 'react';

/**
 * On a phone, data tables (`.knowledge-table`) are shown as one card per row, and each cell needs its column's name beside it.
 * This copies every header's text into a `data-label` on the cells under it, for all such tables on the page, and again
 * whenever a table changes. It only sets attributes; the stacked layout itself is CSS (styles/surfaces.css section 47).
 */
export function TableLabels() {
  useEffect(() => {
    let frame = 0;
    const label = () => {
      frame = 0;
      for (const table of document.querySelectorAll<HTMLTableElement>('table.knowledge-table')) {
        const names = [...table.querySelectorAll('thead th')].map((cell) =>
          (cell.textContent ?? '').trim(),
        );
        if (!names.length) continue;
        for (const row of table.querySelectorAll('tbody tr')) {
          [...row.children].forEach((cell, index) => {
            const name = names[index] ?? '';
            if (cell.getAttribute('data-label') !== name) cell.setAttribute('data-label', name);
          });
        }
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(label);
    };
    schedule();
    const watcher = new MutationObserver(schedule);
    watcher.observe(document.body, { childList: true, subtree: true });
    return () => {
      watcher.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
