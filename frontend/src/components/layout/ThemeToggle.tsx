import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  Add20Regular,
  Blur20Regular,
  ChevronDown16Regular,
  Subtract20Regular,
  WeatherMoon20Filled,
  WeatherSunny20Filled,
} from '../ui/appIcons';
import { useTheme } from '../../app/ThemeProvider';
import { AppPopover, Button } from '../primitives';
import { themeCatalog } from '../../domain/themes';

const FONT_MIN = 12;
const FONT_MAX = 24;

/** A small icon-only menu beside the theme switch: blur on or off, and a text-size stepper; each control has a tooltip. */
function QuickAppearance() {
  const { blur, setBlur, appearance, setFontSize } = useTheme();
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({});
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const toggle = () => {
    const rect = trigger.current?.getBoundingClientRect();
    if (rect)
      setStyle({
        position: 'fixed',
        top: rect.bottom + 6,
        right: Math.max(8, window.innerWidth - rect.right),
      });
    setOpen((value) => !value);
  };
  const size = Math.round(appearance.fontSize);
  return (
    <>
      <Button
        ref={trigger}
        iconOnly
        variant="ghost"
        className="theme-quick-trigger"
        title="Quick appearance"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        <ChevronDown16Regular aria-hidden="true" />
      </Button>
      <AppPopover
        open={open}
        ref={panel}
        className="theme-quick-menu"
        role="menu"
        aria-label="Quick appearance"
        style={style}
      >
        <Button
          iconOnly
          variant="ghost"
          role="menuitemcheckbox"
          aria-checked={blur}
          title={blur ? 'Turn blur off' : 'Turn blur on'}
          onClick={() => setBlur(!blur)}
        >
          <Blur20Regular aria-hidden="true" />
        </Button>
        <span className="theme-quick-divider" aria-hidden="true" />
        <Button
          iconOnly
          variant="ghost"
          title="Smaller text"
          disabled={size <= FONT_MIN}
          onClick={() => setFontSize(Math.max(FONT_MIN, size - 1))}
        >
          <Subtract20Regular aria-hidden="true" />
        </Button>
        <output className="theme-quick-size" aria-label={'Text size ' + size + ' pixels'}>
          {size}
        </output>
        <Button
          iconOnly
          variant="ghost"
          title="Larger text"
          disabled={size >= FONT_MAX}
          onClick={() => setFontSize(Math.min(FONT_MAX, size + 1))}
        >
          <Add20Regular aria-hidden="true" />
        </Button>
      </AppPopover>
    </>
  );
}

export function ThemeToggle({ showError = false }: { showError?: boolean }) {
  const { preference, setPreference, error } = useTheme();
  const dark = themeCatalog[preference].mode === 'dark';
  return (
    <div className="theme-control">
      <Button
        iconOnly
        variant="ghost"
        className="theme-switch"
        aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
        onClick={() => setPreference(dark ? 'microsoft-light' : 'microsoft-dark')}
      >
        <span key={preference} className="theme-switch-icon">
          {dark ? (
            <WeatherMoon20Filled aria-hidden="true" />
          ) : (
            <WeatherSunny20Filled aria-hidden="true" />
          )}
        </span>
      </Button>
      <QuickAppearance />
      {showError && error && (
        <p className="theme-control-error" role="status">
          {error}
        </p>
      )}
    </div>
  );
}
