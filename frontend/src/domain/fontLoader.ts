import type { FontId } from './appearance';

/**
 * Self-hosted fonts (SIL OFL 1.1: Fontsource packages plus the families in assets/fonts), loaded on demand: the default sans is bundled in main.tsx and every other
 * family is fetched from this app's own server only when it is chosen. No request goes to an outside font service.
 */
const loaders: Record<FontId, () => Promise<unknown>> = {
  system: () => import('@fontsource-variable/dm-sans/index.css'),
  inter: () => Promise.resolve(), // bundled in styles/fonts.css
  'plus-jakarta-sans': () => import('@fontsource-variable/plus-jakarta-sans/index.css'),
  figtree: () => import('@fontsource-variable/figtree/index.css'),
  'ibm-plex-sans': () => import('@fontsource-variable/ibm-plex-sans/index.css'),
  geist: () => import('@fontsource-variable/geist/index.css'),
  allo: () => import('../styles/fonts/allo.css'),
  'valley-sans': () => import('../styles/fonts/valley-sans.css'),
  'katagami-sans': () => import('../styles/fonts/katagami-sans.css'),
  'katagami-round': () => import('../styles/fonts/katagami-round.css'),
  'katagami-text': () => import('../styles/fonts/katagami-text.css'),
  'katagami-serif': () => import('../styles/fonts/katagami-serif.css'),
  'paper-mono': () => import('../styles/fonts/paper-mono.css'),
  'helix-mono': () => import('../styles/fonts/helix-mono.css'),
  'katagami-mono': () => import('../styles/fonts/katagami-mono.css'),
  'crimson-pro': () => import('@fontsource-variable/crimson-pro/index.css'),
  newsreader: () => import('@fontsource-variable/newsreader/index.css'),
  literata: () => import('@fontsource-variable/literata/index.css'),
  lora: () => import('@fontsource-variable/lora/index.css'),
  'ibm-plex-serif': () =>
    Promise.all([
      import('@fontsource/ibm-plex-serif/400.css'),
      import('@fontsource/ibm-plex-serif/500.css'),
      import('@fontsource/ibm-plex-serif/600.css'),
      import('@fontsource/ibm-plex-serif/700.css'),
    ]),
  inconsolata: () => import('@fontsource-variable/inconsolata/index.css'),
  'geist-mono': () => import('@fontsource-variable/geist-mono/index.css'),
  'fira-code': () => import('@fontsource-variable/fira-code/index.css'),
  'source-code-pro': () => import('@fontsource-variable/source-code-pro/index.css'),
  'ibm-plex-mono': () =>
    Promise.all([
      import('@fontsource/ibm-plex-mono/400.css'),
      import('@fontsource/ibm-plex-mono/500.css'),
      import('@fontsource/ibm-plex-mono/600.css'),
      import('@fontsource/ibm-plex-mono/700.css'),
    ]),
};

/** Where the last chosen font is kept, so it stays the default (also on the sign-in page) until it is changed again. */
export const FONT_STORAGE_KEY = 'kb.font';

/** Loads a font's files (once; the bundler caches each import) and remembers it as the default font. */
export function loadFontFiles(id: FontId): void {
  void loaders[id]().catch(() => undefined);
  try {
    localStorage.setItem(FONT_STORAGE_KEY, id);
  } catch {
    /* storage may be blocked; the font still applies */
  }
}
