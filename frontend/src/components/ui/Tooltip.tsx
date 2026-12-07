import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export function useTooltip(label: string | undefined) {
  const id = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const bubble = useRef<HTMLSpanElement>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const clear = () => {
    clearTimeout(timer.current);
  };
  const hide = () => {
    clear();
    setAnchor(null);
  };
  const show = (element: HTMLElement, immediate = false) => {
    if (!label) return;
    clear();
    const reveal = () => {
      if (!element.isConnected) return;
      element.ownerDocument.dispatchEvent(
        new CustomEvent('knowledgebridge:tooltip-open', { detail: id }),
      );
      setAnchor(element);
    };
    if (immediate) reveal();
    else timer.current = setTimeout(reveal, 280);
  };
  // The short bridge lets the pointer reach the tooltip; another trigger dismisses it immediately.
  const leave = () => {
    if (!label) return;
    clear();
    timer.current = setTimeout(() => setAnchor(null), 80);
  };
  useEffect(() => {
    if (!anchor) return;
    const doc = anchor.ownerDocument;
    const view = doc.defaultView;
    const dismiss = () => setAnchor(null);
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    const transfer = (event: Event) => {
      if (event instanceof CustomEvent && event.detail !== id) {
        clearTimeout(timer.current);
        dismiss();
      }
    };
    doc.addEventListener('knowledgebridge:tooltip-open', transfer);
    view?.addEventListener('scroll', dismiss, true);
    view?.addEventListener('resize', dismiss);
    doc.addEventListener('keydown', escape);
    return () => {
      view?.removeEventListener('scroll', dismiss, true);
      view?.removeEventListener('resize', dismiss);
      doc.removeEventListener('keydown', escape);
      doc.removeEventListener('knowledgebridge:tooltip-open', transfer);
    };
  }, [anchor, id]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const view = anchor?.ownerDocument.defaultView;
  const dialog = anchor?.closest('dialog');
  useLayoutEffect(() => {
    const tip = bubble.current;
    if (!anchor || !view || !tip) return;
    const rect = anchor.getBoundingClientRect();
    const bounds = dialog?.getBoundingClientRect();
    const leftEdge = Math.max(0, bounds?.left ?? 0) + 8;
    const rightEdge = Math.min(view.innerWidth, bounds?.right ?? view.innerWidth) - 8;
    const topEdge = Math.max(0, bounds?.top ?? 0) + 8;
    const bottomEdge = Math.min(view.innerHeight, bounds?.bottom ?? view.innerHeight) - 8;
    tip.style.maxWidth = Math.max(1, Math.min(240, rightEdge - leftEdge)) + 'px';
    const size = tip.getBoundingClientRect();
    const besideNavigation =
      !dialog && Boolean(anchor.closest('.sidebar')) && rect.right + 8 + size.width <= rightEdge;
    const preferredLeft = besideNavigation
      ? rect.right + 8
      : rect.left + rect.width / 2 - size.width / 2;
    const left = Math.max(leftEdge, Math.min(preferredLeft, rightEdge - size.width));
    const preferredTop = besideNavigation
      ? rect.top + (rect.height - size.height) / 2
      : rect.bottom + 8 + size.height <= bottomEdge
        ? rect.bottom + 8
        : rect.top - size.height - 8;
    const top = Math.max(topEdge, Math.min(preferredTop, bottomEdge - size.height));
    tip.style.left =
      left - (bounds?.left ?? 0) + (dialog?.scrollLeft ?? 0) - (dialog?.clientLeft ?? 0) + 'px';
    tip.style.top =
      top - (bounds?.top ?? 0) + (dialog?.scrollTop ?? 0) - (dialog?.clientTop ?? 0) + 'px';
    tip.style.visibility = 'visible';
  });
  const tooltip =
    label && anchor && view
      ? createPortal(
          <span
            ref={bubble}
            id={id}
            role="tooltip"
            className="app-tooltip"
            style={{ position: dialog ? 'absolute' : 'fixed' }}
            onPointerEnter={clear}
            onPointerLeave={leave}
          >
            {label}
          </span>,
          dialog ?? anchor.ownerDocument.body,
        )
      : null;
  return { show, hide, leave, tooltip, descriptionId: tooltip ? id : undefined };
}
