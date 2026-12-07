<p align="center">
  <img src="frontend/public/favicon.svg" width="88" alt="KnowledgeBridge logo">
</p>

<h1 align="center">KnowledgeBridge</h1>

<p align="center">
  <strong>Ask your company's knowledge. Every answer, cited.</strong>
</p>

<p align="center">
  Built on <a href="https://github.com/garrytan/gbrain">GBrain</a>, the open-source knowledge search engine.
</p>

<p align="center">
  <a href="LICENSE"><img src="docs/badges/license.svg" alt="License: MIT"></a>
  <img src="docs/badges/java.svg" alt="Java 21">
  <img src="docs/badges/spring-boot.svg" alt="Spring Boot 4.2">
  <img src="docs/badges/react.svg" alt="React 19">
  <img src="docs/badges/postgresql.svg" alt="PostgreSQL 18">
  <img src="docs/badges/docker.svg" alt="Deploys with Docker Compose">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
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
  <img src="docs/screenshots/guide/04-answer.png" width="100%" alt="An answer with verified citations">
</p>

## Quick start

There are two ways to install KnowledgeBridge. Both need the same prerequisites.

### Prerequisites

| Software | Needed on | Notes |
| --- | --- | --- |
| [Git](https://git-scm.com/downloads) | All | Downloads the source code. |
| [Docker Desktop](https://docs.docker.com/desktop/) | Windows, macOS | Runs the four containers. Start it once and wait for **Engine running**. |
| [Docker Engine](https://docs.docker.com/engine/install/) with the Compose plugin | Linux | Add your user to the `docker` group, then sign in again. |
| [WSL 3 or newer](https://learn.microsoft.com/windows/wsl/install) | Windows | Run `wsl --install --no-distribution` as administrator and restart Windows. If WSL is already installed, run `wsl --update`. |
| [OpenSSL](https://www.openssl.org/) | macOS, Linux | Creates the random secrets. Included with macOS and most Linux distributions. |

Everything else (Java, Node.js, PostgreSQL, GBrain, Caddy, transcription and OCR) is downloaded and built inside the
containers. Nothing else is installed on your computer.

### Option 1: Express setup

One command checks the prerequisites, creates the configuration with new random secrets, builds and starts all four
containers, waits until they are healthy and opens the app.

```sh
git clone https://github.com/Raghava92/KnowledgeBridge.git
cd KnowledgeBridge
./start.sh        # macOS or Linux
.\start.ps1       # Windows PowerShell
```

- The first start takes 10 to 20 minutes. Later starts take seconds.
- If a prerequisite is missing, the script names it and gives the fix. `./start.sh --check` or `.\start.ps1 -Check`
  lists what is installed without changing anything.
- If Windows blocks the script, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

### Option 2: Manual setup

The same result, one step at a time.

**1. Install the prerequisites.** On Windows, open PowerShell as administrator, run the command below, then restart
Windows. `wsl --version` should then report version 3.0 or newer.

```powershell
wsl --install --no-distribution
```

Then install Git and Docker from the table above.

**2. Download the source code.**

```sh
git clone https://github.com/Raghava92/KnowledgeBridge.git
cd KnowledgeBridge
```

**3. Create the configuration file** `deploy/docker/.env` from the template. Three settings start empty and each gets a
new random value: the database password and the setup token (24 random bytes, hex) and the encryption key (32 random
bytes, base64). The file stays on your computer and is ignored by Git.

macOS or Linux:

```sh
while IFS= read -r line; do
  case "$line" in
    DB_PASSWORD=|KB_SETUP_TOKEN=) echo "$line$(openssl rand -hex 24)" ;;
    KB_SECRET_KEY=) echo "$line$(openssl rand -base64 32)" ;;
    *) echo "$line" ;;
  esac
done < deploy/docker/.env.example > deploy/docker/.env
```

Windows PowerShell:

```powershell
function New-Secret([int]$Bytes, [switch]$Hex) {
  $b = [byte[]]::new($Bytes); [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  if ($Hex) { -join ($b | ForEach-Object { $_.ToString('x2') }) } else { [Convert]::ToBase64String($b) }
}
$hexNames = 'DB_PASSWORD', 'KB_SETUP_TOKEN'
Get-Content deploy\docker\.env.example | ForEach-Object {
  $name = $_.TrimEnd('=')
  if ($_ -notmatch '^[A-Z_]+=$') { $_ }
  elseif ($hexNames -contains $name) { $_ + (New-Secret 24 -Hex) }
  elseif ($name -eq 'KB_SECRET_KEY') { $_ + (New-Secret 32) }
  else { $_ }
} | Set-Content deploy\docker\.env
```

**4. Build and start the containers.**

```sh
docker compose -f deploy/docker/compose.yml --env-file deploy/docker/.env up -d --build --wait
```

**5. Open https://localhost.** Accept the local certificate, or trust it permanently as in
[Setup Guide, Step 7](docs/SETUP.md#7-configure-the-local-certificate).

### First sign-in

Select **Create the first administrator** and enter `KB_SETUP_TOKEN` from `deploy/docker/.env`. Then add an AI model,
upload knowledge and ask your first question, as described in Part 2 of the [Setup Guide](docs/SETUP.md).

To try the interface without a server, run `npm ci` and `npm run dev` in `frontend`, then open http://localhost:5173.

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

## Product tour

### Ask a question

Type a question the way you would ask a colleague. Answers stream in with numbered citations, and suggested questions
help new users start.

<p align="center">
  <img src="docs/screenshots/guide/03-chat.png" width="100%" alt="The chat page">
</p>

### Manage knowledge

Upload documents, recordings and web pages, assign each item to access groups, and follow it from Pending to Completed.
Only completed, unlocked items can appear in answers.

<p align="center">
  <img src="docs/screenshots/guide/05-knowledge.png" width="100%" alt="The Knowledge page">
</p>

### Choose AI models

Connect any supported provider or a local model, set the default for each group, and control cost and speed with
spending limits.

<p align="center">
  <img src="docs/screenshots/guide/07-models.png" width="100%" alt="AI models">
</p>

### Connect company tools

Bring in knowledge from Confluence, Jira, GitHub, Google Drive, Microsoft 365, Slack, REST APIs and MCP servers, with
the same permissions as uploaded files.

<p align="center">
  <img src="docs/screenshots/guide/09-plugins.png" width="100%" alt="Plugins">
</p>

### Understand usage

See questions, answers, response times, tokens and cost for any period, and find the topics where knowledge is missing.

<p align="center">
  <img src="docs/screenshots/guide/12-analytics.png" width="100%" alt="Analytics">
</p>

### Secure every account

Require a second factor, allow passkeys and single sign-on, and review a signed audit trail of every administrative
change.

<p align="center">
  <img src="docs/screenshots/guide/15-security.png" width="100%" alt="Security settings">
</p>

## Architecture

<p align="center">
  <img src="docs/architecture.svg" width="100%" alt="KnowledgeBridge architecture: browsers and SDKs reach Caddy over HTTPS; the Spring Boot backend runs the six-step answer pipeline and uses PostgreSQL, GBrain and local transcription on your server, and an AI model and company tools outside it">
</p>

Each question passes through permission-scoped hybrid search, rank fusion, a permission re-check, re-ranking, grounded
generation and citation validation. See [Architecture](docs/USER_MANUAL.md#22-architecture) and
[Answer pipeline](docs/USER_MANUAL.md#24-answer-pipeline).

**Built with** React 19, TypeScript, Vite, Java 21, Spring Boot 4.2, PostgreSQL 18,
[GBrain](https://github.com/garrytan/gbrain), faster-whisper, Tesseract, Docker Compose and Caddy.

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

KnowledgeBridge was created by a team of four for the AI 7993 Master's capstone at Kennesaw State University.

<table>
  <tr>
    <td align="center" valign="top" width="25%">
      <a href="https://github.com/Raghava92"><img src="docs/team/mukhesh-raghava-katragadda.jpg" width="120" alt="Mukhesh Raghava Katragadda"></a><br>
      <b>Mukhesh Raghava Katragadda</b><br>
      <sub>Back end, front end, UI/UX and security lead</sub><br>
      <a href="https://github.com/Raghava92">@Raghava92</a>
    </td>
    <td align="center" valign="top" width="25%">
      <a href="https://github.com/monika431"><img src="docs/team/monika-juttiga.jpg" width="120" alt="Monika Juttiga"></a><br>
      <b>Monika Juttiga</b><br>
      <sub>Front end, UI/UX, video transcription and answers</sub><br>
      <a href="https://github.com/monika431">@monika431</a>
    </td>
    <td align="center" valign="top" width="25%">
      <a href="https://github.com/mech2soft"><img src="docs/team/praveen-kumar.jpg" width="120" alt="Praveen Kumar"></a><br>
      <b>Praveen Kumar</b><br>
      <sub>Architecture, GBrain search, API gateway and analytics</sub><br>
      <a href="https://github.com/mech2soft">@mech2soft</a>
    </td>
    <td align="center" valign="top" width="25%">
      <a href="https://github.com/mjones6875"><img src="docs/team/marlon-jones.jpg" width="120" alt="Marlon Jones"></a><br>
      <b>Marlon Jones</b><br>
      <sub>CI/CD, GitHub, deployment, sign-in and documentation</sub><br>
      <a href="https://github.com/mjones6875">@mjones6875</a>
    </td>
  </tr>
</table>

## License

[MIT](LICENSE) © 2026 Mukhesh Raghava Katragadda, Monika Juttiga, Praveen Kumar and Marlon Jones. If you build on
KnowledgeBridge, keep the copyright notice and see [CITATION.cff](CITATION.cff) to cite it.

Third-party software keeps its own license; see the [Third-Party Notices](THIRD_PARTY_NOTICES.md) and the
[Privacy Notice](PRIVACY.md). Product names are used only to describe compatibility. All people, addresses and
documents in the demo, screenshots and `test-documents` are fictional.
