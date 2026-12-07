/**
 * Every tab bar in the app (class "pivot-tabs") has one accent line under the chosen tab. This keeps that line exactly under
 * the chosen tab, through two CSS variables, whenever the chosen tab changes, a bar appears, the window is resized or the
 * bar's own layout shifts (fonts, scroll bars, icons loading).
 *
 * The line only slides when the person actually uses the bar (a click or a key press on it). Every other move, such as a new page
 * opening or the layout settling, puts it in place at once, so it never wobbles by itself.
 */
const ACTIVE = '[aria-pressed=true],[aria-current=page],[aria-checked=true]';

export function startPivotTabs(): () => void {
  let frame = 0;
  const watched = new Set<Element>();
  const timers = new Map<HTMLElement, number>();
  const resizer =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => schedule());

  function measure() {
    frame = 0;
    const bars = [...document.querySelectorAll<HTMLElement>('.pivot-tabs')];
    if (resizer) {
      const current = new Set(bars.flatMap((bar) => [bar, ...bar.children]));
      for (const node of watched) {
        if (!current.has(node)) {
          resizer.unobserve(node);
          watched.delete(node);
        }
      }
      for (const node of current) {
        if (!watched.has(node)) {
          resizer.observe(node);
          watched.add(node);
        }
      }
    }
    const positions = bars.map((bar) => {
      const active = bar.querySelector<HTMLElement>(ACTIVE);
      const left = active?.offsetLeft ?? 0;
      const width = active?.offsetWidth ?? 0;
      const scroll =
        active && bar.scrollWidth > bar.clientWidth
          ? left < bar.scrollLeft
            ? Math.max(0, left - 4)
            : left + width > bar.scrollLeft + bar.clientWidth
              ? left + width - bar.clientWidth + 4
              : bar.scrollLeft
          : bar.scrollLeft;
      return { bar, x: active ? left + 'px' : '', width: active ? width + 'px' : '', scroll };
    });
    for (const { bar, x, width, scroll } of positions) {
      if (x && bar.style.getPropertyValue('--pivot-x') !== x) bar.style.setProperty('--pivot-x', x);
      if (width && bar.style.getPropertyValue('--pivot-w') !== width)
        bar.style.setProperty('--pivot-w', width);
      // The line is 100px wide and scaled to the tab, so moving it only changes a transform (no layout per frame).
      const scale = width ? String(parseFloat(width) / 100) : '';
      if (scale && bar.style.getPropertyValue('--pivot-s') !== scale)
        bar.style.setProperty('--pivot-s', scale);
      const visible = x ? '1' : '0';
      if (bar.style.getPropertyValue('--pivot-o') !== visible)
        bar.style.setProperty('--pivot-o', visible);
      if (bar.scrollLeft !== scroll) bar.scrollLeft = scroll;
    }
  }
  function schedule() {
    if (!frame) frame = window.requestAnimationFrame(measure);
  }
  /** Marks a bar as "being used", so the next move of its line is animated; the mark is dropped shortly after. */
  function used(event: Event) {
    const bar =
      event.target instanceof Element ? event.target.closest<HTMLElement>('.pivot-tabs') : null;
    if (!bar) return;
    const previous = timers.get(bar);
    if (previous !== undefined) window.clearTimeout(previous);
    bar.dataset.animate = '1';
    timers.set(
      bar,
      window.setTimeout(() => {
        delete bar.dataset.animate;
        timers.delete(bar);
      }, 400),
    );
  }

  const hasTabBar = (node: Node) =>
    node instanceof Element &&
    (node.matches('.pivot-tabs') || node.querySelector('.pivot-tabs') !== null);
  const observer = new MutationObserver((records) => {
    const relevant = records.some(
      (record) =>
        (record.target instanceof Element && record.target.closest('.pivot-tabs')) ||
        (record.type === 'childList' &&
          [...record.addedNodes, ...record.removedNodes].some(hasTabBar)),
    );
    if (relevant) schedule();
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['aria-pressed', 'aria-current', 'aria-checked'],
  });
  window.addEventListener('resize', schedule);
  document.addEventListener('pointerdown', used, true);
  document.addEventListener('keydown', used, true);
  schedule();
  return () => {
    observer.disconnect();
    resizer?.disconnect();
    window.removeEventListener('resize', schedule);
    document.removeEventListener('pointerdown', used, true);
    document.removeEventListener('keydown', used, true);
    if (frame) window.cancelAnimationFrame(frame);
    for (const [bar, timer] of timers) {
      window.clearTimeout(timer);
      delete bar.dataset.animate;
    }
    timers.clear();
  };
}
