import { useEffect } from 'react';

const modifiers = new Set(['Control', 'Alt', 'Meta', 'Shift', 'OS', 'AltGraph']);

/**
 * Holding Ctrl, Alt, Win or Shift makes the browser treat the page as keyboard-driven and draw a focus ring on whatever is
 * focused. That ring is noise when the key is only a modifier, so it is hidden while a modifier is down and until the next
 * real key (Tab, arrows and so on) or the next mouse press.
 */
export function FocusModality() {
  useEffect(() => {
    const root = document.documentElement;
    const down = (event: KeyboardEvent) => {
      if (modifiers.has(event.key)) root.dataset.modkey = 'true';
      else delete root.dataset.modkey;
    };
    const up = (event: KeyboardEvent) => {
      if (modifiers.has(event.key)) delete root.dataset.modkey;
    };
    const clear = () => {
      delete root.dataset.modkey;
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', clear);
    window.addEventListener('pointerdown', clear, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', clear);
      window.removeEventListener('pointerdown', clear, true);
      clear();
    };
  }, []);
  return null;
}
