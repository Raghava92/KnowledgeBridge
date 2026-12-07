# Accessibility

Target: WCAG 2.1 level AA.

## Automated Audit

`frontend/e2e/accessibility.spec.ts` runs axe-core (`@axe-core/playwright`, rules tagged wcag2a, wcag2aa, wcag21a,
wcag21aa) over the sign-in page and 14 main pages (home, knowledge, collections, history, plugins, AI models, access,
usage, reviews, requests, privacy, settings, account, help) in both the light and the dark theme, signed in as the demo
administrator. Serious and critical findings fail the test; every finding is written to `test-results/**/axe-pages.json`.

```bash
cd frontend
npx playwright test e2e/accessibility.spec.ts                                # starts the dev server itself
KB_E2E_BASE_URL=http://localhost:5199 npx playwright test e2e/accessibility.spec.ts   # against a running demo
```

Result on 2026-12-05 (demo build): 0 findings of any severity on all 29 scans, after two fixes made by this audit:
- Generated model and plugin monograms (`frontend/src/domain/brands.ts`, `calm` palette) were darkened so white text
  reaches 4.5:1; a unit test keeps every palette colour at or above 4.5:1. Brand logos keep their own colours (WCAG
  1.4.3 exempts logotypes; the name is always written beside the mark).
- The setting sliders' buttons now include their visible value in their accessible name (WCAG 2.5.3 Label in Name), so
  speech-input users can say what they see.

Already in place before the audit: a skip link, landmarks, visible focus, keyboard-operable menus and dialogs with focus
return, `prefers-reduced-motion` and forced-colours support, and labelled form fields.

## Manual Review

Automated tools find roughly a third of real barriers. Still to do, with a person:
1. **Screen readers**: NVDA with Firefox and Chrome on Windows, VoiceOver with Safari on macOS and iOS. Ask a question,
   read the answer and its citations, upload a file, change a setting, approve an agent step.
2. **Keyboard only**: every page and dialog without a mouse; focus order, no traps, Escape closes, focus returns.
3. **Zoom and reflow**: 200 % text zoom and 400 % page zoom at 1280 px (no horizontal scrolling, nothing cut off).
4. **Live regions**: streaming answers, upload progress and toasts announced once, not word by word.
5. **Content**: plain-language error messages (`frontend/src/services/errors.ts`), alt text on uploaded images in
   answers, captions on recordings (transcripts are produced; check they are offered beside the player).
6. **Phones**: the mobile pass is not done yet (docs/ROADMAP.md).

Record each manual pass (date, tester, assistive technology and version, findings) with the release notes.

## New Pages

Add its path to `pages` in `frontend/e2e/accessibility.spec.ts`. Use the shared components in
`frontend/src/components/ui/` (they already handle focus, labels and roles) rather than new raw elements.
