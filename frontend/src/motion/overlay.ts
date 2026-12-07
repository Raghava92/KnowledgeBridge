/**
 * Timing shared by every overlay. Dialogs and search panels grow in over 180 ms and out over EXIT_MS (see the overlay
 * section of styles/surfaces.css); menus and dropdowns glide in over 150 ms and fade out over POPUP_EXIT_MS.
 */
export const EXIT_MS = 140;
/** How long a menu or dropdown takes to fade out when it closes. */
export const POPUP_EXIT_MS = 110;

/** False with reduced motion, or in an environment without CSS transitions on the top layer (such as tests). */
export function exitPlays(): boolean {
  if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false;
  if (!CSS.supports('transition-behavior', 'allow-discrete')) return false;
  if (typeof Element.prototype.getAnimations !== 'function') return false;
  return !(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
}

/** The box a fixed element is positioned against: the nearest ancestor with a transform, filter, blur or containment. */
function containingBox(element: HTMLElement): { x: number; y: number } {
  for (
    let node = element.parentElement;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const style = getComputedStyle(node);
    const traps =
      style.transform !== 'none' ||
      style.filter !== 'none' ||
      style.backdropFilter !== 'none' ||
      style.perspective !== 'none' ||
      /paint|layout|strict|content/.test(style.contain) ||
      /transform|filter/.test(style.willChange);
    if (traps) {
      const rect = node.getBoundingClientRect();
      return { x: rect.left + node.clientLeft, y: rect.top + node.clientTop };
    }
  }
  return { x: 0, y: 0 };
}

/**
 * Pins a fixed-position element at window coordinates. Inside a dialog with a blur, a fixed element is placed against
 * the dialog instead of the window, so that box's offset is taken back out.
 */
export function placeFixed(element: HTMLElement, top: number, left: number): void {
  const box = containingBox(element);
  element.style.position = 'fixed';
  element.style.inset = 'auto';
  element.style.margin = '0';
  element.style.top = top - box.y + 'px';
  element.style.left = left - box.x + 'px';
}
