import { z } from 'zod';
import { isThemePreference, replacementTheme, retiredBlurReplacement } from './themes';
import type { ThemePreference } from './themes';

export const fontTypeOptions = [
  { value: 'sans', label: 'Sans serif' },
  { value: 'serif', label: 'Serif' },
  { value: 'mono', label: 'Monospace' },
] as const;
export const fontTypeSchema = z.enum(['sans', 'serif', 'mono']);
export const fontCatalog = {
  // Self-hosted Fontsource families (SIL OFL 1.1), loaded on demand by fontLoader.ts.
  system: {
    label: 'DM Sans',
    type: 'sans',
    family: "'DM Sans Variable', 'DM Sans', system-ui, sans-serif",
  },
  inter: { label: 'Inter', type: 'sans', family: "'Inter Variable', system-ui, sans-serif" },
  'plus-jakarta-sans': {
    label: 'Plus Jakarta Sans',
    type: 'sans',
    family: "'Plus Jakarta Sans Variable', system-ui, sans-serif",
  },
  figtree: { label: 'Figtree', type: 'sans', family: "'Figtree Variable', system-ui, sans-serif" },
  'ibm-plex-sans': {
    label: 'IBM Plex Sans',
    type: 'sans',
    family: "'IBM Plex Sans Variable', system-ui, sans-serif",
  },
  geist: { label: 'Geist', type: 'sans', family: "'Geist Variable', system-ui, sans-serif" },
  allo: { label: 'Allo', type: 'sans', family: "'KB Allo', system-ui, sans-serif" },
  'valley-sans': {
    label: 'Valley Sans',
    type: 'sans',
    family: "'KB Valley Sans', system-ui, sans-serif",
  },
  'katagami-sans': {
    label: 'Katagami Sans',
    type: 'sans',
    family: "'KB Katagami Sans', system-ui, sans-serif",
  },
  'katagami-round': {
    label: 'Katagami Round',
    type: 'sans',
    family: "'KB Katagami Round', system-ui, sans-serif",
  },
  'katagami-text': {
    label: 'Katagami Text',
    type: 'sans',
    family: "'KB Katagami Text', system-ui, sans-serif",
  },
  'crimson-pro': {
    label: 'Crimson Pro',
    type: 'serif',
    family: "'Crimson Pro Variable', Georgia, serif",
  },
  newsreader: {
    label: 'Newsreader',
    type: 'serif',
    family: "'Newsreader Variable', Georgia, serif",
  },
  literata: { label: 'Literata', type: 'serif', family: "'Literata Variable', Georgia, serif" },
  lora: { label: 'Lora', type: 'serif', family: "'Lora Variable', Georgia, serif" },
  'ibm-plex-serif': {
    label: 'IBM Plex Serif',
    type: 'serif',
    family: "'IBM Plex Serif', Georgia, serif",
  },
  'katagami-serif': {
    label: 'Katagami Serif',
    type: 'serif',
    family: "'KB Katagami Serif', Georgia, serif",
  },
  inconsolata: {
    label: 'Inconsolata',
    type: 'mono',
    family: "'Inconsolata Variable', ui-monospace, monospace",
  },
  'geist-mono': {
    label: 'Geist Mono',
    type: 'mono',
    family: "'Geist Mono Variable', ui-monospace, monospace",
  },
  'fira-code': {
    label: 'Fira Code',
    type: 'mono',
    family: "'Fira Code Variable', ui-monospace, monospace",
  },
  'source-code-pro': {
    label: 'Source Code Pro',
    type: 'mono',
    family: "'Source Code Pro Variable', ui-monospace, monospace",
  },
  'ibm-plex-mono': {
    label: 'IBM Plex Mono',
    type: 'mono',
    family: "'IBM Plex Mono', ui-monospace, monospace",
  },
  'paper-mono': {
    label: 'Paper Mono',
    type: 'mono',
    family: "'KB Paper Mono', ui-monospace, monospace",
  },
  'helix-mono': {
    label: 'Helix Mono',
    type: 'mono',
    family: "'KB Helix Mono', ui-monospace, monospace",
  },
  'katagami-mono': {
    label: 'Katagami Mono',
    type: 'mono',
    family: "'KB Katagami Mono', ui-monospace, monospace",
  },
} as const;
export type FontId = keyof typeof fontCatalog;
export const fontSchema = z.custom<FontId>(
  (value) => typeof value === 'string' && Object.hasOwn(fontCatalog, value),
);
/** The last font chosen on this device (kept by fontLoader.ts), or Inter. */
function savedFont(): FontId {
  try {
    const saved = localStorage.getItem('kb.font');
    if (saved && Object.hasOwn(fontCatalog, saved)) return saved as FontId;
  } catch {
    /* storage may be blocked */
  }
  return 'inter';
}
export const fontOptions = (Object.keys(fontCatalog) as FontId[]).map((value) => ({
  value,
  label: fontCatalog[value].label,
  type: fontCatalog[value].type,
}));
export const spacingSizes = { concise: 8, normal: 12, spacious: 16 } as const;
export const appearanceSchema = z.object({
  iconFamily: z.enum(['fluent', 'phosphor']).default('phosphor'),
  /** 3 since Phosphor became the default; an older profile moves to Phosphor once, and a later choice of Fluent stays. */
  iconFamilyVersion: z.number().int().default(3),
  iconSize: z.number().int().min(16).max(28).default(22),
  iconWeight: z.number().int().min(0).max(12).default(0),
  fontSize: z.number().finite().positive().default(16),
  fontFamily: fontSchema.default(savedFont()),
  fontType: fontTypeSchema.default('sans'),
  fontWeight: z.number().int().min(100).max(900).default(400),
  highContrast: z.boolean().default(false),
  readingSpacing: z.enum(['standard', 'relaxed', 'custom']).default('standard'),
  lineHeight: z.number().finite().min(1).max(2.4).default(1.6),
  letterSpacing: z.number().finite().min(0).max(0.12).default(0),
  spacing: z.enum(['concise', 'normal', 'spacious', 'custom']).default('normal'),
  spacingPx: z.number().int().min(4).max(32).default(12),
});
const themeSchema = z.custom<ThemePreference>(
  (value) => typeof value === 'string' && isThemePreference(value),
);
export const appearanceProfileSchema = z.object({
  theme: themeSchema.default('microsoft-light'),
  defaultTheme: z.union([z.literal('last-used'), themeSchema]).default('last-used'),
  sendKey: z.enum(['enter', 'ctrl-enter']).default('enter'),
  // prefault: a missing appearance is parsed as {}, so every field takes its own default.
  appearance: appearanceSchema.prefault({}),
});
export type Appearance = z.infer<typeof appearanceSchema>;
export type AppearanceProfile = z.infer<typeof appearanceProfileSchema>;
export type DefaultTheme = AppearanceProfile['defaultTheme'];
export const defaultAppearance = appearanceSchema.parse({});
export const defaultAppearanceProfile = appearanceProfileSchema.parse({});
export type AppearanceSection = 'theme' | 'typography' | 'layout';
export function resetAppearanceSection(
  profile: AppearanceProfile,
  section: AppearanceSection,
): AppearanceProfile {
  const defaults = defaultAppearance;
  if (section === 'theme')
    return {
      ...profile,
      theme: defaultAppearanceProfile.theme,
      defaultTheme: defaultAppearanceProfile.defaultTheme,
      appearance: { ...profile.appearance, highContrast: defaults.highContrast },
    };
  if (section === 'typography')
    return {
      ...profile,
      appearance: {
        ...profile.appearance,
        fontSize: defaults.fontSize,
        fontFamily: defaults.fontFamily,
        fontType: defaults.fontType,
        fontWeight: defaults.fontWeight,
      },
    };
  return {
    ...profile,
    appearance: {
      ...profile.appearance,
      iconFamily: defaults.iconFamily,
      iconSize: defaults.iconSize,
      iconWeight: defaults.iconWeight,
      spacing: defaults.spacing,
      spacingPx: defaults.spacingPx,
      readingSpacing: defaults.readingSpacing,
      lineHeight: defaults.lineHeight,
      letterSpacing: defaults.letterSpacing,
    },
  };
}
const legacyFonts = {
  humanist: 'trebuchet',
  classic: 'verdana',
  reading: 'arial',
  serif: 'georgia',
  mono: 'consolas',
} as const;
export function migrateAppearanceProfile(input: unknown): unknown {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
  const profile = { ...input } as Record<string, unknown>;
  if (typeof profile.theme === 'string' && !isThemePreference(profile.theme))
    profile.theme = replacementTheme(profile.theme);
  if (
    typeof profile.defaultTheme === 'string' &&
    profile.defaultTheme !== 'last-used' &&
    !isThemePreference(profile.defaultTheme)
  ) {
    profile.defaultTheme = retiredBlurReplacement(profile.defaultTheme) ?? 'last-used';
  }
  if (
    profile.appearance &&
    typeof profile.appearance === 'object' &&
    !Array.isArray(profile.appearance)
  ) {
    const appearance = { ...profile.appearance } as Record<string, unknown>;
    if (!('spacing' in appearance) && typeof appearance.compact === 'boolean')
      appearance.spacing = appearance.compact ? 'concise' : 'normal';
    if (
      typeof appearance.fontFamily === 'string' &&
      Object.hasOwn(legacyFonts, appearance.fontFamily)
    )
      appearance.fontFamily = legacyFonts[appearance.fontFamily as keyof typeof legacyFonts];
    const previousSerif = ['georgia', 'cambria', 'times', 'palatino', 'garamond'];
    const previousMono = ['consolas', 'cascadia', 'courier'];
    if (
      typeof appearance.fontFamily === 'string' &&
      !Object.hasOwn(fontCatalog, appearance.fontFamily)
    )
      appearance.fontFamily = [...previousSerif, 'source-serif'].includes(appearance.fontFamily)
        ? 'literata'
        : [...previousMono, 'jetbrains-mono'].includes(appearance.fontFamily)
          ? 'geist-mono'
          : 'plus-jakarta-sans';
    const font = fontSchema.safeParse(appearance.fontFamily);
    if (font.success) appearance.fontType = fontCatalog[font.data].type;
    if (!('lineHeight' in appearance))
      appearance.lineHeight = appearance.readingSpacing === 'relaxed' ? 1.85 : 1.6;
    if (appearance.iconFamilyVersion !== 3) {
      appearance.iconFamily = 'phosphor';
      appearance.iconFamilyVersion = 3;
    }
    profile.appearance = appearance;
  }
  return profile;
}
