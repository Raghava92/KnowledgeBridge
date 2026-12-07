import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ComponentPropsWithRef, KeyboardEvent, ReactNode, RefObject } from 'react';
import {
  Checkmark16Filled as Check,
  ChevronDown16Filled as ChevronDown,
  Search16Regular,
} from './appIcons';
import { matchesSearch } from '../../domain/search';
import { Presence } from '../../motion/Presence';
import { MotionPopup } from '../../motion/MotionPopup';
import { placeFixed } from '../../motion/overlay';

/** One choice. `short`, when given, is what the closed control shows (such as "+44" for a country); the list shows `label`. */
type Option = { value: string; label: string; icon?: ReactNode; short?: string };
type Placement = { above: boolean; alignEnd: boolean; maxHeight: number };

/** Where the menu opens: below the trigger unless there is more room above, and right-aligned near the window's edge. */
function placement(
  trigger: HTMLElement | null,
  root: HTMLElement | null,
  count: number,
  compact: boolean,
): Placement {
  const rect = trigger?.getBoundingClientRect();
  // Tall enough that a short list (up to about seven options) never scrolls.
  const limit = 280;
  if (!rect) return { above: false, alignEnd: false, maxHeight: limit };
  // Inside a dialog the menu is placed against the window (see useWindowPlacement), so only the window bounds it.
  const bounds = root?.closest('dialog')
    ? undefined
    : root?.closest('main')?.getBoundingClientRect();
  const below = Math.max(
    0,
    Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight) - rect.bottom - 8,
  );
  const over = Math.max(0, rect.top - Math.max(0, bounds?.top ?? 0) - 8);
  const rowHeight = window.matchMedia('(pointer: coarse)').matches ? 44 : 30;
  const above = below < Math.min(count * (rowHeight + 3) + 10, limit) && over > below;
  return {
    above,
    alignEnd: rect.left + Math.max(rect.width, compact ? 180 : 168) > window.innerWidth - 16,
    maxHeight: Math.min(limit, above ? over : below),
  };
}

/** Keeps the highlighted option in view while the highlight moves or the list is filtered. */
function useActiveInView(root: RefObject<HTMLDivElement | null>, open: boolean, deps: unknown[]) {
  useEffect(() => {
    if (!open) return;
    const list = root.current?.querySelector<HTMLElement>('[role="listbox"] .motion-popup-content');
    const option = list?.querySelector<HTMLElement>('[data-active="true"]');
    if (!list || !option) return;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
    }
  }, [open, root, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * In a dialog, a scrolling column would cut an open menu off, so the menu is pinned to the trigger in window
 * coordinates instead (placeFixed allows for a blurred dialog being the box a fixed element is placed against).
 */
function useWindowPlacement(
  root: RefObject<HTMLDivElement | null>,
  trigger: RefObject<HTMLButtonElement | null>,
  open: boolean,
  place: Placement,
) {
  useLayoutEffect(() => {
    const list = root.current?.querySelector<HTMLElement>(':scope > [role="listbox"]');
    const anchor = trigger.current;
    if (!open || !list || !anchor || !root.current?.closest('dialog')) return undefined;
    const pin = () => {
      const rect = anchor.getBoundingClientRect();
      list.style.width = 'max-content';
      list.style.minWidth = rect.width + 'px';
      const top = place.above ? rect.top - list.offsetHeight - 6 : rect.bottom + 6;
      const left = place.alignEnd ? rect.right - list.offsetWidth : rect.left;
      placeFixed(list, top, Math.max(8, Math.min(left, window.innerWidth - list.offsetWidth - 8)));
    };
    pin();
    let frame = 0;
    const follow = (event: Event) => {
      if (frame || (event.target instanceof Node && list.contains(event.target))) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        pin();
      });
    };
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
    };
  }, [root, trigger, open, place]);
}

/** The options, with the chosen one ticked and the highlighted one marked; "No matches" when a search hides them all. */
function OptionList({
  listId,
  label,
  options,
  value,
  active,
  className,
  extra,
  onActive,
  onChoose,
  onPointer,
}: {
  listId: string;
  label: string;
  options: ReadonlyArray<Option>;
  value: string;
  active: number;
  className: string;
  extra?: Record<string, unknown>;
  onActive: (index: number) => void;
  onChoose: (index: number) => void;
  onPointer: () => void;
}) {
  return (
    <MotionPopup id={listId} role="listbox" aria-label={label} className={className} {...extra}>
      {options.length === 0 && (
        <div className="select-empty" role="presentation">
          No matches
        </div>
      )}
      {options.map((option, index) => (
        <div
          key={option.value}
          id={listId + '-' + index}
          role="option"
          aria-selected={value === option.value}
          className="select-option"
          data-active={active === index}
          onPointerMove={() => onActive(index)}
          onPointerDown={(event) => {
            event.preventDefault();
            onPointer();
          }}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onChoose(index);
          }}
        >
          {option.icon && (
            <span className="select-icon" aria-hidden="true">
              {option.icon}
            </span>
          )}
          <span className="select-option-label">{option.label}</span>
          {value === option.value && <Check aria-hidden="true" />}
        </div>
      ))}
    </MotionPopup>
  );
}

/**
 * A Fluent dropdown. Arrow keys, Home, End and typing move the highlight; Enter or a click chooses. When it opens, the
 * trigger itself turns into a search box that filters the options as you type, with the same word matching as every
 * search box in the app. Pass {@code searchable={false}} for a short fixed menu, such as the chat box's tone.
 */
export function Select({
  id,
  label,
  value,
  options,
  onChange,
  disabled = false,
  describedBy,
  compact = false,
  searchable: searchableProp,
}: {
  id?: string;
  label: string;
  value: string;
  options: ReadonlyArray<Option>;
  onChange: (value: string) => void;
  disabled?: boolean;
  describedBy?: string;
  compact?: boolean;
  searchable?: boolean;
}) {
  const listId = useId() + '-options';
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // Only long lists can be searched; a short one is a plain menu.
  const searchable = searchableProp ?? options.length > 8;
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<Placement>({ above: false, alignEnd: false, maxHeight: 212 });
  const [filter, setFilter] = useState('');
  const prefix = useRef({ text: '', time: 0 });
  const withSearch = searchable ?? true;
  const refocus = useRef(false);
  const shown = useMemo(
    () =>
      withSearch && filter.trim()
        ? options.filter((option) => matchesSearch(option.label, filter))
        : options,
    [options, filter, withSearch],
  );
  const selected = options.findIndex((option) => option.value === value);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  useEffect(() => {
    if (open && withSearch) search.current?.focus({ preventScroll: true });
    if (!open && refocus.current) {
      refocus.current = false;
      trigger.current?.focus({ preventScroll: true });
    }
  }, [open, withSearch]);
  useActiveInView(root, open, [active, shown]);
  useWindowPlacement(root, trigger, open && !disabled, place);
  function show() {
    if (disabled || !options.length) return;
    setPlace(placement(trigger.current, root.current, options.length, compact));
    setFilter('');
    setActive(Math.max(0, selected));
    setOpen(true);
  }
  function choose(index: number) {
    const option = shown[index];
    if (!option) return;
    onChange(option.value);
    refocus.current = true;
    setOpen(false);
  }
  /** Arrow keys, Home, End, Enter and Escape, from the trigger or the search box. True when the key was handled. */
  function navigate(event: KeyboardEvent<HTMLElement>): boolean {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      refocus.current = true;
      setOpen(false);
      return true;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (open) choose(active);
      else show();
      return true;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return false;
    event.preventDefault();
    if (!open) {
      show();
      return true;
    }
    const count = Math.max(1, shown.length);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    setActive((index) =>
      event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : (index + step + count) % count,
    );
    return true;
  }
  /** Typing on the closed trigger: opens the search with that letter, or jumps to the first option that starts with it. */
  function typeAhead(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
    if (withSearch) {
      event.preventDefault();
      show();
      setFilter(event.key);
      return;
    }
    const now = Date.now();
    prefix.current = {
      text: (now - prefix.current.time < 700 ? prefix.current.text : '') + event.key.toLowerCase(),
      time: now,
    };
    const index = options.findIndex((option) =>
      option.label.toLowerCase().startsWith(prefix.current.text),
    );
    if (index >= 0) {
      event.preventDefault();
      if (!open) show();
      setActive(index);
    }
  }
  const pointer = () => {
    if (trigger.current) trigger.current.dataset.focusOrigin = 'pointer';
  };
  const placed = {
    'data-above': place.above,
    'data-align-end': place.alignEnd,
    'data-spring': open && !disabled ? 'enter' : 'exit',
    inert: !open || disabled,
    'aria-hidden': !open || disabled || undefined,
    style: { maxHeight: place.maxHeight },
  };
  const list = (
    <OptionList
      key="options"
      listId={listId}
      label={label}
      options={shown}
      value={value}
      active={active}
      onActive={setActive}
      onChoose={choose}
      onPointer={pointer}
      className="select-options"
      extra={placed}
    />
  );
  const searching = open && !disabled && withSearch;
  const triggerProps: ComponentPropsWithRef<'button'> = {
    ref: trigger,
    id,
    type: 'button',
    role: 'combobox',
    'aria-label': label,
    'aria-expanded': open && !disabled,
    'aria-controls': listId,
    'aria-haspopup': 'listbox',
    'aria-describedby': describedBy,
    'aria-activedescendant':
      open && !disabled && !withSearch && shown[active] ? listId + '-' + active : undefined,
    disabled,
    onPointerDown: (event) => {
      event.currentTarget.dataset.focusOrigin = 'pointer';
    },
    onClick: () => {
      if (open) setOpen(false);
      else show();
    },
    onKeyDown: (event) => {
      delete event.currentTarget.dataset.focusOrigin;
      if (event.key === 'Tab') {
        setOpen(false);
        return;
      }
      if (event.key === ' ') {
        event.preventDefault();
        if (open) choose(active);
        else show();
        return;
      }
      if (!navigate(event)) typeAhead(event);
    },
  };
  return (
    <div
      ref={root}
      className={
        'select-control' + (compact ? ' select-compact' : '') + (searching ? ' is-searching' : '')
      }
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
          if (trigger.current) delete trigger.current.dataset.focusOrigin;
        }
      }}
    >
      <button
        {...triggerProps}
        className="select-trigger"
        title={open ? undefined : options[selected]?.label}
      >
        <span className="select-value">
          {options[selected]?.icon && (
            <span className="select-icon" aria-hidden="true">
              {options[selected]?.icon}
            </span>
          )}
          <span>{options[selected]?.short ?? options[selected]?.label ?? 'Choose an option'}</span>
        </span>
        <ChevronDown aria-hidden="true" />
      </button>
      {searching && (
        <label className="select-search">
          <Search16Regular aria-hidden="true" />
          <input
            ref={search}
            type="search"
            aria-label={'Search ' + label.toLowerCase()}
            placeholder={options[selected]?.label ?? 'Search'}
            value={filter}
            autoComplete="off"
            aria-controls={listId}
            aria-activedescendant={shown[active] ? listId + '-' + active : undefined}
            onChange={(event) => {
              setFilter(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Tab') {
                setOpen(false);
                return;
              }
              navigate(event);
            }}
          />
          <ChevronDown aria-hidden="true" />
        </label>
      )}
      <Presence>{open && !disabled && list}</Presence>
    </div>
  );
}
