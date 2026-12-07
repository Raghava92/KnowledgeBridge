# KnowledgeBridge Roadmap

Status of every planned item at hand-over (2026-12-05). **Done** items have automated tests that pass. **Port** means
the extension point is in the code and docs/EXTENDING.md gives the exact steps, but the work needs accounts, hardware
or decisions only the company taking over has. Sizes are rough: S (a day or less), M (two to four days), L (a week or more).

## Completed
First administrator, one-click demo accounts (development only), open sign-up with e-mail codes, envelope encryption with
key rotation, Argon2id passwords, the content security policy sent by the app, chat history kept on the server, the README
setup path, SECURITY.md and the extension guide (docs/EXTENDING.md). Since then: the move to Spring Boot 4.2 (Spring
Framework 7, Jackson 3), one-command Docker Compose deployment with HTTPS, the full CI/CD pipeline (tests, container
smoke test, signed release images), a swappable search engine (`SearchIndex`), and two single guides:
docs/USER_MANUAL.md and docs/SETUP.md (also as Word files). Last round: a speed pass on the web app (self-hosted
font subsets, year-long caching of hashed files, a separate library file, lighter start-up code, debounced search),
one-command start scripts for Windows (`start.ps1`) and macOS or Linux (`start.sh`), and a clean public repository.

## Features
| Area | Item | Status | Where / what is left |
| --- | --- | --- | --- |
| Sign-in | Google and Microsoft sign-in | Built; ID-token checks unit-tested (`SingleSignOnTest`); **live run: port** (M) | Needs the company's own app registrations; checklist in EXTENDING (Single sign-on, end to end) |
| Plugins | Confluence file sync | Done | `ConfluenceFetcher`, shared Atlassian sign-in |
| Plugins | Jira | Done | `JiraFetcher` (project keys, enhanced JQL search) |
| Plugins | Notion file sync | Port (M) | Needs HTTP Basic client authentication in `OAuthApps`; steps in EXTENDING |
| Plugins | SharePoint document libraries | Port (S) | Reuses the OneDrive app and drive walk; steps in EXTENDING. SharePoint *lists* work today as a REST template |
| Plugins | Live checks of OneDrive and archive upload | Port (S) | Tested with fakes; needs a real Microsoft account and a real server |
| Plugins | OpenAPI import | Port (M) | REST connector model is ready; the import screen is not built |
| Plugins | Webhooks out | Done | `/api/admin/webhooks`, signed deliveries; Plugins › Developers › Webhooks (admins): add, secret shown once, test, remove |
| Identity | SCIM provisioning | Port (M) | Design in EXTENDING (Security and identity) |
| Identity | SSO with other providers | Done for Google, Microsoft, Okta | Another OIDC provider is one table entry in `SingleSignOn` |
| Plugins | Sign-in (OAuth) for hosted MCP servers | Port (L) | `McpServers.linkAccount`; personal tokens work meanwhile |
| Models | Health checks with automatic fallback | Done | `ModelHealth`, `ModelService.fallbackAfter`, health tag on AI models |
| Models | Spending limits per group | Done | `GroupBudgets`, Access › Groups › Spending limit, HTTP 429 when reached |
| Models | "Think" mode for hard questions | Done | "Deep thinking": sub-questions, wide search, graded passages, research loop (`DeepResearch`: coverage per part, follow-up searches, conflicts, reasoning outline), claim-by-claim check. Provider-native reasoning per model: port (S) |
| Models | EmbeddingGemma 2 for private embeddings | Port (M) | Owner decision 2026-11-17: GBrain configuration or a local sidecar; both described in EXTENDING |
| Knowledge | Sample data for a fresh install | Done | `SampleLibrary`, `/api/admin/samples` |
| Knowledge | Scheduled re-index and duplicate clean-up | Done | `MaintenanceSchedule` with `JobLock`, `KB_REINDEX_CRON`, `KB_DUPLICATES_CRON` |
| Knowledge | Search and excerpts on the server | Done | `KnowledgeSearch`, `/api/knowledge/search` |
| Video and audio | Run with the real speech engine, speed and accuracy figures | Not done (S) | Needs the speech model installed; record real-time factor and word error rate on a labelled sample |
| Video and audio | Zoom, Box, Dropbox and S3 sources | Port (M each) | `SourceFetcher` plus `MediaService.transcribeRemote`; steps in EXTENDING |
| Agents | Multi-step agents that plan, call tools and ask for approval | Done (API) | `AgentRunner`, `/api/agents/runs`; chat screen for runs and approvals not built (M) |
| Mobile | Phone pass on dialogs and the composer | Not in this phase | Every dialog fits a phone screen and the keyboard never hides Send |
| Notifications | Notification improvements | Not in this phase | |

## Security and Operations
| Item | Status | Where / what is left |
| --- | --- | --- |
| Encryption keys in Windows DPAPI, AWS KMS, Azure Key Vault or Vault | Done | `KB_SECRET_KEY_COMMAND` with recipes in `deploy/keys/README.md`; DPAPI scripts in `deploy/keys/`. The scripts were checked for syntax and their logic was run inline: running them as files needs an execution policy that allows them |
| Disk-encryption check | Done | `ops/DiskEncryption`, shown in System health; declare cloud volume encryption with `KB_DISK_ENCRYPTION_DECLARED` |
| Encrypted, tested backups | Done | `backup.sh` (gpg to a custodian key), `restore-drill.sh` with an evidence log; `deploy/BACKUPS.md` |
| Signed audit export | Done | `/api/admin/audit/export`, Ed25519 over a SHA-256 chain, offline verifier in `tools/audit/` |
| Dependency and secret scanning in CI | Done (not yet run on GitHub) | `.github/workflows/security.yml`, `.github/dependabot.yml`; every action pinned to a commit SHA |
| Containers and releases | Done (not yet run on GitHub) | `deploy/docker/compose.yml` (PostgreSQL, GBrain, backend, Caddy); CI builds and smoke-tests all four; `release.yml` pushes signed images on a version tag |
| Another search engine | Port (M) | Implement `gbrain/SearchIndex` (OpenSearch, pgvector, a hosted store), then Re-index; rules in the interface comment |
| Hosting on a cloud container service or Kubernetes | Port (M) | Reuse the three release images and the settings in `compose.yml`; sessions and media as in EXTENDING (several servers) |
| Speed on real devices | Lab part done | Production build measured locally (see the User Manual, section 30). Lighthouse and INP on a deployed address and a mid-range phone: not measured yet (S) |
| Accessibility audit | Automated part done | axe-core over 14 pages in light and dark: 0 findings. Manual screen-reader and zoom pass: docs/ACCESSIBILITY.md (M) |
| Several servers sharing sessions and storage | Partly done; rest is a port (M) | Scheduled upkeep runs once via `JobLock`. Sessions (Spring Session JDBC), shared media storage and the in-memory state listed in EXTENDING remain |

## Release Readiness
| Item | Outcome | Size |
| --- | --- | --- |
| Rotate the development OpenRouter key | The key used during development is revoked at OpenRouter and replaced | S |
| Rotate the development database password | The password used during development is replaced before any shared deployment | S |
| First run of the security workflow | gitleaks over the whole history and the dependency scans pass on GitHub | S |
| First run of CI and a first release tag | All CI jobs pass on GitHub, including the container smoke test; `v1.0.0` publishes the images | S |
