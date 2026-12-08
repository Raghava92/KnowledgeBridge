# KnowledgeBridge Extension Guide

This guide is for the team that takes KnowledgeBridge over: where each part plugs in, what to change to swap it, and what to
keep in mind when running more than one server. Paths are relative to the repository root.

## Adoption Without Code

| Your own... | Where it goes | How |
| --- | --- | --- |
| Settings and secrets | Environment variables (`backend/config/local.properties.example` lists every one) | Never in code or Git; `backend/config/local.properties` is ignored by Git. |
| Encryption key | `KB_SECRET_KEY`, or your vault through `KeyProvider` (below) | Rotate later with the steps in docs/operations.md. |
| First administrator | `KB_SETUP_TOKEN`, then the setup page | Demo accounts are off outside development. |
| Single sign-on | **Access** › **Single sign-on** (Google, Microsoft, Okta) | Paste each provider's client id and secret; people then choose it on the sign-in page. |
| Email and SMS codes | SMTP and Twilio settings | Without them, codes are printed in the server log (development only). |
| AI models and API keys | **AI models** page | Any OpenAI-compatible API, Anthropic, Gemini or Ollama; keys are stored encrypted and tested before use. |
| Plugins | **Plugins** page › **Add plugin** | A ready template or your own API and MCP server; each person can also connect their own account to an MCP plugin. |
| Teams and Slack | **Plugins** › **Channels** | Your own Teams and Slack app registrations. |
| Apps and AI tools | **Plugins** › **Developers** | Personal access tokens for the REST API, the SDKs and the MCP server. |
| People and groups | **Access** page | Groups decide which knowledge each person can read. |

## Application Structure

| Layer | Where | What it does |
| --- | --- | --- |
| Web app | `frontend/` (React 19, Vite, TypeScript) | All screens. Talks only to the backend's `/api`. `src/services/` holds one service per area; `src/services/springTransports.ts` is the only file that knows URLs. |
| Backend | `backend/` (Spring Boot 4.2, Spring Framework 7, Jackson 3, Java 21) | Sign-in, permissions, knowledge, answers, plugins, models, audit. Packages under `backend/src/main/java/com/knowledgebridge/` match the features. |
| Database | PostgreSQL (Flyway migrations in `backend/src/main/resources/db/migration/`) | People, groups, documents, settings, audit, chats, encrypted credentials. |
| Search index | GBrain over MCP (`backend/.../gbrain/`) | One search source per access group; answers only ever search the groups the person may read. |
| AI models | Any OpenAI-compatible API, Anthropic, Gemini, Ollama (`backend/.../ai/`) | Added and priced on the AI models page; keys are encrypted. |

## Extension Points

### Security and Identity
- **Key storage**: `secret/KeyProvider.java`. The built-in `EnvironmentKeyProvider` reads `KB_SECRET_KEY`, or the output of
  `KB_SECRET_KEY_COMMAND` (`secret/KeyCommand.java`): ready recipes for Windows DPAPI (scripts in `deploy/keys/`),
  HashiCorp Vault, AWS KMS, Azure Key Vault and Google Secret Manager are in `deploy/keys/README.md`. For a key that must
  never leave an HSM, implement `KeyProvider` (return a 256-bit AES key per key id) as a Spring bean marked `@Primary`.
  `SecretCipher` and every caller stay as they are; key rotation keeps working (`secret/SecretRewrap.java`, see
  docs/operations.md).
- **Signed audit export**: `ops/AuditExport.java` and `ops/AuditExportController.java`
  (`GET /api/admin/audit/export?from=…&to=…`, ISO instants, JSON Lines; `GET /api/admin/audit/signing-key`). Every line is
  hash-chained (SHA-256 over the previous hash and the entry text) and the file ends with an Ed25519 signature over the
  period, count and last hash. Auditors verify offline with `node tools/audit/verify-audit-export.mjs file.jsonl <public key>`.
  The private key is made on first use and stored only encrypted by `SecretCipher`; to sign in an HSM or key service,
  replace `AuditExport.keys()` and `sign()` and keep the file format. Tests: `AuditExportIT` (tampering, removal, wrong key).
- **Disk encryption check**: `ops/DiskEncryption.java`, shown as `diskEncryption` in `GET /api/admin/health` (Access ›
  System). Reads BitLocker (Windows, no administrator rights needed), a dm-crypt/LUKS layer (Linux) or FileVault (macOS)
  for the uploads volume, and says "unknown" rather than guessing. Cloud volume encryption is invisible from inside the
  machine: record it with `KB_DISK_ENCRYPTION_DECLARED`. The PostgreSQL volume must be checked on its own server.
- **Password hashing**: `auth/PasswordHashing.java` (Argon2id, bcrypt still verified and upgraded at sign-in). Change the
  parameters there; stored hashes carry their algorithm, so old and new hashes coexist.
- **Single sign-on**: `auth/SingleSignOn.java` (OpenID Connect with PKCE for Google, Microsoft and Okta). Another OIDC
  provider is one more entry in its provider table plus its authorize, token and keys addresses.
- **Your own identity system**: sign-in ends in `auth/SessionStarter.java#start`. A company that signs people in elsewhere
  (SAML gateway, reverse proxy with headers) adds one controller that verifies its proof and calls `start`.
- **SCIM provisioning (port, not built)**: a `scim` package with `/scim/v2/Users` and `/scim/v2/Groups` (RFC 7643/7644),
  authenticated by a dedicated bearer token stored like personal access tokens (`mcp/ApiTokens`). Map Users to
  `users` (create, deactivate instead of delete, so audit history stays) and Groups to access-group membership through
  `access/AccessService`. Test with the Okta and Microsoft Entra SCIM validators.
- **Single sign-on, end to end**: the ID-token checks (issuer, audience, nonce, verified email, Microsoft directory) are
  unit-tested in `auth/SingleSignOnTest`; a live run needs the company's own Google and Microsoft app registrations (redirect `https://<host>/api/security/sso/<provider>/callback`). Check: first
  sign-in creates or links the account by verified email, a disabled account is refused, sign-out ends the session.
- **Email and SMS codes**: `auth/CodeDelivery.java` (SMTP and Twilio). Replace its two senders to use another provider.
- **First administrator, demo accounts, sign-up**: `auth/StartController.java`, `auth/DevSeed.java`,
  `access/AccessDomains.java`.
- **Production safety checks**: `ops/ProductionGuard.java` refuses to start with unsafe settings. Add a check there for any
  new setting that must never be on in production.

### AI models
- **New provider protocol**: implement `ai/LlmClient.java` and route it in `ai/LlmRouter.java` (`SUPPORTED_PROTOCOLS`).
  Anything OpenAI-compatible (vLLM, LM Studio, Azure OpenAI, Together, Groq) works already through
  `ai/OpenAiCompatibleClient.java` without code.
- **Which hosts a model may call**: `ai/EgressPolicy.java` and `ai/EndpointGuard.java` (https and public addresses only;
  local runtimes only from `KB_LOCAL_MODEL_HOSTS`).
- **Prices and cost**: `models/PricingService.java`, `ai/Cost.java`.
- **Health and automatic fallback**: `models/ModelHealth.java` keeps each model's recent successes and failures
  (`GET /api/admin/models/health`, shown as a tag on the AI models page). When the chosen model fails,
  `query/AnswerService` asks `ModelService.fallbackAfter` for the next enabled model in the administrator's order, answers
  with it and records which model answered. A shared health store (for several servers) replaces `ModelHealth`'s map.
- **Spending limits per group**: `budgets/GroupBudgets.java`, `budgets/BudgetAdminController.java`
  (`/api/admin/budgets`, Access › Groups › Spending limit). A group over its monthly limit gets HTTP 429
  `group-budget-reached` before any model is called. Limits are in the currency of the model prices.
- **Think mode** ("Deep thinking" in the composer): the `deep` flag on the question request
  (`query/AnswerService.answer`) runs, in order: (1) the question as asked plus a split into sub-questions, each searched
  with several wordings and wider than usual; (2) passage grading (only passages that help are kept, or the search
  widens); (3) the research loop in `query/DeepResearch` - one structured call maps every sub-question to the passages
  (E1, E2, ...) that answer it, writes follow-up searches for the parts nothing answers, names passages that disagree and
  writes a reasoning outline; missing parts are searched again (up to 2 extra rounds of 3 searches, new passages graded,
  at most 8 added); (4) the answer is written with that plan as `<research_notes>` placed after the evidence and marked as
  "not evidence", so it organizes the answer but every claim still needs an exact quote; (5) the answer is checked claim
  by claim (`quality/AnswerJudge`) and rewritten, or the unsupported sentences are cut. Every step appears in the answer's
  thinking panel (`thinking`) as it happens: the coverage map, each reasoning step, disagreements and what the sources
  do not cover. The model's raw hidden reasoning is never shown or stored. Slower, more model calls, never cached.
  Port: provider-native reasoning (`reasoning.effort` on OpenRouter, `thinking` on Anthropic, `reasoning_effort` on
  OpenAI reasoning models) can be added per model in `ai/OpenAiCompatibleClient` and `ai/AnthropicClient` behind a model
  setting; it is not sent by default because a provider that rejects the field fails the whole call.
- **Private embeddings (EmbeddingGemma 2)**: not built. Search embeddings belong to GBrain, which today uses a hosted
  embedding model with a fixed 1536-dimension index. Two ports: (a) point GBrain's embedding setting at a local
  OpenAI-compatible embedding server (for example Text Embeddings Inference serving `google/embeddinggemma-2`) and rebuild
  the index with Re-index; or (b) a local dense retriever: a small Python service that stores vectors in PostgreSQL
  (pgvector) and is fused with GBrain results.
  Measure with `tools/retrieval-eval` before and after either.
- **Add model presets**: AI models › **Add model** opens a gallery of providers (OpenAI, Anthropic, Gemini, OpenRouter,
  Hugging Face, Ollama, a local server) next to **New model**. A preset chooses the provider, hosting and connection
  format; the display name, model ID and service base URL start empty, with no example text, for the administrator to
  enter from the provider, and the base URL is always editable. The model is tested on save and, when no default is set yet, becomes the default
  for answers, query rewriting, source checks and re-ranking. Presets live in `frontend/src/domain/modelPresets.ts` (one
  entry each: name, protocol, example endpoint and model ID, where to get a key); the gallery is
  `frontend/src/features/models/ModelStartDialog.tsx`.

### Plugins
- **Without code**: on the Plugins page an administrator adds a plugin from a ready template (Jira, Confluence pages,
  Asana, WordPress, SharePoint lists, Hugging Face datasets and papers, Kaggle datasets, and MCP servers such as
  Atlassian, Notion, Linear, GitHub or the Hugging Face Hub) or
  from scratch: an API (a JSON list read into Knowledge; `integrations/RestConnectors.java`) and/or an MCP server
  (tools the assistant can call; `mcp/McpServers.java`). Templates live in `frontend/src/domain/pluginPresets.ts`.
- **Personal accounts on MCP plugins**: each person may link their own token (Plugins › a plugin's **Connect my account**).
  It is tried on the server, stored encrypted per person (`mcp_account_tokens`, migration V55) and used for that person's
  tool calls instead of the workspace key. A question tagged with such a plugin asks its read-only search tool live
  (`query/PluginEvidence.java`), because an MCP plugin syncs nothing. Services that only allow browser sign-in (OAuth for
  MCP, for example Notion's hosted server) need an OAuth flow added in `McpServers.linkAccount`; the workspace key works meanwhile.
- **Sign-in apps for built-in plugins, without a restart**: Plugins › a built-in plugin › **Set up sign-in** stores the
  company's own OAuth app (client ID, client secret and, for Microsoft, the directory) for Microsoft 365 (Teams, Outlook,
  OneDrive), Google Workspace (Drive, Gmail), GitHub, Slack and Atlassian (Confluence). The secret is encrypted with the
  application key (`secret/SecretCipher`, rewrapped on key rotation by `secret/SecretRewrap`) and never returned.
  Code: `integrations/OAuthAppSettings.java` (storage and checks), `integrations/PluginAppController.java`
  (`GET/PUT/DELETE /api/admin/plugin-apps[/{vendor}]`, administrators only, audited) and `integrations/OAuthApps.java`, which
  prefers a stored app over the `KB_*_CLIENT_ID` / `KB_*_CLIENT_SECRET` server settings. The dialog is
  `frontend/src/features/integrations/SignInAppDialog.tsx`; it lists the redirect addresses to register with the provider.
- **A built-in plugin with its own sign-in** (like OneDrive): implement `integrations/SourceFetcher.java`, register its OAuth
  application in `integrations/OAuthApps.java`, name it in `IntegrationService.NAMES` and `ConnectorController`, allow the
  provider id in a migration (see `V53__onedrive_plugin.sql`) and in `frontend/src/services/integrationService.ts`.
  `integrations/OneDriveFetcher.java` is a complete, small example.
- **Jira and Confluence** (built in, one Atlassian sign-in): `integrations/JiraFetcher.java` (a source is a project key;
  issues with their summary, description and comments through the enhanced JQL search) and
  `integrations/ConfluenceFetcher.java` (pages), both finding the person's sites through
  `integrations/AtlassianSites.java`. Scopes: `KB_JIRA_SCOPES`, `KB_ATLASSIAN_SCOPES`.
- **Ports not built yet** (each is one `SourceFetcher` plus the steps in the bullet above; OneDrive is the model):
  - *Notion files*: OAuth with a public Notion integration; its token exchange uses HTTP Basic client authentication, so
    `OAuthApps` needs a Basic-auth option. List with `POST /v1/search`, read pages with `/v1/blocks/{id}/children`.
  - *SharePoint document libraries*: same Microsoft app as OneDrive; list `GET /sites/{site-id}/drives` and reuse
    `OneDriveFetcher`'s drive-item walk with `/drives/{drive-id}/root/delta`. Needs the `Sites.Read.All` scope.
  - *Zoom, Box, Dropbox and S3 recordings*: list recordings or files, then hand each download to
    `media/MediaService.transcribeRemote(fileName, download)`, the path Drive and OneDrive recordings already take.
    S3 needs no OAuth: an access-point URL and a role, read with the AWS SDK.
  - *OpenAPI import*: read an OpenAPI 3 document, offer each GET operation that returns a JSON list as a
    `RestConnectors` connector (URL, item path, title and text fields), and each operation as an MCP-style tool with its
    JSON schema. The REST connector model already holds everything except the import screen.
- **File types**: `ingest/ParserRegistry.java` maps file types to `ingest/DocumentParser` implementations; OCR engines
  implement `ingest/Ocr.Engine`.
- **Speech engine**: `tools/media/transcribe.py` (`KB_MEDIA_WORKER`), started by `media/MediaService`. Any engine that
  writes the same JSON (segments with start, end, text) can replace it. A run with the real engine and speed and accuracy
  figures (real-time factor, word error rate on a labelled sample) has not been recorded yet.
- **The Plugins page** (`frontend/src/features/integrations/`): each tab is built from the shared pieces in
  `pluginLayout.tsx` (`PluginSection`, `PluginRows`, `PluginRow`, `StateChip`, `CopyValue`, `CodeSample`), so a new
  section looks like the others. Channels (`ChannelsPanel.tsx`), Connectors (`ConnectorsPanel.tsx`, with
  `RestConnectors.tsx` and `McpServers.tsx`) and Developers (`DevelopersPanel.tsx`, `DeveloperDocs.tsx`) split their
  work into sub-tabs; the samples and the endpoint and tool lists the Developers tab shows are in `developerSamples.ts`,
  and each tab's "What's this?" text is in `pluginGuides.tsx`.

### Search and Library
- **Search engine**: ingestion, retrieval and re-indexing use the `gbrain/SearchIndex.java` interface (store a page,
  delete pages, query one group). `GbrainIndex` is the implementation in use, through `GbrainClient`. To use another
  engine (OpenSearch, Elasticsearch, pgvector, a hosted vector store), add one `@Primary @Component` that implements
  `SearchIndex`, then run Access › System › Re-index to fill it from PostgreSQL. The interface's comment lists the rules
  every engine keeps: a group returns only its own pages, retried writes do not duplicate, best passages first.
- **Library search on the server**: `knowledge/KnowledgeSearch.java` (`GET /api/knowledge/search?q=&page=&size=`) pages
  through titles and text in PostgreSQL with excerpts, only in the groups the person may read, so the browser never loads
  a large library. Matches are marked with private-use characters (`MARK_START`, `MARK_END`), never HTML.
- **Sample data for a fresh install**: `knowledge/SampleLibrary.java` (`/api/admin/samples`) loads the documents listed in
  `backend/src/main/resources/samples/index.json` when the library is empty. Replace those files with your own.
- **Scheduled upkeep**: `ops/MaintenanceSchedule.java` (`KB_REINDEX_CRON`, `KB_DUPLICATES_CRON`, `KB_DUPLICATES_MODE`;
  status and "run now" at `/api/admin/maintenance`). Each run takes a lease in `ops/JobLock.java` (table `job_locks`), so
  it runs once however many servers there are. Duplicate clean-up moves copies to Trash, never deletes.

### Events and Agents
- **Webhooks out**: `webhooks/Webhooks.java`, `/api/admin/webhooks` (create, list, delete, send a test). Events:
  `document.indexed`, `document.failed`, `answer.gap` (`webhooks/KbEvent.java`). Each delivery is signed
  (`KB-Signature: t=<seconds>,v1=<HMAC-SHA256 of "t.body">`, secret shown once), sent only to https public addresses, and
  retried three times in memory. For guaranteed delivery replace the in-memory retries with an outbox table. Add an event:
  publish a `KbEvent` and add its name to `SUBSCRIBABLE`, then its label to `webhookEvents` in
  `frontend/src/services/webhookService.ts`. Screen: Plugins › Developers › Webhooks (administrators;
  `frontend/src/features/integrations/WebhooksSection.tsx`) adds one, shows its signing secret once, sends a test and
  shows whether deliveries arrive.
- **Multi-step agents**: `agents/AgentRunner.java` (`POST /api/agents/runs`, `POST /api/agents/runs/{id}/decision`,
  `GET /api/agents/tools`). The model plans one step at a time in a strict JSON schema, may call only the allow-listed
  tools (`agents/AgentTool.java`; `SearchKnowledgeTool` reads, `RequestKnowledgeTool` changes data), and a tool that changes
  data waits for the person's approval. At most `MAX_STEPS` (6) model calls; a paused run expires after 30 minutes. A new
  tool is one `AgentTool` bean. Runs are held in memory (one server); store them in PostgreSQL for several servers. No
  screen yet: the API is used directly.

### Integration Interfaces
- **Public REST API** `/api/v1` with personal access tokens: `mcp/PublicApiController.java`, contract in
  `docs/api/openapi.yaml`, clients in `sdk/typescript` and `sdk/python`. Switched on with `KB_PUBLIC_API_ENABLED=true`.
- **MCP server** for AI tools (search_knowledge, get_item, ask_question, list_folders): `mcp/McpServerController.java`,
  `KB_MCP_SERVER_ENABLED=true`.

### Web App
- **Talking to a different backend**: implement the transports in `frontend/src/services/` (`createSpringTransports` is the
  one in use); every response is validated with the zod schemas in `frontend/src/domain/`.
- **Branding and look**: color and spacing tokens in `frontend/src/styles/global.css` and `themes.css`; the product name and
  sign-in text in `frontend/src/features/auth/`.
- **Public home page links**: the Documentation and GitHub icons in the header read
  `frontend/src/domain/projectLinks.ts`; an empty GitHub address shows as "link coming soon".
- **Home page illustrations**: `frontend/src/features/home/KnowledgeIllustration.tsx` draws each scene from a few shapes
  (panel, text lines, citation, check, person). Their colors come from `--home-accent` and the `--ki-*` variables in
  `home.css`, so a new theme or brand color restyles every illustration without new artwork.
- **Browser-only demo**: `frontend/src/mocks/` (no server needed; used by the demo build and tests).

## Storage

| Data | Where | Notes |
| --- | --- | --- |
| Accounts, groups, settings, documents' text, audit, chats | PostgreSQL | Encrypted backups and the restore drill: `deploy/BACKUPS.md`. Encrypt the disk (BitLocker, LUKS, cloud volume encryption). |
| Credentials (API keys, tokens, SSO secrets, authenticator seeds) | PostgreSQL, encrypted by `SecretCipher` | Readable only with the key from the `KeyProvider`. |
| Uploaded files and recordings | `KB_MEDIA_DIR` (default `backend/data/media`) | Mount a persistent, encrypted volume; for object storage (S3, Azure Blob) replace the file reads and writes in `media/MediaService.java`. |
| Search index | GBrain's own storage | Rebuilt from PostgreSQL by Access › System › Re-index. |

## Horizontal Scaling

The backend is one Spring Boot process. PostgreSQL already holds all lasting state. To run several behind a load
balancer (until then, use sticky sessions):
1. **Sessions** are held in server memory. Add `org.springframework.session:spring-session-jdbc` (Spring Boot then stores
   sessions in PostgreSQL; let `spring.session.jdbc.initialize-schema` create the tables once, or add them as a Flyway
   migration) or Spring Session Redis. The session holds only the signed-in person and security timestamps, which must
   stay serializable. Then re-run every `*IT` test: they sign in through MockMvc sessions.
2. **Scheduled jobs**: the library upkeep jobs already take a lease in `ops/JobLock.java` (table `job_locks`) and run once.
   Wrap the other `@Scheduled` methods (plugin syncs, retention, price checks) in `JobLock.runExclusive` the same way.
3. **In-memory state** that must move to a shared store: rate limits of the public API and MCP server
   (`mcp/KnowledgeApi.java`), paused agent runs (`agents/AgentRunner.java`), model health (`models/ModelHealth.java`),
   webhook retries (`webhooks/Webhooks.java`), and the cache of decrypted group tokens (`gbrain/GroupTokens.java`, safe to
   keep per server).
4. **Group provisioning** runs a host script against a single-writer search index; keep it on one server
   (`access/GroupAdminService.java` tracks preparing groups in memory).
5. **Media** must be on shared storage: a shared encrypted volume for `KB_MEDIA_DIR`, or replace the file reads and writes
   in `media/MediaService.java` with object storage (S3, Azure Blob).

## CI/CD

- **CI**: `.github/workflows/ci.yml` runs the backend tests against PostgreSQL, the web app checks (types, lint, unit tests,
  production bundle, browser tests), both SDKs' tests, and a container smoke test that builds all four images, starts them
  together and checks the site, health and sign-in answer. `.github/workflows/security.yml` scans the whole Git history
  for secrets (gitleaks), fails on high or critical vulnerabilities in shipped npm packages (`npm audit`) and in Maven and
  npm dependencies (Trivy), reviews dependency changes on pull requests, and runs weekly. Every action is pinned to a
  commit SHA, and `.github/dependabot.yml` proposes updates weekly (Maven, npm, pip, Docker, Actions).
- **CD**: `.github/workflows/release.yml` runs on a version tag (`v1.2.0`): it builds the backend, web and GBrain images,
  pushes them to GitHub Container Registry and records signed build provenance. A server then pulls that version
  (docs/SETUP.md, Steps 24 and 25). To deploy somewhere else (Kubernetes, a cloud container service), use the same three images
  and the settings in `deploy/docker/compose.yml`. `.github/workflows/pages.yml` publishes the public project site.
- **Accessibility**: `frontend/e2e/accessibility.spec.ts` (axe-core, WCAG 2.1 AA, light and dark); see docs/ACCESSIBILITY.md
  for the manual checks that remain.
- **Sign-in JavaScript budget**: `frontend/e2e/startup-budget.spec.ts` signs in to the production build and fails above
  425,000 transferred bytes or 52 script requests (2026-12-05: 424,160 bytes, 49 requests, so there is little headroom).
  It prints the 12 largest files when it runs. What keeps it there: `frontend/vite-phosphor-weights.ts` keeps only the
  regular and fill drawings of each Phosphor icon (plus duotone for the home-page icons it lists), the demo build no
  longer carries the HTTP library, and after sign-in only the everyday pages (chat, Collections, Notifications,
  Knowledge, Settings, Account) load in the background; Access, AI models, Plugins and Analytics load on hover or
  keyboard focus (`frontend/src/app/prefetch.ts`, `AppShell.tsx`). Next steps if it grows: put `marked` and the
  Fluent fallback icons behind a dynamic import, or move form schemas to `zod/mini`.
- **Launch readiness (Preflight)**: [Preflight](https://preflight.sh/docs/) checks what is easy to forget before going
  live. Install it with `npm install -g @preflightsh/preflight`, then run `preflight scan --verbose` in two places:
  - the project root (`preflight.yml`): AI and messaging services are actually initialized, no secrets in tracked
    files, npm dependencies of the web app and the TypeScript SDK, Python worker pins, title, description and social tags;
  - `frontend/` (`frontend/preflight.yml`): favicon, app icons and `site.webmanifest`, `robots.txt` (private app:
    crawlers stay out), `llms.txt` (tells agents to use the REST API, MCP or the SDKs), the static `404.html` and the
    social card `og-image.png`.

  Each config's `ignore:` list says why a check does not apply (no sitemap, JSON-LD or canonical for a signed-in app;
  each company publishes its own privacy policy and terms). Its limits: the secrets check needs a Git checkout,
  network checks (TLS, security headers, health endpoint) need `urls.production` once the app is hosted, the
  `og:url` tag in `frontend/index.html` needs that same public address, and
  Maven is not audited, so the backend relies on Trivy in CI. To check the backend locally, list its packages with
  `mvn -o -f backend/pom.xml dependency:list -DincludeScope=runtime` and look them up on osv.dev; the Python worker:
  `uvx pip-audit --path tools/media/.venv/Lib/site-packages`. `security.yml` runs both Preflight scans on every push:
  warnings are reported, errors fail the job. Library versions come from Spring Boot 4.2's own list; on 2026-12-05 its
  105 runtime packages had no known advisories.
- **Containers**: `deploy/docker/compose.yml` runs the whole application (PostgreSQL, GBrain, backend, web) with one
  command; see docs/SETUP.md, Step 25. The web app alone is static files (`frontend/dist` after `npm run build`) that any
  web server or CDN can serve, with `/api` and `/mcp` forwarded to the backend.
- **Windows service**: `deploy/windows/` (Caddy as the HTTPS front end, WinSW services, install and backup scripts).
- **Settings**: every setting is an environment variable; `backend/config/local.properties.example` lists them all with
  their meaning. Production uses the `prod` profile (`SPRING_PROFILES_ACTIVE=prod`), which turns on the production checks.
