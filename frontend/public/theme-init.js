/* global document, localStorage */
// Keep this in sync with src/domain/themes.ts. Apply both preferences before the first paint.
(function applyTheme() {
  let saved;
  let blur;
  const strength = { light: 100, dark: 100 };
  try {
    saved = localStorage.getItem('kb.theme');
    blur = localStorage.getItem('kb.blur');
    for (const mode of ['light', 'dark']) {
      const stored = localStorage.getItem('kb.blur.' + mode);
      if (stored === null || stored.trim() === '') continue;
      const value = Number(stored);
      if (Number.isInteger(value) && value >= 0 && value <= 175) strength[mode] = value;
    }
  } catch { /* use the system scheme when storage is unavailable */ }
  const previousBlur = /^blur-(?:(?:plain|blue|mono)-)?(light|dark)$/.exec(saved ?? '');
  // A first visit (nothing saved) opens in light Blur; afterwards the saved choice wins.
  const mode = previousBlur?.[1] ?? (saved === 'microsoft-dark' ? 'dark' : 'light');
  const useBlur = blur !== 'false';
  document.documentElement.dataset.theme = (useBlur ? 'blur-' : 'microsoft-') + mode;
  document.documentElement.dataset.colorMode = mode;
  document.documentElement.style.colorScheme = mode;
  for (const name of ['light', 'dark']) {
    document.documentElement.style.setProperty('--' + name + '-blur-strength', String(strength[name] / 100));
  }
})();
