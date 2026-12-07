import { useId, useRef } from 'react';
import type { RefObject } from 'react';
import { Dismiss16Regular, Search20Regular } from './appIcons';
import { Button } from './Button';

/**
 * The one search box used on every page: a search icon and the word "Search", nothing else on screen. The label is
 * still given to screen readers, so each box says what it searches when it is focused.
 */
export function SearchField({
  label,
  value,
  onChange,
  autoFocus,
  inputRef,
  placeholder = 'Search',
}: {
  autoFocus?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  placeholder?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const localInput = useRef<HTMLInputElement>(null);
  const input = inputRef ?? localInput;
  return (
    <div className="form-field search-field">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="search-field-control">
        <Search20Regular aria-hidden="true" />
        <input
          ref={input}
          id={id}
          type="search"
          data-dialog-focus={autoFocus || undefined}
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
        {value && (
          <Button
            iconOnly
            variant="ghost"
            className="search-clear"
            aria-label={'Clear ' + label.toLowerCase()}
            onClick={() => {
              onChange('');
              input.current?.focus({ preventScroll: true });
            }}
          >
            <Dismiss16Regular aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  );
}
