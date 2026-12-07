import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from 'react';
import { Presence } from '../../motion/Presence';
import { MotionPopup, MotionPortal } from '../../motion/MotionPopup';
import {
  Calendar20Regular,
  ChevronLeft20Regular,
  ChevronRight20Regular,
  Clock20Regular,
} from './appIcons';
import { dateValue, findClock, findTypedDate } from '../../domain/reminderWhen';

const monthNames = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const pad = (value: number) => String(value).padStart(2, '0');

/** 2027-03-09 shown as 09-Mar-2027, the way dates are typed in a reminder. */
export function shownDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match
    ? match[3] + '-' + monthNames[Number(match[2]) - 1]!.slice(0, 3) + '-' + match[1]
    : '';
}
/** 17:05 shown as 5:05 PM. */
export function shownTime(value: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return '';
  const hour = Number(match[1]);
  return (hour % 12 || 12) + ':' + match[2] + ' ' + (hour >= 12 ? 'PM' : 'AM');
}

/** Opens next to a field, above everything (so no menu or card can clip it), closes on a click elsewhere or Escape. */
function Popover({
  anchor,
  open,
  onClose,
  label,
  children,
}: {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !anchor.current || !panel.current) {
      setPlace(null);
      return;
    }
    const field = anchor.current.getBoundingClientRect();
    const size = panel.current.getBoundingClientRect();
    const below = window.innerHeight - field.bottom;
    const top =
      below >= size.height + 12 || field.top < size.height + 12
        ? field.bottom + 6
        : field.top - size.height - 6;
    setPlace({
      left: Math.max(8, Math.min(field.left, window.innerWidth - size.width - 8)),
      top: Math.max(8, Math.min(top, window.innerHeight - size.height - 8)),
    });
  }, [open, anchor]);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event: Event) => {
      if (
        event.target instanceof Node &&
        !panel.current?.contains(event.target) &&
        !anchor.current?.contains(event.target)
      )
        onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open, onClose, anchor]);
  return (
    <Presence>
      {open && (
        <MotionPortal
          key="date-time"
          target={anchor.current?.closest('dialog[open]') ?? document.body}
        >
          <MotionPopup
            ref={panel}
            className="fluent-popover"
            data-fluent-popover
            role="dialog"
            aria-label={label}
            style={
              place
                ? { left: place.left, top: place.top }
                : { left: 0, top: 0, visibility: 'hidden' }
            }
          >
            {children}
          </MotionPopup>
        </MotionPortal>
      )}
    </Presence>
  );
}

function Calendar({
  value,
  min,
  max,
  onPick,
}: {
  value: string;
  min?: string | undefined;
  max?: string | undefined;
  onPick: (value: string) => void;
}) {
  const today = dateValue(new Date());
  const start = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, 1)
    : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const [month, setMonth] = useState(start);
  const [focus, setFocus] = useState(value || today);
  const grid = useRef<HTMLDivElement>(null);
  const days = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const offset = first.getDay();
    return Array.from(
      { length: 42 },
      (_, index) => new Date(month.getFullYear(), month.getMonth(), 1 - offset + index),
    );
  }, [month]);
  const disabled = (day: string) => Boolean((min && day < min) || (max && day > max));
  const move = (days_: number) => {
    const current = new Date(
      Number(focus.slice(0, 4)),
      Number(focus.slice(5, 7)) - 1,
      Number(focus.slice(8, 10)),
    );
    current.setDate(current.getDate() + days_);
    setFocus(dateValue(current));
    setMonth(new Date(current.getFullYear(), current.getMonth(), 1));
    window.requestAnimationFrame(() =>
      grid.current
        ?.querySelector<HTMLButtonElement>('[data-day="' + dateValue(current) + '"]')
        ?.focus(),
    );
  };
  const key = (event: ReactKeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      move(step);
    }
  };
  return (
    <div className="fp-calendar">
      <div className="fp-head">
        <button
          type="button"
          className="fp-nav"
          aria-label="Previous month"
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
        >
          <ChevronLeft20Regular aria-hidden="true" />
        </button>
        <strong aria-live="polite">
          {monthNames[month.getMonth()]} {month.getFullYear()}
        </strong>
        <button
          type="button"
          className="fp-nav"
          aria-label="Next month"
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
        >
          <ChevronRight20Regular aria-hidden="true" />
        </button>
      </div>
      <div className="fp-week" aria-hidden="true">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      <div
        ref={grid}
        className="fp-days"
        data-empty={!value || undefined}
        role="group"
        aria-label={monthNames[month.getMonth()] + ' ' + month.getFullYear()}
        onKeyDown={key}
      >
        {days.map((day) => {
          const text = dateValue(day);
          const outside = day.getMonth() !== month.getMonth();
          return (
            <button
              key={text}
              type="button"
              data-day={text}
              className="fp-day"
              data-outside={outside || undefined}
              data-today={text === today || undefined}
              aria-pressed={text === value}
              aria-label={
                day.getDate() + ' ' + monthNames[day.getMonth()] + ' ' + day.getFullYear()
              }
              disabled={disabled(text)}
              tabIndex={text === focus ? 0 : -1}
              onClick={() => onPick(text)}
            >
              {day.getDate()}
            </button>
          );
        })}
      </div>
      <div className="fp-foot">
        <button
          type="button"
          className="fp-link"
          disabled={disabled(today)}
          onClick={() => onPick(today)}
        >
          Today
        </button>
      </div>
    </div>
  );
}

/** A date: type it (09-mar-2027, 03/09/2027, 2027-03-09) or pick it from a calendar. `value` is yyyy-mm-dd or empty. */
export function DateField({
  label = 'Date',
  placeholder = '09-Mar-2027',
  value,
  onChange,
  min,
  max,
}: {
  label?: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  min?: string | undefined;
  max?: string | undefined;
}) {
  const [draft, setDraft] = useState(shownDate(value));
  const [open, setOpen] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    setDraft(shownDate(value));
  }, [value]);
  const read = (text: string) => {
    const found = findTypedDate(text);
    return found ? found.year + '-' + pad(found.month) + '-' + pad(found.day) : null;
  };
  return (
    <div ref={holder} className="fp-field" data-open={open || undefined}>
      <input
        id={id}
        aria-label={label}
        inputMode="text"
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={draft}
        aria-invalid={draft !== '' && read(draft) === null ? true : undefined}
        onChange={(event) => {
          setDraft(event.target.value);
          const next = read(event.target.value);
          if (next) onChange(next);
        }}
        onBlur={() => setDraft(shownDate(value))}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      />
      <button
        type="button"
        className="fp-open"
        aria-label={'Open calendar for ' + label.toLowerCase()}
        aria-expanded={open}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((current) => !current)}
      >
        <Calendar20Regular aria-hidden="true" />
      </button>
      <Popover anchor={holder} open={open} onClose={() => setOpen(false)} label="Calendar">
        <Calendar
          value={value}
          min={min}
          max={max}
          onPick={(next) => {
            onChange(next);
            setOpen(false);
          }}
        />
      </Popover>
    </div>
  );
}

/** A time of day: type it (5 PM, 5:15 pm, 5.15 AM, 17:30) or pick it. `value` is hh:mm (24 hours) or empty. */
export function TimeField({
  label = 'Time',
  value,
  onChange,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState(shownTime(value));
  const [open, setOpen] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setDraft(shownTime(value));
  }, [value]);
  const read = (text: string): string | null => {
    const clock = findClock(text) ?? findClock('at ' + text.trim());
    return clock ? pad(clock.hour) + ':' + pad(clock.minute) : null;
  };
  const hour24 = /^\d{2}:\d{2}$/.test(value) ? Number(value.slice(0, 2)) : 9;
  const minute = /^\d{2}:\d{2}$/.test(value) ? Number(value.slice(3, 5)) : 0;
  const pm = hour24 >= 12;
  const hour12 = hour24 % 12 || 12;
  const set = (h12: number, m: number, isPm: boolean) =>
    onChange(pad((h12 % 12) + (isPm ? 12 : 0)) + ':' + pad(m));
  const minutes = useMemo(
    () =>
      [...new Set([...Array.from({ length: 12 }, (_, index) => index * 5), minute])].sort(
        (a, b) => a - b,
      ),
    [minute],
  );
  const lists = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open)
      window.requestAnimationFrame(() =>
        lists.current
          ?.querySelectorAll('[aria-selected=true]')
          .forEach((node) => (node as HTMLElement).scrollIntoView?.({ block: 'center' })),
      );
  }, [open]);
  return (
    <div ref={holder} className="fp-field fp-time" data-open={open || undefined}>
      <input
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        placeholder="9:00 AM"
        value={draft}
        aria-invalid={draft !== '' && read(draft) === null ? true : undefined}
        onChange={(event) => {
          setDraft(event.target.value);
          const next = read(event.target.value);
          if (next) onChange(next);
        }}
        onBlur={() => setDraft(shownTime(value))}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
          }
        }}
      />
      <button
        type="button"
        className="fp-open"
        aria-label={'Open clock for ' + label.toLowerCase()}
        aria-expanded={open}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((current) => !current)}
      >
        <Clock20Regular aria-hidden="true" />
      </button>
      <Popover anchor={holder} open={open} onClose={() => setOpen(false)} label="Clock">
        <div ref={lists} className="fp-times">
          <div className="fp-col" role="listbox" aria-label="Hour">
            {Array.from({ length: 12 }, (_, index) => index + 1).map((h) => (
              <button
                key={h}
                type="button"
                role="option"
                aria-selected={h === hour12}
                onClick={() => set(h, minute, pm)}
              >
                {h}
              </button>
            ))}
          </div>
          <div className="fp-col" role="listbox" aria-label="Minute">
            {minutes.map((m) => (
              <button
                key={m}
                type="button"
                role="option"
                aria-selected={m === minute}
                onClick={() => set(hour12, m, pm)}
              >
                {pad(m)}
              </button>
            ))}
          </div>
          <div className="fp-col fp-ampm" role="listbox" aria-label="AM or PM">
            {['AM', 'PM'].map((part) => (
              <button
                key={part}
                type="button"
                role="option"
                aria-selected={(part === 'PM') === pm}
                onClick={() => set(hour12, minute, part === 'PM')}
              >
                {part}
              </button>
            ))}
          </div>
        </div>
        <div className="fp-foot">
          <button type="button" className="fp-link" onClick={() => setOpen(false)}>
            Done
          </button>
        </div>
      </Popover>
    </div>
  );
}
