import { IconSetContext } from '../components/ui/iconSet';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { loadFontFiles } from '../domain/fontLoader';
import { useSession } from '../features/auth/SessionProvider';
import {
  appearanceProfileSchema,
  defaultAppearance,
  defaultAppearanceProfile,
  fontCatalog,
  fontOptions,
  fontTypeSchema,
  fontSchema,
  migrateAppearanceProfile,
  spacingSizes,
  resetAppearanceSection,
} from '../domain/appearance';
import type {
  Appearance,
  AppearanceProfile,
  DefaultTheme,
  AppearanceSection,
} from '../domain/appearance';
import {
  BLUR_STORAGE_KEY,
  BLUR_STRENGTH_KEYS,
  DEFAULT_BLUR_STRENGTH,
  THEME_STORAGE_KEY,
  appearanceTheme,
  readBlurStrength,
  themeCatalog,
  themeForMode,
  isThemePreference,
  retiredBlurReplacement,
} from '../domain/themes';
import type { ColorMode, ThemeId, ThemePreference } from '../domain/themes';

export type SendKey = AppearanceProfile['sendKey'];
type BlurPreference = {
  blur: boolean;
  setBlur: (value: boolean) => void;
  blurStrength: Record<ColorMode, number>;
  setBlurStrength: (mode: ColorMode, value: number) => void;
};
type ThemeContinuity = {
  entryMode?: ThemeId | undefined;
  onModeChange?: ((mode: ThemeId) => void) | undefined;
};
type ThemeContextValue = BlurPreference & {
  preference: ThemePreference;
  defaultTheme: DefaultTheme;
  resolvedTheme: ThemeId;
  appearance: Appearance;
  error: string;
  setPreference: (value: ThemePreference) => void;
  setDefaultTheme: (value: DefaultTheme) => void;
  updateAppearance: <K extends keyof Appearance>(key: K, value: Appearance[K]) => void;
  setSpacing: (mode: Appearance['spacing'], pixels?: number) => void;
  setFontType: (value: Appearance['fontType']) => void;
  setTextSpacing: (value: 'standard' | 'relaxed') => void;
  setFontSize: (value: number) => void;
  resetAppearance: () => void;
  resetSection: (section: AppearanceSection) => void;
  sendKey: SendKey;
  setSendKey: (value: SendKey) => void;
};
const ThemeContext = createContext<ThemeContextValue | null>(null);
export function appearanceStorageKey(userId: string) {
  return 'knowledgebridge.appearance.v1.' + encodeURIComponent(userId);
}
function readProfile(key: string) {
  try {
    const stored = localStorage.getItem(key);
    if (!stored) {
      const last = localStorage.getItem(THEME_STORAGE_KEY);
      const theme =
        last && isThemePreference(last)
          ? last
          : // A first visit opens in light mode (with Blur, the browser default); the saved choice wins afterwards.
            ((last ? retiredBlurReplacement(last) : undefined) ?? themeForMode('light'));
      return { profile: { ...defaultAppearanceProfile, theme }, error: '' };
    }
    const raw: unknown = JSON.parse(stored);
    const parsed = appearanceProfileSchema.safeParse(migrateAppearanceProfile(raw));
    const migratedTheme =
      raw &&
      typeof raw === 'object' &&
      (('theme' in raw && typeof raw.theme === 'string' && !isThemePreference(raw.theme)) ||
        ('defaultTheme' in raw &&
          typeof raw.defaultTheme === 'string' &&
          raw.defaultTheme !== 'last-used' &&
          !isThemePreference(raw.defaultTheme)));
    if (!parsed.success)
      return {
        profile: defaultAppearanceProfile,
        error: 'Saved appearance was invalid. Choose your settings again.',
      };
    return {
      profile: {
        ...parsed.data,
        theme:
          parsed.data.defaultTheme === 'last-used' ? parsed.data.theme : parsed.data.defaultTheme,
      },
      error: migratedTheme ? 'A retired theme was updated. Your other preferences were kept.' : '',
    };
  } catch {
    return {
      profile: defaultAppearanceProfile,
      error: 'Device settings could not be read. Defaults are available for this session.',
    };
  }
}

function AccountTheme({
  userId,
  children,
  entryMode,
  onModeChange,
  blur: blurOverride,
  setBlur,
  blurStrength,
  setBlurStrength,
}: { userId: string; children: ReactNode } & ThemeContinuity &
  Omit<BlurPreference, 'blur'> & { blur: boolean | null }) {
  const key = appearanceStorageKey(userId);
  const [state, setState] = useState(() => {
    const saved = readProfile(key);
    // Carry visual mode through sign-in/out, without copying or rewriting account preferences.
    if (!entryMode) return saved;
    const mode = themeCatalog[entryMode].mode;
    if (themeCatalog[saved.profile.theme].mode === mode) return saved;
    return { ...saved, profile: { ...saved.profile, theme: themeForMode(mode) } };
  });
  const profileRef = useRef(state.profile);
  const { theme: preference, defaultTheme, appearance, sendKey } = state.profile;
  const blur = blurOverride ?? true;
  const resolvedTheme = appearanceTheme(preference, blur);
  const commit = useCallback(
    (change: (current: AppearanceProfile) => AppearanceProfile) => {
      const profile = appearanceProfileSchema.parse(change(profileRef.current));
      profileRef.current = profile;
      let error = '';
      try {
        localStorage.setItem(key, JSON.stringify(profile));
      } catch {
        error = 'Device storage is unavailable. These settings will last only for this session.';
      }
      setState({ profile, error });
    },
    [key],
  );
  useLayoutEffect(() => {
    const root = document.documentElement;
    // Colours change in one frame: without this, each control (the send button among them) fades to the new theme on
    // its own transition timing, so some parts lag behind the rest.
    root.dataset.themeSwitching = '';
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        delete root.dataset.themeSwitching;
      });
    });
    root.dataset.theme = resolvedTheme;
    root.dataset.colorMode = themeCatalog[resolvedTheme].mode;
    // Kept for public/theme-init.js, which applies it before the app starts on the next visit.
    try {
      localStorage.setItem(THEME_STORAGE_KEY, resolvedTheme);
    } catch {
      /* private mode: the system theme is used */
    }
    root.style.colorScheme = themeCatalog[resolvedTheme].mode;
    onModeChange?.(resolvedTheme);
    return () => {
      cancelAnimationFrame(frame);
      delete root.dataset.themeSwitching;
      delete root.dataset.theme;
      delete root.dataset.colorMode;
      root.style.removeProperty('color-scheme');
    };
  }, [resolvedTheme, onModeChange]);
  useEffect(() => {
    const root = document.documentElement;
    const spacing =
      appearance.spacing === 'custom' ? appearance.spacingPx : spacingSizes[appearance.spacing];
    root.style.fontSize = appearance.fontSize + 'px';
    root.style.fontFamily = fontCatalog[appearance.fontFamily].family;
    root.style.fontWeight = String(appearance.fontWeight);
    root.style.setProperty('--reading-line-height', String(appearance.lineHeight));
    root.style.setProperty('--letter-spacing', appearance.letterSpacing + 'em');
    root.style.setProperty('--weight-text', String(appearance.fontWeight));
    root.style.setProperty('--weight-label', String(Math.min(900, appearance.fontWeight + 100)));
    root.style.setProperty('--weight-heading', String(Math.min(900, appearance.fontWeight + 200)));
    root.style.setProperty('--element-space', spacing + 'px');
    root.style.setProperty('--icon-size', appearance.iconSize + 'px');
    root.style.setProperty('--icon-weight', String(appearance.iconWeight / 10));
    for (const [index, factor] of [
      [1, 1 / 3],
      [2, 2 / 3],
      [3, 1],
      [4, 4 / 3],
      [5, 5 / 3],
      [6, 2],
      [7, 8 / 3],
    ] as const)
      root.style.setProperty('--space-' + index, spacing * factor + 'px');
    root.dataset.contrast = appearance.highContrast ? 'high' : 'normal';
    root.dataset.density = appearance.spacing;
    root.dataset.readingSpacing = appearance.readingSpacing;
    return () => {
      for (const property of [
        'font-size',
        'font-family',
        'font-weight',
        '--reading-line-height',
        '--letter-spacing',
        '--weight-text',
        '--weight-label',
        '--weight-heading',
        '--element-space',
        '--icon-size',
        '--icon-weight',
        ...[1, 2, 3, 4, 5, 6, 7].map((index) => '--space-' + index),
      ])
        root.style.removeProperty(property);
      delete root.dataset.contrast;
      delete root.dataset.density;
      delete root.dataset.readingSpacing;
    };
  }, [appearance]);
  useEffect(() => {
    loadFontFiles(appearance.fontFamily);
  }, [appearance.fontFamily]);
  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      defaultTheme,
      resolvedTheme,
      appearance,
      error: state.error,
      sendKey,
      blur,
      setBlur,
      blurStrength,
      setBlurStrength,
      setPreference: (theme) => commit((current) => ({ ...current, theme })),
      setDefaultTheme: (next) =>
        commit((current) => ({
          ...current,
          defaultTheme: next,
          theme: next === 'last-used' ? current.theme : next,
        })),
      setSendKey: (next) => commit((current) => ({ ...current, sendKey: next })),
      updateAppearance: (field, next) =>
        commit((current) => ({
          ...current,
          appearance: {
            ...current.appearance,
            [field]: next,
            ...(field === 'fontFamily'
              ? { fontType: fontCatalog[fontSchema.parse(next)].type }
              : {}),
            ...(field === 'lineHeight' || field === 'letterSpacing'
              ? { readingSpacing: 'custom' as const }
              : {}),
          },
        })),
      setFontType: (next) =>
        commit((current) => {
          const type = fontTypeSchema.parse(next);
          const font = fontOptions.find((option) => option.type === type);
          if (!font) throw new Error('A registered font type requires a font.');
          const fontFamily =
            fontCatalog[current.appearance.fontFamily].type === type
              ? current.appearance.fontFamily
              : font.value;
          return { ...current, appearance: { ...current.appearance, fontType: type, fontFamily } };
        }),
      setTextSpacing: (readingSpacing) =>
        commit((current) => ({
          ...current,
          appearance: {
            ...current.appearance,
            readingSpacing,
            lineHeight: readingSpacing === 'relaxed' ? 1.85 : 1.6,
            letterSpacing: 0,
          },
        })),
      setFontSize: (fontSize) =>
        commit((current) => ({ ...current, appearance: { ...current.appearance, fontSize } })),
      setSpacing: (spacing, pixels) =>
        commit((current) => ({
          ...current,
          appearance: {
            ...current.appearance,
            spacing,
            ...(pixels !== undefined ? { spacingPx: pixels } : {}),
          },
        })),
      resetAppearance: () =>
        commit((current) => ({
          ...current,
          theme: 'microsoft-light',
          defaultTheme: 'last-used',
          appearance: defaultAppearance,
        })),
      resetSection: (section) => commit((current) => resetAppearanceSection(current, section)),
    }),
    [
      preference,
      defaultTheme,
      resolvedTheme,
      appearance,
      state.error,
      sendKey,
      commit,
      blur,
      setBlur,
      blurStrength,
      setBlurStrength,
    ],
  );
  const [alternativeIcons, setAlternativeIcons] =
    useState<React.ContextType<typeof IconSetContext>>(null);
  useEffect(() => {
    if (appearance.iconFamily !== 'phosphor') return;
    let cancelled = false;
    void import('../components/ui/phosphorIcons')
      .then(({ phosphorIcons }) => {
        if (!cancelled) setAlternativeIcons(phosphorIcons);
      })
      .catch(() => {
        if (!cancelled) setAlternativeIcons(null);
      });
    return () => {
      cancelled = true;
    };
  }, [appearance.iconFamily]);

  return (
    <ThemeContext.Provider value={value}>
      <IconSetContext.Provider
        value={appearance.iconFamily === 'phosphor' ? alternativeIcons : null}
      >
        {children}
      </IconSetContext.Provider>
    </ThemeContext.Provider>
  );
}
export function ThemeProvider({
  userId = 'guest',
  children,
  entryMode,
  onModeChange,
}: { userId?: string; children: ReactNode } & ThemeContinuity) {
  // Blur belongs to this browser. Signing in remounts account settings but keeps this preference.
  const [blur, updateBlur] = useState<boolean | null>(() => {
    try {
      const saved = localStorage.getItem(BLUR_STORAGE_KEY);
      if (saved !== null) return saved === 'true';
      return true;
    } catch {
      return true;
    }
  });
  const [blurStrength, updateBlurStrength] = useState<Record<ColorMode, number>>(() => {
    try {
      return {
        light: readBlurStrength(localStorage.getItem(BLUR_STRENGTH_KEYS.light)),
        dark: readBlurStrength(localStorage.getItem(BLUR_STRENGTH_KEYS.dark)),
      };
    } catch {
      return { light: DEFAULT_BLUR_STRENGTH, dark: DEFAULT_BLUR_STRENGTH };
    }
  });
  const setBlurStrength = useCallback((mode: ColorMode, value: number) => {
    const strength = readBlurStrength(String(value));
    updateBlurStrength((current) =>
      current[mode] === strength ? current : { ...current, [mode]: strength },
    );
    try {
      localStorage.setItem(BLUR_STRENGTH_KEYS[mode], String(strength));
    } catch {
      /* use the session preference */
    }
  }, []);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--light-blur-strength', String(blurStrength.light / 100));
    root.style.setProperty('--dark-blur-strength', String(blurStrength.dark / 100));
    return () => {
      root.style.removeProperty('--light-blur-strength');
      root.style.removeProperty('--dark-blur-strength');
    };
  }, [blurStrength]);
  const setBlur = useCallback((value: boolean) => {
    updateBlur(value);
    try {
      localStorage.setItem(BLUR_STORAGE_KEY, String(value));
    } catch {
      /* keep the effect for this session */
    }
  }, []);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.storageArea !== window.localStorage) return;
      if (event.key === BLUR_STORAGE_KEY)
        updateBlur(event.newValue === null ? null : event.newValue === 'true');
      const mode =
        event.key === BLUR_STRENGTH_KEYS.light
          ? 'light'
          : event.key === BLUR_STRENGTH_KEYS.dark
            ? 'dark'
            : null;
      if (mode)
        updateBlurStrength((current) => ({ ...current, [mode]: readBlurStrength(event.newValue) }));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  return (
    <AccountTheme
      key={userId}
      userId={userId}
      entryMode={entryMode}
      onModeChange={onModeChange}
      blur={blur}
      setBlur={setBlur}
      blurStrength={blurStrength}
      setBlurStrength={setBlurStrength}
    >
      {children}
    </AccountTheme>
  );
}
export function SessionThemeProvider({ children }: { children: ReactNode }) {
  const { user, loading } = useSession();
  const [entryMode, setEntryMode] = useState<ThemeId>();
  const rememberMode = useCallback(
    (mode: ThemeId) => {
      // An unresolved session must not override a returning account with guest defaults.
      if (!loading) setEntryMode(mode);
    },
    [loading],
  );
  return (
    <ThemeProvider userId={user?.id ?? 'guest'} entryMode={entryMode} onModeChange={rememberMode}>
      {children}
    </ThemeProvider>
  );
}
export function useTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used within ThemeProvider.');
  return value;
}
