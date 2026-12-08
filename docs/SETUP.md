# KnowledgeBridge Setup Guide

Installation, configuration, deployment, and maintenance instructions for KnowledgeBridge.

## Overview

Follow the steps in order, starting at Step 1. Each step names the terminal and folder to use (**Run in**) and the **Expected result**. Copy commands exactly as shown; replace text in `<angle brackets>` with the appropriate value.

Setup paths by deployment objective:

- **Local installation (recommended):** Parts 1 and 2, Steps 1 to 14. About 30 minutes.
- **Development:** add Part 3, Steps 15 to 21. About one hour, once.
- **Server with a domain name:** Parts 1 and 2, then Step 25.
- **Demo with sample data:** Steps 3 and 4, then [Demo mode](#demo-mode).

The [User Manual](USER_MANUAL.md) covers the product, every screen for administrators and members, and the technical design.

## Contents

**Part 1. Installation**

1. [Deployment options](#1-deployment-options)
2. [System requirements](#2-system-requirements)
3. [Install Git](#3-install-git)
4. [Obtain the source code](#4-obtain-the-source-code)
5. [Install Docker](#5-install-docker)
6. [Start KnowledgeBridge](#6-start-knowledgebridge)
7. [Configure the local certificate](#7-configure-the-local-certificate)
8. [Create an administrator account](#8-create-an-administrator-account)
9. [Configure account security](#9-configure-account-security)

**Part 2. Initial configuration**

10. [AI models](#10-ai-models)
11. [Upload knowledge](#11-upload-knowledge)
12. [Submit your first question](#12-submit-your-first-question)
13. [Configure users and groups](#13-configure-users-and-groups)
14. [Plugins](#14-plugins)

**Part 3. Development environment**

15. [Install developer tools](#15-install-developer-tools)
16. [WSL and Linux (Windows)](#16-wsl-and-linux-windows)
17. [Configure PostgreSQL](#17-configure-postgresql)
18. [Configure GBrain](#18-configure-gbrain)
19. [Configure environment settings](#19-configure-environment-settings)
20. [Run in development mode](#20-run-in-development-mode)
21. [Run quality checks](#21-run-quality-checks)

**Part 4. Operations**

22. [Start and stop services](#22-start-and-stop-services)
23. [Optional features](#23-optional-features)
24. [Updates and backups](#24-updates-and-backups)
25. [Server deployment](#25-server-deployment)

**Part 5. Troubleshooting**

26. [Troubleshooting common issues](#26-troubleshooting-common-issues)

# Part 1. Installation

## 1. Deployment options

KnowledgeBridge consists of four integrated components:

- a **database** (PostgreSQL), which stores accounts, settings and the knowledge catalog;
- a **search service** (GBrain), which retrieves passages relevant to a question;
- the **backend** (Java, Spring Boot), which handles application logic and API requests;
- the **web app** (React), which is the browser-based interface.

KnowledgeBridge supports two deployment methods:

- **With Docker (recommended).** You install only Git and Docker. Docker downloads and runs all four components for you. Use this for evaluation, demonstrations, and server deployments. You need Part 1 and Part 2.
- **In development mode.** You install Java, Maven, Node.js, PostgreSQL and GBrain yourself. Use this when modifying the code. You need Part 3 as well.

You do not need to install Spring Boot, React or any library manually. Docker, Maven and npm download them during the first build, so that build needs an internet connection and takes several minutes.

## 2. System requirements

- **Operating system:** Minimum: Windows 10 22H2 (build 19045) or Windows 11 23H2 (build 22631), one of the three most recent macOS releases, or a 64-bit Linux distribution that Docker supports; Recommended: Windows 11, the latest macOS, a current long-term-support Linux release.
- **Memory:** Minimum: 8 GB; Recommended: 16 GB.
- **Free disk space:** Minimum: 15 GB; Recommended: 30 GB or more.
- **Processor:** Minimum: 4 cores, with virtualization turned on; Recommended: 8 cores.
- **Internet:** Minimum: Needed for the first build and for cloud AI models.

Recording transcription runs locally and benefits from additional memory.

**Windows:** to verify that virtualization is enabled, open **Task Manager**, select **Performance**, then **CPU**. It must say **Virtualization: Enabled**. If it does not, enable it in your computer's BIOS settings.

### Prerequisites by operating system

The start scripts install nothing on your computer. With Docker, everything else is downloaded and built inside the containers: Java 21, Spring Boot and every library, Node.js for the build, PostgreSQL 18, GBrain with Bun, Caddy, ffmpeg, Tesseract OCR and the Python transcription service. Install the following first, in this order. Development mode (Part 3) also needs the developer tools in Step 15.

**Windows**

1. Use Windows 10 22H2 (build 19045) or Windows 11 23H2 (build 22631) or newer, 64-bit, with virtualization enabled (see above). Docker lists the Pro, Enterprise and Education editions; Home runs Linux containers through WSL, which is all KnowledgeBridge uses.

2. Install WSL 3 or newer, which Docker Desktop uses to run containers. **Run in:** PowerShell as administrator (right-click **Terminal**, then select **Run as administrator**).

```powershell
wsl --install --no-distribution
```

3. Restart Windows. If WSL was already installed, run `wsl --update` instead. Check the version with `wsl --version`: it should report WSL version 3.0 or newer.

4. Install Git (Step 3) and Docker Desktop (Step 5). Docker Desktop installs for your account without administrator rights. Start it once and wait until it says **Engine running**.

**macOS**

1. Use one of the three most recent major macOS releases, the range Docker Desktop supports.

2. Install the Xcode Command Line Tools, which include Git:

```sh
xcode-select --install
```

3. Optional: install Homebrew from brew.sh to use the `brew` commands in this guide.

4. Install Docker Desktop for Apple silicon or for Intel (Step 5). On Apple silicon, Docker recommends Rosetta 2:

```sh
softwareupdate --install-rosetta
```

5. Open Docker Desktop from Applications once and wait until it says **Engine running**.

**Linux**

1. Use a 64-bit Linux distribution on Docker's list of supported platforms. Docker does not officially support derivatives such as Linux Mint.

2. Install Git, curl and OpenSSL:

```sh
sudo apt update
sudo apt install -y git curl openssl
```

3. Install Docker Engine and the Docker Compose plugin, then add your user to the `docker` group (Step 5). Sign out and in again, or run `newgrp docker`.

**Restarts and new terminals.** Windows restarts once after installing WSL. Linux needs a new sign-in after the `docker` group change. After installing any tool, close the terminal and open a new one so that it finds the new command.

## 3. Install Git

Use Git to obtain and update the source code.

**Run in:** any terminal. On Windows open **Start**, type **Terminal** and press Enter; this opens PowerShell.

Windows:

```powershell
winget install --id Git.Git -e
```

macOS:

```bash
xcode-select --install
```

Linux (Debian-based, apt):

```bash
sudo apt install -y git
```

You can also download Git from [git-scm.com/downloads](https://git-scm.com/downloads).

Close the terminal and open a new one, then check:

```bash
git --version
```

**Expected result:** `git version 2.` followed by the remaining version number.

## 4. Obtain the source code

**Run in:** a terminal, in the folder that should contain the project, for example `C:\Projects` on Windows or your home folder on macOS and Linux.

```bash
git clone https://github.com/Raghava92/KnowledgeBridge.git
cd KnowledgeBridge
```

**Expected result:** Git displays `Cloning into 'KnowledgeBridge'...` and completes without errors.

From now on, **"the project folder"** means this `KnowledgeBridge` folder. Run subsequent commands in that folder unless the step says otherwise.

**Windows:** use a local folder such as `C:\Projects\KnowledgeBridge`, not one that OneDrive syncs.

**No Git?** On the GitHub page select **Code**, then **Download ZIP**. Extract the archive and open a terminal in the unzipped folder.

## 5. Install Docker

Windows:

```powershell
winget install --id Docker.DockerDesktop -e
```

macOS:

```bash
brew install --cask docker-desktop
```

Linux: install Docker Engine and the Docker Compose plugin as shown on [docs.docker.com/engine/install](https://docs.docker.com/engine/install/) for your distribution. Then let your user run Docker, and sign out and in again:

```bash
sudo usermod -aG docker $USER
```

The Docker Desktop download pages are [for Windows](https://docs.docker.com/desktop/setup/install/windows-install/) and [for Mac](https://docs.docker.com/desktop/setup/install/mac-install/).

**Windows and macOS:** start **Docker Desktop** and wait until it says **Engine running**. On Windows it may ask you to restart once. You do not need a Docker account.

**Run in:** a new terminal, any folder.

```bash
docker compose version
```

**Expected result:** `Docker Compose version v2.` followed by the remaining version number.

## 6. Start KnowledgeBridge

**Run in:** the project folder.

Windows (PowerShell):

```powershell
.\start.ps1
```

macOS or Linux:

```bash
./start.sh
```

The initial startup performs three operations:

1. It creates the configuration file `deploy/docker/.env` with unique, securely generated credentials: a database password, a master key and a one-time **setup token**. This file remains on the host and is excluded from version control.
2. It builds the four components. This takes 10 to 20 minutes the first time; subsequent startups take seconds.
3. It waits until all four components are healthy, then opens **[https://localhost](https://localhost)** in your browser.

**Expected result:** `KnowledgeBridge is running at https://localhost`.

**Windows:** if PowerShell says the script "is not digitally signed", allow local scripts for your account once, then run `.\start.ps1` again:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

If a prerequisite is missing, the start script stops, identifies it, and explains how to resolve it, with a reference to the relevant step of this guide. To see everything at once, without changing anything, run `.\start.ps1 -Check` (Windows) or `./start.sh --check` (macOS, Linux).

## 7. Configure the local certificate

The browser displays a warning with **"Your connection isn't private"**, because the application generated a local certificate for the name `localhost`. Two options are available:

- **Quick:** select **Advanced**, then **Continue to localhost**. The warning may reappear.
- **Permanent:** trust the certificate on this computer with the commands below, then restart the browser.

**Run in:** the project folder.

Windows (PowerShell). Windows asks once whether to install the certificate; select **Yes**.

```powershell
docker compose -f deploy/docker/compose.yml --env-file deploy/docker/.env cp web:/data/caddy/pki/authorities/local/root.crt .\caddy-root.crt
Import-Certificate -FilePath .\caddy-root.crt -CertStoreLocation Cert:\CurrentUser\Root
```

macOS:

```bash
docker compose -f deploy/docker/compose.yml --env-file deploy/docker/.env cp web:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt
sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain caddy-root.crt
```

Linux:

```bash
docker compose -f deploy/docker/compose.yml --env-file deploy/docker/.env cp web:/data/caddy/pki/authorities/local/root.crt ./caddy-root.crt
sudo cp caddy-root.crt /usr/local/share/ca-certificates/caddy-root.crt
sudo update-ca-certificates
```

This certificate is valid only for this computer. A server with a public domain name (Step 25) gets a public certificate automatically and needs none of this.

## 8. Create an administrator account

1. Open **[https://localhost](https://localhost)**. The home page describes the product. Select **Sign in**.
2. Select **Create the first administrator**.
3. Enter your name, your email address and a strong password.
4. Enter the **setup token**. Retrieve it from the configuration file yourself (**Run in:** the project folder):

Windows (PowerShell):

```powershell
Select-String -Path deploy\docker\.env -Pattern '^KB_SETUP_TOKEN='
```

macOS or Linux:

```sh
grep '^KB_SETUP_TOKEN=' deploy/docker/.env
```

Copy only the text after the `=` sign. Never paste the token into a chat, an email or a ticket.

5. Select **Create and sign in**.

![The sign-in page](screenshots/guide/02-sign-in.png)

Store the setup token securely. The sign-in link **Lost the administrator? Replace it** asks for it if you ever lose the administrator account (see Step 26). On a company server, turn that link off once you are set up: set `KB_SETUP_RECOVERY=false` in `deploy/docker/.env` and start the application again.

## 9. Configure account security

Every account requires a second authentication factor. On your first sign-in, KnowledgeBridge prompts you to configure one:

- an **authenticator app** such as Microsoft Authenticator, Google Authenticator, 1Password or Bitwarden: scan the QR code and enter the displayed six-digit code; or
- a **passkey**: Windows Hello, Touch ID, a security key or your phone.

It then shows **backup codes**. Save them in a password manager. Each code can be used once, if you lose your phone.

You can manage these options later under **Settings**, then **Security**.

![Security settings](screenshots/guide/15-security.png)

**Installation is complete.** KnowledgeBridge is running and you are signed in as the administrator.

# Part 2. Initial configuration

## 10. AI models

Answers are generated by an AI model that you choose. KnowledgeBridge works with OpenAI-compatible services, Anthropic, Google Gemini, OpenRouter, Ollama and other local model servers.

1. Obtain an API key from your provider, for example at [openrouter.ai/keys](https://openrouter.ai/keys), which offers many models with one key. To run models on this computer for free instead, install [Ollama](https://ollama.com/download).
2. In KnowledgeBridge, open **AI models** (the sparkle icon in the sidebar) and select **Add model**.
3. Select the provider, paste the key, select a model and select **Save**. The application validates the key first, then stores it encrypted. It is never shown again.
4. Select the star next to the model to make it the default.

![Adding an AI model](screenshots/guide/08-add-model.png)

## 11. Upload knowledge

1. Open **Knowledge** (the book icon) and select **Add knowledge**.
2. Drag and drop files or folders, or type a note. To try it out, use the sample files in the project's `test-documents` folder.
3. Select **Add knowledge**. Each item shows its progress. When it says **Completed**, answers can use it.

Audio and video files are turned into text on this computer. The upload returns immediately and the transcription runs in the background. Open **Work in progress** (the bell at the bottom right) to follow each step, see how long it has taken, and pause or resume it.

![Adding knowledge](screenshots/guide/06-add-knowledge.png)

## 12. Submit your first question

Open the chat (the pencil icon), type a question about what you uploaded and press **Enter**. Every statement in the answer has a numbered source. Select the number to open the exact passage, page or time in the recording.

![An answer with its sources](screenshots/guide/04-answer.png)

## 13. Configure users and groups

1. Open **Access** (the people icon; administrators only).
2. To add one person, open **People** and select **Add person**. To let all colleagues sign up automatically, add your company's email domain under **Domains**.
3. Open **Groups** to organize who sees what. Each group has its own knowledge. People see only the knowledge of their groups, and their answers use only that knowledge.

## 14. Plugins

Open **Plugins** (the plug icon) to bring in knowledge from Confluence, GitHub, Google Drive, Microsoft Teams, Slack, Jira, Outlook, OneDrive, SharePoint, Gmail, any REST API, or MCP servers such as Notion and Linear. Turn a plugin on, connect the account and select what to sync.

![Plugins](screenshots/guide/09-plugins.png)

**Configuration complete.** The [User Manual](USER_MANUAL.md) documents every screen. Part 3 applies to developers only.

# Part 3. Development environment

Do this part only if you want to change the code. In development mode the backend and the web application run directly on your computer, so a change shows up immediately.

## 15. Install developer tools

You need:

- **Java (JDK) 21**, Temurin build: [adoptium.net](https://adoptium.net/temurin/releases/?version=21)
- **Maven 3.9** or newer: [maven.apache.org/download.cgi](https://maven.apache.org/download.cgi)
- **Node.js** 22.22 or newer (includes npm): [nodejs.org/en/download](https://nodejs.org/en/download)
- optional: **Visual Studio Code**: [code.visualstudio.com](https://code.visualstudio.com/download)

**Windows. Run in:** PowerShell (not as administrator), any folder.

```powershell
winget install --id EclipseAdoptium.Temurin.21.JDK -e
winget install --id OpenJS.NodeJS.LTS -e
```

Maven has no winget package. Install it manually:

1. Download the **Binary zip archive** from [maven.apache.org/download.cgi](https://maven.apache.org/download.cgi).
2. Extract the archive to `C:\DevTools`, so that the folder `C:\DevTools\apache-maven-3.9.11\bin` exists.
3. Open **Start**, type **Edit the system environment variables** and open it. Select **Environment Variables**, select **Path**, select **Edit**, then **New**, and add `C:\DevTools\apache-maven-3.9.11\bin`.
4. Close PowerShell and open it again.

**macOS** (with [Homebrew](https://brew.sh)):

```bash
brew install maven node@22
brew install --cask temurin@21
```

**Linux (Debian-based, apt):**

```bash
sudo apt update
sudo apt install -y curl unzip openssl openjdk-21-jdk maven
```

Install Node.js from [nodejs.org/en/download](https://nodejs.org/en/download), because the distributions' own packages are often too old.

**Check. Run in:** the project folder.

Windows:

```powershell
.\start.ps1 -Check
```

macOS or Linux:

```bash
./start.sh --check
```

**Expected result:** `found` next to java, mvn, node and npm.

## 16. WSL and Linux (Windows)

On macOS or Linux, skip to Step 17.

The search service, GBrain, does not run on Windows itself. On Windows it runs inside **WSL**, a Linux system built into Windows, together with the database. From now on you use two terminals:

- **PowerShell** (Start, then Terminal): for Java, Maven, Node.js, the backend and the web application.
- **Linux (WSL)** (Start, then the distribution, for example Ubuntu-26.04): for PostgreSQL and GBrain.

**Run in:** PowerShell **as administrator** (right-click Terminal and select **Run as administrator**), any folder.

```powershell
wsl --install -d Ubuntu-26.04
```

Restart Windows when asked. Linux then opens and asks for a new Linux user name and password. They are separate from your Windows account; Linux asks for this password whenever a command starts with `sudo`.

If `Ubuntu-26.04` is not offered, list the available versions and install the newest long-term-support version (24.04 also works). Write down its exact name; Step 19 needs it.

```powershell
wsl --list --online
```

GBrain runs as a background service, which needs systemd. **Run in:** Linux.

```bash
ps -p 1 -o comm=
```

**Expected result:** `systemd`. If you see something else, enable it:

```bash
printf '[boot]\nsystemd=true\n' | sudo tee /etc/wsl.conf
```

Then run `wsl --shutdown` in PowerShell and open Linux again.

Your Windows folders appear in Linux under `/mnt/c`. For example, `C:\Projects\KnowledgeBridge` is `/mnt/c/Projects/KnowledgeBridge`.

## 17. Configure PostgreSQL

**Run in:** Linux (WSL) on Windows, or a terminal on Linux.

```bash
sudo apt update
sudo apt install -y postgresql git curl unzip openssl
sudo systemctl enable --now postgresql
```

macOS:

```bash
brew install postgresql@18
brew services start postgresql@18
```

Now create the database. **Run in:** the project folder. In Linux, go there first:

```bash
cd /mnt/c/Projects/KnowledgeBridge
```

Select a database password. Type it at the prompt; it is not shown on screen or saved in your history.

```bash
read -rsp "New database password: " DB_PASSWORD && echo && export DB_PASSWORD
bash backend/config/create-db.sh
```

**Expected result:** `DONE`. The `kb` user and the `knowledgebridge` and `knowledgebridge_test` databases now exist. Running it again is safe. Keep the password; Step 19 needs it.

**macOS only.** Homebrew's PostgreSQL runs under your own account. Open it:

```bash
psql postgres
```

Then type these lines one at a time. The second line asks for the new password.

```sql
CREATE ROLE kb LOGIN;
\password kb
CREATE DATABASE knowledgebridge OWNER kb;
CREATE DATABASE knowledgebridge_test OWNER kb;
\q
```

## 18. Configure GBrain

**Run in:** Linux (WSL) on Windows, or a terminal on macOS and Linux, in the project folder.

```bash
curl -fsSL https://bun.sh/install | bash
exec $SHELL
bash backend/scripts/setup-gbrain.sh
```

On macOS, add `--no-service` at the end of the last command.

The script installs GBrain, creates the search index and the two built-in groups (`kb-all` for everyone and `kb-eng` for engineering) with one access token each, and starts the `gbrain-kb` service.

**Expected result:** `Done.` at the end. Running it again is safe.

**Semantic search** finds passages by meaning, not only by matching words. It needs an AI key for GBrain:

1. Open the key file:

```sh
nano ~/.gbrain/kb.env
```

2. Put your key after `OPENROUTER_API_KEY=`.
3. Save with **Ctrl+O** and **Enter**, then leave with **Ctrl+X**.
4. Restart GBrain and check it:

```bash
systemctl --user restart gbrain-kb
curl -s http://127.0.0.1:3131/health && echo
```

**Expected result:** a short status answer, which means GBrain is running.

**Windows:** keep one Linux window open while you work. WSL stops its services when the last Linux window closes.

## 19. Configure environment settings

The development settings live in `backend/config/local.properties`. Git ignores this file, so your values are never uploaded.

**Run in:** the project folder.

Windows (PowerShell):

```powershell
Copy-Item backend\config\local.properties.example backend\config\local.properties
notepad backend\config\local.properties
```

macOS or Linux:

```bash
cp backend/config/local.properties.example backend/config/local.properties
nano backend/config/local.properties
```

Fill in these values:

- `DB_PASSWORD`: the database password from Step 17.
- `GBRAIN_TOKEN`: the `kb-all` token. Print it in Linux with `cat ~/.gbrain/tokens/kb-all.token; echo`.
- `GBRAIN_TOKEN_KB_ENG`: the `kb-eng` token. Print it with `cat ~/.gbrain/tokens/kb-eng.token; echo`.
- `KB_SECRET_KEY`: the master key that encrypts stored passwords and keys. Make one with `openssl rand -base64 32`.
- `KB_GROUPS_SCRIPT`: the full path of `backend/scripts/group-admin.sh`, so administrators can add groups. On Windows use the `/mnt/c/...` form of the path. Leave it empty on macOS.
- `KB_GROUPS_DISTRO` (Windows only): your Linux distribution name from Step 16, for example `Ubuntu-26.04`.
- `KB_GROUPS_RUNNER` (Linux only): `bash`.
- `OPENROUTER_API_KEY` and `KB_CHAT_MODEL` (optional): an AI key and model. You can also add models later in the application (Step 10).
- `KB_REQUIRE_SECOND_FACTOR` (optional): `false` only for a quick local trial. It skips the authenticator for the demo accounts.

Keep the master key safe. If it is lost, every stored key and token must be entered again.

## 20. Run in development mode

**Run in:** the project folder.

Windows (PowerShell). If your Linux distribution is not called `Ubuntu-26.04`, add `-Distro <name>`.

```powershell
.\start.ps1 -Dev
```

macOS or Linux:

```bash
./start.sh --dev
```

This starts PostgreSQL and GBrain, then the backend and the web application, and opens **[http://localhost:5173](http://localhost:5173)**. The first start downloads libraries and takes a few minutes.

**Expected result:** the backend window prints `Started KnowledgeBridgeApplication`, then the sign-in page loads.

Changes to the web application appear in the browser immediately. After changing Java code, stop the backend and start it again.

In development mode the sign-in page also offers **Demo administrator** and **Demo user** buttons, and codes that would normally be emailed are printed in the backend log, marked `[DEV DELIVERY ...]`.

To start the two parts manually instead, open two terminals in the project folder.

Terminal 1, the backend:

```bash
cd backend
mvn spring-boot:run "-Dspring-boot.run.profiles=dev"
```

Terminal 2, the web application:

```bash
cd frontend
npm ci
npm run dev -- --mode spring
```

### Demo mode

To see the screens with sample data, without a backend or database (nothing is saved), you only need Node.js. **Run in:** the project folder.

```bash
cd frontend
npm ci
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) and select **Admin** or **User** on the sign-in page.

## 21. Run quality checks

Run these before you push code or deploy. GitHub runs the same checks on every push.

**Run in:** the project folder.

Backend tests (they use the `knowledgebridge_test` database and never call a paid service):

```bash
mvn -f backend/pom.xml test
```

Web app type check, style check and unit tests:

```bash
cd frontend
npm run typecheck
npm run lint
npm test
```

Production build of the web application (**Run in:** the `frontend` folder):

```bash
npm run build
```

Browser and accessibility tests (**Run in:** the `frontend` folder; the first command is needed only once):

```bash
npx playwright install chromium
npm run test:e2e
```

# Part 4. Operations

## 22. Start and stop services

**With Docker. Run in:** the project folder.

To start, run the command for your system, then open [https://localhost](https://localhost).

Windows:

```powershell
.\start.ps1
```

macOS or Linux:

```bash
./start.sh
```

To stop (your data is kept):

Windows:

```powershell
.\start.ps1 -Stop
```

macOS or Linux:

```bash
./start.sh --stop
```

**Development on Windows.** Open **Linux** and keep it open, then run `.\start.ps1 -Dev` in PowerShell. To stop, close the backend and web app windows.

**Development on macOS or Linux.** Run `./start.sh --dev`. To stop, press **Ctrl+C**.

## 23. Optional features

- **Recordings** (audio and video become searchable text). With Docker this is built in. In development, install [ffmpeg](https://ffmpeg.org/download.html) (Windows: `winget install --id Gyan.FFmpeg -e`) and [Python 3.12](https://www.python.org/downloads/), then create the Python environment shown below.
- **Text from images and scanned PDFs (OCR).** Built in with Docker and on Windows. On Linux run `sudo apt install tesseract-ocr`; on macOS run `brew install tesseract`.
- **More precise ordering of passages (local re-ranking).** Uses the same Python environment as recordings. The backend starts the application automatically.
- **Email** for sign-in codes and invitations. Fill in the `KB_SMTP_` settings.
- **Public API and MCP**, so scripts, the SDKs in the `sdk` folder and AI tools can use KnowledgeBridge. Set `KB_PUBLIC_API_ENABLED=true` and `KB_MCP_SERVER_ENABLED=true`.

The Python environment for recordings and re-ranking in development. **Run in:** the project folder.

Windows:

```powershell
python -m venv tools\media\.venv
tools\media\.venv\Scripts\python -m pip install -r tools\media\requirements.txt
```

macOS or Linux:

```bash
python3 -m venv tools/media/.venv
tools/media/.venv/bin/python -m pip install -r tools/media/requirements.txt
```

Start the backend again afterwards.

## 24. Updates and backups

**Run in:** the project folder. Do the steps in this order.

1. Back up the database. Do this before every update.

```sh
docker compose -f deploy/docker/compose.yml --env-file deploy/docker/.env exec -T db pg_dump -U kb -Fc knowledgebridge > knowledgebridge.dump
```

2. Get the new code:

```sh
git pull
```

3. Rebuild and restart with `.\start.ps1` (Windows) or `./start.sh` (macOS, Linux).
4. Check that all four components are running:

```sh
docker compose -f deploy/docker/compose.yml --env-file deploy/docker/.env ps
```

To follow the backend's log while it runs:

```bash
docker compose -f deploy/docker/compose.yml --env-file deploy/docker/.env logs -f backend
```

**Careful:** `docker compose down -v` deletes **all data**, including every account and upload. Use it only to throw away a trial installation.

How to restore a backup, change the master key and more: [operations.md](operations.md).

## 25. Server deployment

1. On the server, do Steps 3, 4 and 5. On Linux, install Docker Engine.
2. Point your domain name (for example `kb.example.com`) at the server's public address, and open ports 80 and 443 in the server's firewall.
3. **Run in:** the project folder on the server. Run `./start.sh` once; it creates `deploy/docker/.env`.
4. In `deploy/docker/.env`, set `KB_SITE_ADDRESS=kb.example.com` and `KB_SETUP_RECOVERY=false`.
5. Run `./start.sh` again.

The server then gets a free HTTPS certificate from Let's Encrypt and renews it automatically. After you create the administrator (Step 8), delete the `KB_SETUP_TOKEN` line from `deploy/docker/.env` and run `./start.sh` once more.

Windows servers without Docker can run KnowledgeBridge as Windows services: see [deploy/windows/README.md](../deploy/windows/README.md).

# Part 5. Troubleshooting

## 26. Troubleshooting common issues

Each entry lists the symptom, its cause and the fix. Many fixes start from the log of the four services.

**Run in:** the project folder.

```bash
docker compose -f deploy/docker/compose.yml --env-file deploy/docker/.env logs --tail 80
```

### Script Signing Error

- **Symptom:** PowerShell reports that `start.ps1` is not digitally signed.
- **Cause:** the default PowerShell policy blocks local scripts.
- **Fix:** allow local scripts for your account once, then run `.\start.ps1` again.

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

### Docker Not Running

- **Symptom:** `docker` is not recognized, or the terminal cannot connect to the Docker daemon.
- **Cause:** Docker Desktop is closed or still starting.
- **Fix:** start Docker Desktop, wait for **Engine running**, then run the start script again.

### Docker Permission Error (Linux)

- **Symptom:** "permission denied" on the Docker socket.
- **Cause:** your user is not in the `docker` group.
- **Fix:** add the user to the group, then sign out and in again.

```bash
sudo usermod -aG docker $USER
```

### Unhealthy Containers

- **Symptom:** the start script reports that the containers did not become healthy.
- **Cause:** usually a port that another program already uses, or a wrong setting.
- **Fix:** read the log (top of this step). If port 443 is in use, set another port in `deploy/docker/.env`, for example `KB_HTTPS_PORT=8443`, and start again.

### Database Password Mismatch

- **Symptom:** the backend stops with "password authentication failed".
- **Cause:** the database was created earlier with a different password, for example after the project folder (and with it `deploy/docker/.env`) was deleted while Docker kept its stored data.
- **Fix, trial installation:** in Docker Desktop open **Volumes**, delete the six volumes whose names start with `knowledgebridge_`, then run the start script again. This deletes all stored data.
- **Fix, development:** make `DB_PASSWORD` in the configuration file match Step 17, or set a new password in `psql` with `\password kb`.

### GBrain Restart Loop

- **Symptom:** the `gbrain` container is unhealthy and restarts repeatedly.
- **Cause:** an older version of its start script tried to recreate a removed group.
- **Fix:** get the current code (Step 24) and run the start script again. Stored data is kept. Its messages are available with:

```bash
docker compose -f deploy/docker/compose.yml --env-file deploy/docker/.env logs gbrain
```

### Certificate Warning

- **Symptom:** the browser shows "Your connection isn't private" for [https://localhost](https://localhost).
- **Cause:** the local certificate is not yet trusted by this computer.
- **Fix:** continue to the site, or trust the certificate once as described in Step 7.

### Bad Gateway

- **Symptom:** "Bad gateway" right after starting.
- **Cause:** the backend is still starting.
- **Fix:** wait one minute and reload the page.

### Blank Page After Update

- **Symptom:** a page stays blank after an update.
- **Cause:** the browser kept the previous version of the page.
- **Fix:** reload the page once.

### Rejected API Key

- **Symptom:** "The AI provider rejected the API key".
- **Cause:** the key was deleted, disabled or mistyped at the provider, or belongs to another provider.
- **Fix:** create a new key with the provider, open **AI models**, select **Edit** on the model, paste the key, save, and select **Test connection**.

### Keyword-Only Search

- **Symptom:** search finds only exact words, not similar meanings.
- **Cause:** GBrain has no AI key for semantic search.
- **Fix:** add `OPENROUTER_API_KEY` to `~/.gbrain/kb.env` (Step 18), restart `gbrain-kb`, then select **Access**, **System**, **Re-index**.

### Lost Administrator Access

- **Symptom:** the only administrator has lost both their email access and their password.
- **Cause:** no other administrator exists to reset the account.
- **Fix:** on the sign-in page select **Lost the administrator? Replace it**, enter the setup token (Step 8) and the new administrator's details. **Move the current administrators to Trash** signs the old accounts out. This option works only while `KB_SETUP_RECOVERY=true`.

### Locked Administrator Account

- **Symptom:** sign-in is refused although the password is correct.
- **Cause:** too many incorrect password attempts were entered.
- **Fix:** wait 15 minutes, or follow [operations.md](operations.md).

### Search Errors (Development)

- **Symptom:** answers fail with a search error in development mode.
- **Cause:** GBrain is not running. On Windows, every Linux window was probably closed.
- **Fix:** in Linux, restart GBrain and check it.

```bash
systemctl --user restart gbrain-kb
curl -s http://127.0.0.1:3131/health && echo
```

### Sample Data Shown (Development)

- **Symptom:** the web application shows sample data instead of your own.
- **Cause:** the web application was started without the backend connection.
- **Fix:** start with `.\start.ps1 -Dev` (Windows) or `./start.sh --dev` (macOS, Linux).

### Maven or Java Not Found (Development)

- **Symptom:** `mvn` or `java` is not recognized.
- **Cause:** the terminal was opened before the tool was installed, or the tool is not on the Path.
- **Fix:** close and reopen the terminal, then run `.\start.ps1 -Check`.

### npm EPERM Error (Windows)

- **Symptom:** `npm ci` fails with EPERM.
- **Cause:** another development or test server still holds a file.
- **Fix:** close that window and run the command again.

### Transcription Queue Delay

- **Symptom:** a recording waits a long time before transcription starts.
- **Cause:** recordings are transcribed one at a time.
- **Fix:** none needed. **Work in progress** shows its place in the queue and the time taken so far.

Backups, restoring and the master key are covered in [operations.md](operations.md).
