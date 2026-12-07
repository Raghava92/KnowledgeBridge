import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { ArrowRight20Regular, ChevronDown16Regular, GridDots20Regular } from './appIcons';
import { Button } from './Button';
import { Presence } from '../../motion/Presence';
import { MotionPopup, MotionPortal } from '../../motion/MotionPopup';
import { placeFixed } from '../../motion/overlay';

/**
 * One command in the action hub; {@code danger} styles a destructive one (it still runs on a single selection) and a
 * {@code disabled} one is shown but cannot run, with {@code hint} saying why.
 */
export interface OverflowItem {
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
  onSelect: () => void;
}

/** Align to the trigger where possible and keep the dock in the viewport. */
function position(trigger: HTMLElement | null, menu?: HTMLElement | null): CSSProperties {
  const rect = trigger?.getBoundingClientRect();
  if (!rect) return {};
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0;
  const top = viewport?.offsetTop ?? 0;
  const width = viewport?.width ?? document.documentElement.clientWidth;
  const height = viewport?.height ?? document.documentElement.clientHeight;
  const menuWidth = menu?.offsetWidth ?? 0;
  const menuHeight = menu?.offsetHeight ?? 80;
  const below = top + height - rect.bottom - 8;
  const above = below < menuHeight + 6 && rect.top - top > below;
  const desiredTop = above ? rect.top - menuHeight - 6 : rect.bottom + 6;
  return {
    position: 'fixed',
    inset: 'auto',
    top: Math.max(top + 8, Math.min(desiredTop, top + height - menuHeight - 8)),
    left: Math.max(left + 8, Math.min(rect.right - menuWidth, left + width - menuWidth - 8)),
    maxHeight: Math.max(44, height - 16),
    maxWidth: Math.max(44, width - 16),
    transformOrigin: above ? 'bottom right' : 'top right',
  };
}

export function OverflowMenu({
  label = 'More actions',
  items,
  variant = 'secondary',
  disabled = false,
  text,
}: {
  label?: string;
  items: readonly OverflowItem[];
  variant?: 'secondary' | 'ghost';
  disabled?: boolean;
  /** A visible button label (with a chevron) instead of the icon-only grid button, for a menu such as "Upload knowledge". */
  text?: string;
}) {
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({});
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    if (open) setStyle(position(trigger.current, list.current));
  }, [open, items.length]);
  // Inside a blurred dialog a fixed menu is placed against the dialog, not the window; take that offset back out.
  useLayoutEffect(() => {
    const { top, left } = style;
    if (open && list.current && typeof top === 'number' && typeof left === 'number')
      placeFixed(list.current, top, left);
  }, [open, style]);
  useEffect(() => {
    if (!open) return undefined;
    list.current
      ?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
      ?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!root.current?.contains(target) && !list.current?.contains(target)) setOpen(false);
    };
    let frame = 0;
    const align = (event: Event) => {
      if (frame || (event.target instanceof Node && list.current?.contains(event.target))) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const anchor = trigger.current;
        if (!anchor) return;
        const rect = anchor.getBoundingClientRect();
        const viewport = window.visualViewport;
        const top = viewport?.offsetTop ?? 0;
        const bottom = top + (viewport?.height ?? document.documentElement.clientHeight);
        if (rect.bottom <= top || rect.top >= bottom) setOpen(false);
        else setStyle(position(anchor, list.current));
      });
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('scroll', align, true);
    window.addEventListener('resize', align);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('scroll', align, true);
      window.removeEventListener('resize', align);
    };
  }, [open]);
  const close = () => {
    setOpen(false);
    if (trigger.current) {
      trigger.current.dataset.quietFocus = 'true';
      trigger.current.focus({ preventScroll: true });
    }
  };
  // The hub is placed before it first draws, so it never appears at the page's end and scrolls it.
  const toggle = () => {
    if (!open) setStyle(position(trigger.current));
    setOpen((value) => !value);
  };
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const all = [
      ...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ??
        []),
    ];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const forward = event.key === 'ArrowDown' || event.key === 'ArrowRight';
    const back = event.key === 'ArrowUp' || event.key === 'ArrowLeft';
    const move = forward
      ? at + 1
      : back
        ? at - 1
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? all.length - 1
            : undefined;
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      close();
      return;
    }
    if (move === undefined || !all.length) return;
    event.preventDefault();
    all[(move + all.length) % all.length]?.focus();
  };
  const menu = (
    <MotionPopup
      key="actions"
      ref={list}
      id={id}
      className="overflow-menu-list action-hub"
      role="menu"
      aria-label={label}
      aria-orientation="vertical"
      style={style}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          tabIndex={-1}
          data-danger={item.danger || undefined}
          disabled={item.disabled}
          aria-description={item.disabled ? item.hint : undefined}
          onClick={() => {
            close();
            item.onSelect();
          }}
        >
          <span className="action-hub-icon" aria-hidden="true">
            {item.icon ?? <ArrowRight20Regular />}
          </span>
          <span className="action-hub-label">{item.label}</span>
        </button>
      ))}
    </MotionPopup>
  );
  return (
    <div className="overflow-menu" ref={root} onKeyDown={keys}>
      <Button
        ref={trigger}
        iconOnly={!text}
        variant={variant}
        title={text ? undefined : label}
        aria-label={text ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        aria-controls={open ? id : undefined}
        onClick={toggle}
        onKeyDown={(event) => {
          if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            toggle();
          }
        }}
      >
        {text ? (
          <>
            {text}
            <ChevronDown16Regular aria-hidden="true" />
          </>
        ) : (
          <GridDots20Regular aria-hidden="true" />
        )}
      </Button>
      <Presence>
        {open && (
          <MotionPortal
            key="actions"
            target={root.current?.closest('dialog[open]') ?? document.body}
          >
            {menu}
          </MotionPortal>
        )}
      </Presence>
    </div>
  );
}
