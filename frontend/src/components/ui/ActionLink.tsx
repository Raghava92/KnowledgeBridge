import { NavLink } from 'react-router-dom';
import type { NavLinkProps } from 'react-router-dom';
import { useTooltip } from './Tooltip';

type Props = Omit<NavLinkProps, 'className' | 'title'> & {
  title: string;
  className?: string;
  iconOnly?: boolean;
  disabled?: boolean;
  tooltip?: boolean;
};
export function ActionLink({
  title,
  className = '',
  iconOnly = true,
  disabled = false,
  tooltip = true,
  children,
  ...props
}: Props) {
  const hint = useTooltip(tooltip ? title : undefined);
  return (
    <>
      <NavLink
        {...props}
        className={'button button-ghost' + (iconOnly ? ' button-icon' : '') + ' ' + className}
        aria-label={props['aria-label'] ?? title}
        aria-disabled={disabled || undefined}
        aria-describedby={
          [props['aria-describedby'], hint.descriptionId].filter(Boolean).join(' ') || undefined
        }
        tabIndex={disabled ? -1 : props.tabIndex}
        data-tooltip={tooltip ? title : undefined}
        onPointerEnter={(event) => {
          if (!disabled) hint.show(event.currentTarget);
          props.onPointerEnter?.(event);
        }}
        onPointerLeave={(event) => {
          hint.leave();
          props.onPointerLeave?.(event);
        }}
        onFocus={(event) => {
          if (!disabled && event.currentTarget.matches(':focus-visible'))
            hint.show(event.currentTarget, true);
          props.onFocus?.(event);
        }}
        onBlur={(event) => {
          hint.hide();
          props.onBlur?.(event);
        }}
        onClick={(event) => {
          hint.hide();
          if (disabled) event.preventDefault();
          else props.onClick?.(event);
        }}
      >
        {children}
      </NavLink>
      {hint.tooltip}
    </>
  );
}
