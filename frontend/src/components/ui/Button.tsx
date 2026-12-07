import { Children } from 'react';
import { Delete20Regular } from './appIcons';
import type { ComponentPropsWithRef } from 'react';
import { useTooltip } from './Tooltip';

type ButtonProps = ComponentPropsWithRef<'button'> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  busy?: boolean;
  iconOnly?: boolean;
  tooltipOnFocus?: boolean;
};

export function Button({
  variant = 'primary',
  busy = false,
  iconOnly = false,
  tooltipOnFocus = true,
  disabled,
  className = '',
  children,
  title,
  style,
  type = 'button',
  ...props
}: ButtonProps) {
  // An open menu's trigger shows no tooltip: it would cover the menu it just opened.
  const expanded =
    Boolean(props['aria-haspopup']) &&
    (props['aria-expanded'] === true || props['aria-expanded'] === 'true');
  const hint = useTooltip(expanded ? undefined : title);
  // A button that shows its own text needs no tooltip; tooltips are for icons (and switches) that have no visible label.
  const labelled = Children.toArray(children).some(
    (child) => typeof child === 'string' && child.trim().length > 0,
  );
  const text = Children.toArray(children)
    .filter((child) => typeof child === 'string')
    .join(' ');
  const bare = Children.toArray(children).every((child) => typeof child === 'string');
  // Anything that moves or sends something to Trash carries the trash icon, so it is recognisable at a glance.
  const needsTrashIcon = bare && !iconOnly && /(^|\s)trash(\s|$)/i.test(text);
  const trash = Children.toArray(children).some(
    (child) => typeof child === 'string' && /^\s*trash\s*$/i.test(child),
  );
  return (
    <>
      <button
        {...props}
        style={style}
        // Press feedback is a compositor-only CSS scale (see motion-overlays.css); nothing moves on hover. The button keeps
        // the pointer, so a press that ends past its shrunken edge still clicks.
        onPointerDown={(event) => {
          // Synthetic or already-ended pointers cannot be captured; the press still works, it just is not held.
          try {
            if (event.button === 0) event.currentTarget.setPointerCapture?.(event.pointerId);
          } catch {
            /* not capturable */
          }
          props.onPointerDown?.(event);
        }}
        aria-label={props['aria-label'] ?? (iconOnly ? title : undefined)}
        aria-describedby={
          [props['aria-describedby'], hint.descriptionId].filter(Boolean).join(' ') || undefined
        }
        data-tooltip={title}
        onPointerEnter={(event) => {
          if (!disabled && !busy && !labelled) hint.show(event.currentTarget);
          props.onPointerEnter?.(event);
        }}
        onPointerLeave={(event) => {
          hint.leave();
          props.onPointerLeave?.(event);
        }}
        onFocus={(event) => {
          // Focus handed back by a menu that just closed is not a reason to show the tooltip.
          const quiet = event.currentTarget.dataset.quietFocus === 'true';
          delete event.currentTarget.dataset.quietFocus;
          if (
            tooltipOnFocus &&
            !quiet &&
            !disabled &&
            !busy &&
            !labelled &&
            event.currentTarget.matches(':focus-visible')
          )
            hint.show(event.currentTarget, true);
          props.onFocus?.(event);
        }}
        onBlur={(event) => {
          hint.hide();
          props.onBlur?.(event);
        }}
        onClick={(event) => {
          hint.hide();
          props.onClick?.(event);
        }}
        type={type}
        className={`button button-${variant}${iconOnly ? ' button-icon' : ''}${trash ? ' is-trash' : ''} ${className}`}
        disabled={disabled || busy}
        aria-busy={busy}
      >
        {needsTrashIcon && <Delete20Regular aria-hidden="true" />}
        {children}
      </button>
      {hint.tooltip}
    </>
  );
}
