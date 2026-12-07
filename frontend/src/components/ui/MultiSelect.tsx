import { Presence } from '../../motion/Presence';
import { MotionPopup } from '../../motion/MotionPopup';
import { useEffect, useId, useRef, useState } from 'react';
import { Checkmark12Filled as Check, ChevronDown16Filled as ChevronDown } from './appIcons';

type Option = { value: string; label: string; hint?: string };

/** A dropdown whose options are check boxes. Same trigger, popover and keyboard behaviour as {@link Select}. */
export function MultiSelect({
  id,
  label,
  values,
  options,
  onChange,
  disabled = false,
  empty = 'None selected',
  emptyOptions = 'Nothing to choose from',
}: {
  id?: string;
  label: string;
  values: readonly string[];
  options: ReadonlyArray<Option>;
  onChange: (values: string[]) => void;
  disabled?: boolean;
  empty?: string;
  emptyOptions?: string;
}) {
  const generated = useId();
  const listId = generated + '-options';
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [above, setAbove] = useState(false);
  const chosen = new Set(values);
  const picked = options.filter((option) => chosen.has(option.value));
  const summary =
    picked.length === 0
      ? options.length
        ? empty
        : emptyOptions
      : picked.length <= 2
        ? picked.map((option) => option.label).join(', ')
        : `${picked.length} selected`;

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  function show() {
    if (disabled || !options.length) return;
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) {
      const bounds = root.current
        ?.closest('[data-dialog-scroll], dialog, main')
        ?.getBoundingClientRect();
      const below = Math.max(
        0,
        Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight) - rect.bottom - 8,
      );
      const over = Math.max(0, rect.top - Math.max(0, bounds?.top ?? 0) - 8);
      setAbove(below < Math.min(options.length * 33 + 10, 212) && over > below);
    }
    setActive(0);
    setOpen(true);
  }
  function toggle(index: number) {
    const option = options[index];
    if (!option) return;
    onChange(
      chosen.has(option.value)
        ? values.filter((value) => value !== option.value)
        : [...values, option.value],
    );
  }
  return (
    <div
      ref={root}
      className="select-control multiselect"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        id={id}
        type="button"
        className="select-trigger"
        role="combobox"
        aria-label={label}
        aria-expanded={open && !disabled}
        aria-controls={listId}
        aria-haspopup="listbox"
        aria-activedescendant={open && !disabled ? listId + '-' + active : undefined}
        disabled={disabled}
        onClick={() => {
          if (open) setOpen(false);
          else show();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            return;
          }
          if (event.key === 'Tab') {
            setOpen(false);
            return;
          }
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (open) toggle(active);
            else show();
            return;
          }
          if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault();
            if (!open) {
              show();
              return;
            }
            setActive((index) =>
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? options.length - 1
                  : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) %
                    options.length,
            );
          }
        }}
      >
        <span className="select-value multiselect-value">
          {picked.length === 0 || picked.length > 2 ? (
            <span className={picked.length === 0 ? 'muted' : 'multiselect-chip'}>{summary}</span>
          ) : (
            picked.map((option) => (
              <span key={option.value} className="multiselect-chip">
                {option.label}
              </span>
            ))
          )}
        </span>
        <ChevronDown aria-hidden="true" />
      </button>
      <Presence>
        {open && !disabled && (
          <MotionPopup
            key="multiple"
            className="select-options multiselect-popup"
            data-above={above}
          >
            <div id={listId} role="listbox" aria-label={label} aria-multiselectable="true">
              {options.map((option, index) => {
                const on = chosen.has(option.value);
                return (
                  <div
                    key={option.value}
                    id={listId + '-' + index}
                    role="option"
                    aria-selected={on}
                    className="select-option multiselect-option"
                    data-active={active === index}
                    onPointerMove={() => setActive(index)}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      toggle(index);
                    }}
                  >
                    <span className="multiselect-box" data-checked={on} aria-hidden="true">
                      {on && <Check />}
                    </span>
                    <span className="select-option-label">
                      {option.label}
                      {option.hint && <small className="muted"> · {option.hint}</small>}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="multiselect-footer">
              <button
                type="button"
                className="multiselect-link"
                disabled={picked.length === options.length}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => onChange(options.map((option) => option.value))}
              >
                Select all
              </button>
              <button
                type="button"
                className="multiselect-link"
                disabled={picked.length === 0}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => onChange([])}
              >
                Clear
              </button>
            </div>
          </MotionPopup>
        )}
      </Presence>
    </div>
  );
}
