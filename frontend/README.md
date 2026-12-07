# KnowledgeBridge frontend

React 19.3 / TypeScript 5.9 / Vite 6.4 frontend. Preserve the current design, local fonts/artwork, strict types and existing test coverage.

## Start on Windows, macOS or Linux

Install a supported Node.js version: 24.15+ within 24.x is the simple choice; 22.22.2+ within 22.x and 26+ are also declared supported.

From this folder, ordinary startup is:

```sh
npm run dev
```

For first setup, a changed lockfile or an interrupted install, stop the project's dev/test servers first, then run:

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173. Ctrl+C stops the server. No PowerShell script, Python or Java is required for this frontend. Install node_modules separately on each OS.

Windows EPERM unlink of esbuild.exe usually means its process is still running. Stop that project's Vite/test process, then rerun npm ci. A failed npm ci can remove Vite's launcher, explaining “vite is not recognized.” Do not kill every Node process, force permissions, delete the lockfile or run as Administrator as the first response.

Demo accounts: admin@knowledgebridge.example or user@knowledgebridge.example; password knowledgebridge.

## Checks

```sh
npm run typecheck
npm run build
npm run lint
npm test
npx playwright install chromium
npm run test:e2e
```

Run browser tests separately from builds/unit tests on limited laptops. Browser defaults use Chromium, one worker and bounded timeouts; Google Chrome is not required. Linux may need Playwright's browser system libraries. Use npm run preview after a production build for a local bundle preview.

## Integration boundary

App accepts an AppServices implementation; production entry currently uses createDemoServices. Use src/services/ServicesProvider.tsx and backendServices.ts to inspect existing typed/validated boundaries before implementing a real transport. Do not guess server DTOs or silently fall back to mocks on real errors.

Preserve user/admin navigation, source-aware history invalidation, atomic multi-file edits, retrieval locks, safe document rendering and MD/CSV/TXT/PDF/DOCX/JSON exports. Implement real accounts, permissions, persistence, GBrain and provider calls server-side. Provider credentials do not belong in browser environment variables or storage.

Keep source, tests, lockfile, licensed assets and notices. Do not commit dependencies, build outputs, local secrets or generated evidence. Current capabilities and plans are in ../docs/ROADMAP.md.

## Home page resources

The public home page header has two icons before Sign in: Documentation (the two guide PDFs in `public/project/`)
and GitHub. Set `sourceCodeUrl` in `src/domain/projectLinks.ts` to the published repository. The sample walkthrough
uses sample data and needs no account or model connection.
