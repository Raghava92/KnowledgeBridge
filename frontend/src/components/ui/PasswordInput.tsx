import { useState } from 'react';
import type { ComponentPropsWithRef } from 'react';
import { Eye20Regular, EyeOff20Regular } from './appIcons';

/**
 * A password (or secret key) box with an eye button that shows or hides what was typed. It takes every prop of a plain
 * input, so it replaces `<input type="password">` one for one. With `masked={false}` it is an ordinary text box.
 * The text is hidden again when the box loses focus to somewhere outside it, so a revealed password is not left on screen.
 */
type PasswordInputProps = Omit<ComponentPropsWithRef<'input'>, 'type'> & { masked?: boolean };

export function PasswordInput({ masked = true, className = '', ...props }: PasswordInputProps) {
  const [shown, setShown] = useState(false);
  if (!masked) return <input {...props} className={className || undefined} type="text" />;
  const label = shown ? 'Hide password' : 'Show password';
  return (
    <span
      className="password-input"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setShown(false);
      }}
    >
      <input {...props} className={className || undefined} type={shown ? 'text' : 'password'} />
      <button
        type="button"
        className="password-reveal"
        aria-label={label}
        title={label}
        aria-pressed={shown}
        disabled={props.disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setShown((value) => !value)}
      >
        {shown ? <EyeOff20Regular aria-hidden="true" /> : <Eye20Regular aria-hidden="true" />}
      </button>
    </span>
  );
}
