const baseThemes = {
  'microsoft-light': { label: 'Light', mode: 'light', background: '#ECECE9' },
  'microsoft-dark': { label: 'Dark', mode: 'dark', background: '#191919' },
} as const;

export const themeCatalog = {
  ...baseThemes,
  'blur-light': { mode: 'light', background: '#EEF3F1' },
  'blur-dark': { mode: 'dark', background: '#0B1112' },
} as const;
export type ThemeId = keyof typeof themeCatalog;
export type ThemePreference = keyof typeof baseThemes;
export type ColorMode = 'light' | 'dark';
export function isThemePreference(value: string): value is ThemePreference {
  return Object.hasOwn(baseThemes, value);
}
export const themeOptions = (Object.keys(baseThemes) as ThemePreference[]).map((value) => ({
  value,
  label: baseThemes[value].label,
}));

export function themeForMode(mode: ColorMode): ThemePreference {
  return mode === 'dark' ? 'microsoft-dark' : 'microsoft-light';
}
export function appearanceTheme(preference: ThemePreference, blur: boolean): ThemeId {
  return blur ? (preference === 'microsoft-dark' ? 'blur-dark' : 'blur-light') : preference;
}

export function retiredBlurReplacement(removed: string): ThemePreference | undefined {
  const match = /^blur-(?:(?:plain|blue|mono)-)?(light|dark)$/.exec(removed);
  return match ? themeForMode(match[1] === 'dark' ? 'dark' : 'light') : undefined;
}
const removedDarkThemes = new Set([
  'dark',
  'graphite',
  'obsidian',
  'midnight',
  'apple-dark',
  'beta-dark',
]);
export function replacementTheme(removed: string): ThemePreference {
  return (
    retiredBlurReplacement(removed) ??
    themeForMode(removedDarkThemes.has(removed) ? 'dark' : 'light')
  );
}

// The startup script reads these keys before the app renders.
export const THEME_STORAGE_KEY = 'kb.theme';
export const BLUR_STORAGE_KEY = 'kb.blur';
export const DEFAULT_BLUR_STRENGTH = 100;
export const BLUR_STRENGTH_MIN = 0;
export const BLUR_STRENGTH_MAX = 175;
export const BLUR_STRENGTH_KEYS = { light: 'kb.blur.light', dark: 'kb.blur.dark' } as const;

export function readBlurStrength(saved: string | null): number {
  if (saved === null || saved.trim() === '') return DEFAULT_BLUR_STRENGTH;
  const value = Number(saved);
  return Number.isInteger(value) && value >= BLUR_STRENGTH_MIN && value <= BLUR_STRENGTH_MAX
    ? value
    : DEFAULT_BLUR_STRENGTH;
}
