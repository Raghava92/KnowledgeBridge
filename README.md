<p align="center">
  <img src="frontend/public/favicon.svg" width="88" alt="KnowledgeBridge logo">
</p>

<h1 align="center">KnowledgeBridge</h1>

<p align="center">
  <strong>Ask your company's knowledge. Every answer, cited.</strong>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f6f5e" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/Java-21-2f6f5e" alt="Java 21">
  <img src="https://img.shields.io/badge/Spring_Boot-4.2-2f6f5e" alt="Spring Boot 4.2">
  <img src="https://img.shields.io/badge/React-19-2f6f5e" alt="React 19">
  <img src="https://img.shields.io/badge/PostgreSQL-18-2f6f5e" alt="PostgreSQL 18">
  <img src="https://img.shields.io/badge/deploy-Docker-2f6f5e" alt="Deploys with Docker">
</p>

<p align="center">
  <a href="docs/SETUP.md">Setup Guide</a> ·
  <a href="docs/USER_MANUAL.md">User Manual</a> ·
  <a href="docs/api/openapi.yaml">API</a> ·
  <a href="SECURITY.md">Security</a>
</p>

KnowledgeBridge is a self-hosted knowledge assistant for organizations. People ask questions in plain language and get
answers written only from their organization's own documents, recordings and connected tools. Every statement links to
the passage it came from, every quote is checked against its source before it is shown, and each person sees only what
their access groups allow. When the knowledge has no answer, KnowledgeBridge says so and routes the question to an
expert.

<p align="center">
  <img src="docs/screenshots/guide/04-answer.png" width="900" alt="An answer with verified citations">
</p>

## Why KnowledgeBridge

- **Verified citations.** The server checks every quoted passage word for word against its source and rejects any
  citation that does not match.
- **Permissions before search.** Each access group has its own search index, so restricted text never reaches the
  model.
- **Honest answers.** Questions the knowledge cannot answer are declined and turned into requests for the right
  expert.
- **Meetings and videos as knowledge.** Recordings are transcribed on your own server, and citations open them at the
  exact moment.
- **Any AI model.** OpenAI-compatible services, Anthropic, Google Gemini, OpenRouter, Hugging Face, Ollama and local
  models, with cost, speed and spending limits per group.
- **Connected tools.** Confluence, Jira, GitHub, Google Drive, Microsoft 365, Slack, any REST API and MCP plugins.
- **Enterprise security.** Two-factor sign-in, passkeys, single sign-on, encrypted secrets and a signed audit trail.
- **Your servers, your data.** One command deploys the full system over HTTPS, on a laptop or a server.

## How it compares

| Capability | General AI chat | File search | Basic RAG chatbot | KnowledgeBridge |
| --- | :---: | :---: | :---: | :---: |
| Answers in plain language | Yes | No | Yes | **Yes** |
| Source for every statement | No | No | Partial | **Yes** |
| Quotes verified against the source | No | No | No | **Yes** |
| Permissions enforced before search | No | Partial | No | **Yes** |
| Declines when the answer is missing | Rarely | No | Rarely | **Yes** |
| Searchable audio and video | No | No | No | **Yes** |
| Self-hosted | No | Yes | Varies | **Yes** |

## Screenshots

<p align="center">
  <img src="docs/screenshots/guide/03-chat.png" width="49%" alt="Chat">
  <img src="docs/screenshots/guide/05-knowledge.png" width="49%" alt="Knowledge library">
  <img src="docs/screenshots/guide/07-models.png" width="49%" alt="AI models">
  <img src="docs/screenshots/guide/09-plugins.png" width="49%" alt="Plugins">
  <img src="docs/screenshots/guide/12-analytics.png" width="49%" alt="Analytics">
  <img src="docs/screenshots/guide/15-security.png" width="49%" alt="Security settings">
</p>

## Quick start

Requirements: [Git](https://git-scm.com/downloads) and Docker
([Docker Desktop](https://docs.docker.com/desktop/) on Windows and macOS, or
[Docker Engine](https://docs.docker.com/engine/install/) on Linux). Windows also needs WSL 2.

```sh
git clone https://github.com/Raghava92/KnowledgeBridge.git
cd KnowledgeBridge
./start.sh        # macOS or Linux
.\start.ps1       # Windows PowerShell
```

The first start takes 10 to 20 minutes and opens **https://localhost**. Select **Create the first administrator** and
enter `KB_SETUP_TOKEN` from `deploy/docker/.env`. If anything is missing, the script names it, gives the fix and points
to the step in the [Setup Guide](docs/SETUP.md). `.\start.ps1 -Check` or `./start.sh --check` lists what is installed.

If Windows blocks the script, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

To try the interface without a server, run `npm ci` and `npm run dev` in `frontend`, then open http://localhost:5173.

## Architecture

```mermaid
flowchart LR
  user([Browser]) --> caddy[Caddy: HTTPS and web app]
  tools([SDKs and AI assistants]) --> caddy
  caddy --> api[Spring Boot backend]
  api --> db[(PostgreSQL)]
  api --> gbrain[(GBrain: one index per access group)]
  api --> media[(Local transcription)]
  api --> llm{{AI model of your choice}}
  plugins{{Company tools}} --> api
```

Each question passes through permission-scoped hybrid search, rank fusion, a permission re-check, re-ranking, grounded
generation and citation validation. See [Architecture](docs/USER_MANUAL.md#22-architecture) and
[Answer pipeline](docs/USER_MANUAL.md#24-answer-pipeline).

**Built with** React 19, TypeScript, Vite, Java 21, Spring Boot 4.2, PostgreSQL 18, GBrain, faster-whisper, Tesseract,
Docker Compose and Caddy.

## Documentation

- [Setup Guide](docs/SETUP.md) ([Word](docs/KnowledgeBridge_Setup_Guide.docx)): installation, configuration,
  deployment and troubleshooting.
- [User Manual](docs/USER_MANUAL.md) ([Word](docs/KnowledgeBridge_Complete_User_Manual.docx)): using and administering
  KnowledgeBridge, and its technical design.
- [Extension Guide](docs/EXTENDING.md): models, plugins, file types, identity, key storage and scaling.
- [Operations](docs/operations.md): backup, restore, key rotation and account recovery.
- [API](docs/api/openapi.yaml) and [SDKs](sdk/README.md): REST API with TypeScript, Python, Java and Rust clients.

## Development

```sh
mvn -f backend/pom.xml test
cd frontend && npm run typecheck && npm run lint && npm test
```

GitHub Actions runs these checks on every push, with browser, accessibility and container tests and secret and
dependency scans. Development mode (`.\start.ps1 -Dev` or `./start.sh --dev`) is described in Part 3 of the
[Setup Guide](docs/SETUP.md). Report security issues as described in the [Security Policy](SECURITY.md).

## Team

KnowledgeBridge was created by **Mukhesh Raghava Katragadda**, **Monika Juttiga**, **Praveen Kumar** and
**Marlon Jones**.

## License

[MIT](LICENSE) © 2026 Mukhesh Raghava Katragadda, Monika Juttiga, Praveen Kumar and Marlon Jones. If you build on
KnowledgeBridge, keep the copyright notice and see [CITATION.cff](CITATION.cff) to cite it.

Third-party software keeps its own license; see the [Third-Party Notices](THIRD_PARTY_NOTICES.md) and the
[Privacy Notice](PRIVACY.md). Product names are used only to describe compatibility. All people, addresses and
documents in the demo, screenshots and `test-documents` are fictional.
