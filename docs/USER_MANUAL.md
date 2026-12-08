# KnowledgeBridge User Manual

Product overview, administration, user workflows, technical architecture, and development reference.

## Introduction

KnowledgeBridge is an enterprise knowledge assistant. Users submit questions in plain language and receive answers generated exclusively from the company's own documents, recordings, plugins and notes, with a source for every statement. Each user sees only content permitted by their access groups.

This manual is organized into five parts:

- **[Part 1. Project overview](#part-1-project-overview):** the business problem, product approach, and key features.
- **[Part 2. Administrator guide](#part-2-administrator-guide):** everything an administrator sets up and maintains.
- **[Part 3. User guide](#part-3-user-guide):** how members ask questions and verify answers.
- **[Part 4. Technical design](#part-4-technical-design):** the architecture and the primary internal workflows.
- **[Part 5. Development](#part-5-development):** the repository structure and extension points.

To install and start KnowledgeBridge, follow the [Setup Guide](SETUP.md) first. The source code is at [github.com/Raghava92/KnowledgeBridge](https://github.com/Raghava92/KnowledgeBridge).

![An answer with its sources](screenshots/guide/04-answer.png)

## Contents

**Part 1. Project overview**

1. [Problem statement](#1-problem-statement)
2. [Capability comparison](#2-capability-comparison)
3. [Key features](#3-key-features)
4. [User roles](#4-user-roles)

**Part 2. Administrator guide**

5. [Administrator responsibilities](#5-administrator-responsibilities)
6. [Knowledge management](#6-knowledge-management)
7. [Transcription](#7-transcription)
8. [AI models](#8-ai-models)
9. [Plugins](#9-plugins)
10. [Access control](#10-access-control)
11. [Security and recovery](#11-security-and-recovery)
12. [Analytics](#12-analytics)
13. [Review queues](#13-review-queues)
14. [Maintenance](#14-maintenance)

**Part 3. User guide**

15. [Sign in](#15-sign-in)
16. [Ask questions](#16-ask-questions)
17. [Verify answers](#17-verify-answers)
18. [Collections and notes](#18-collections-and-notes)
19. [Personalization](#19-personalization)
20. [Account and usage](#20-account-and-usage)

**Part 4. Technical design**

21. [Technology stack](#21-technology-stack)
22. [Architecture](#22-architecture)
23. [Ingestion pipeline](#23-ingestion-pipeline)
24. [Answer pipeline](#24-answer-pipeline)
25. [Permission model](#25-permission-model)
26. [Entity linking](#26-entity-linking)
27. [Security architecture](#27-security-architecture)
28. [Data storage](#28-data-storage)
29. [Integration interfaces](#29-integration-interfaces)
30. [Performance](#30-performance)

**Part 5. Development**

31. [Developer reference](#31-developer-reference)
32. [Development process](#32-development-process)
33. [Glossary](#33-glossary)
34. [References](#34-references)

# Part 1. Project overview

## 1. Problem statement

Company knowledge is scattered across file shares, wikis, chat channels, meeting recordings and other tools. People spend hours looking for an answer that already exists somewhere or ask a colleague who has to look it up again. General AI chat assistants generate natural-language answers, but they cannot say where an answer came from, they sometimes invent facts, and they do not know user access permissions.

KnowledgeBridge is built on three principles:

- **Grounded answers.** The AI model may use only the passages retrieved by the server. Each statement cites a passage, and the server checks each quote verbatim before the answer is shown.
- **Permission-aware retrieval.** Search runs only in the access groups the person belongs to. A passage the person may not read is never found, so it can never reach the AI model.
- **Explicit knowledge gaps.** When the available knowledge does not support an answer, the assistant reports the gap and offers to ask an expert, rather than generating unsupported answers.

## 2. Capability comparison

- **A direct answer in plain language:** General AI Chat: Yes; File Search: No, a list of files; KnowledgeBridge: Yes.
- **Every statement linked to the exact passage:** General AI Chat: No; File Search: No; KnowledgeBridge: Yes, checked word for word.
- **Respects who may read what:** General AI Chat: No; File Search: Partly; KnowledgeBridge: Yes, before search.
- **Says "not found" instead of guessing:** General AI Chat: Rarely; File Search: Not applicable; KnowledgeBridge: Yes, and opens a request.
- **Meetings and videos searchable:** General AI Chat: No; File Search: No; KnowledgeBridge: Yes, transcribed on your server.
- **Data stays on your own server:** General AI Chat: No; File Search: Yes; KnowledgeBridge: Yes.
- **Choose AI models and see the cost:** General AI Chat: No; File Search: Not applicable; KnowledgeBridge: Yes, per request.

It is also **open and self-hosted**: a single command starts it on a laptop or a server, all data stays in your own PostgreSQL database, and every part can be extended (Part 5).

## 3. Key features

- **Ask.** Questions and follow-ups that remember the conversation. Select a tone, use deep thinking for hard questions, and type `@` to limit a question to certain folders, files or plugins. Chats are kept and can be exported as Markdown, Word, PDF, CSV or JSON.
- **Search.** Search mode lists matching passages without writing an answer. Exact patterns such as `re:"INV-\d{6}"` and `#entity` filters also work.
- **Knowledge.** Files, folders and archives (ZIP, 7z, TAR). Audio and video are transcribed on the server, and images and scans are read with OCR. Folders, duplicate detection, retrieval locks and a Trash with restore.
- **Plugins.** Sync from Confluence, Jira, GitHub, Google Drive, Gmail, Microsoft Teams, Outlook, OneDrive, SharePoint, Slack and any REST API. MCP servers such as Notion and Linear answer live.
- **AI models.** Any OpenAI-compatible service, Anthropic, Gemini, OpenRouter, Hugging Face, Ollama and local models. Tokens and cost are measured for every request, with health checks, automatic fallback and spending limits per group.
- **Access.** People, groups (each with its own search index), allowed email domains, open sign-up, single sign-on (Google, Microsoft, Okta) and an audit trail.
- **Security.** A second sign-in factor by default, passkeys, backup codes, strong password hashing (Argon2id), encryption of every stored key with key rotation, and a fresh check before sensitive actions.
- **Productivity.** Collections, a notebook with a rich editor, reminders, knowledge requests to experts, source reviews and notifications.
- **Analytics.** Questions, answers and knowledge gaps; tokens, cost and speed per person, group and model.
- **Developer integrations.** A REST API, TypeScript and Python SDKs, an MCP server for AI tools, signed webhooks and multi-step agents.
- **Interface and accessibility.** Light and dark themes, a frosted-glass or plain style, fonts, text size and spacing, keyboard shortcuts, slash commands, and WCAG 2.1 AA accessibility.

![The chat page](screenshots/guide/03-chat.png)

## 4. User roles

- **Administrator:** sets up AI models, knowledge, plugins, users and groups; monitors cost and quality; answers requests and reports. See Part 2.
- **User** (an employee): submits questions, verifies sources, maintains notes and collections, requests missing knowledge and connects their own plugin accounts. See Part 3.
- **Knowledge owner:** any user designated as the owner of a source or a request, who maintains that knowledge. See section 13.
- **Developer:** runs, extends and deploys the code. See Part 5 and the [Setup Guide](SETUP.md).

The left bar shows each user only the pages their role allows. Administrators also see **Knowledge**, **AI models**, the **Plugins** settings, **Access** and the workspace-wide **Analytics**.

# Part 2. Administrator guide

## 5. Administrator responsibilities

An administrator keeps knowledge accurate, access permissions accurate, models operational and costs within limits. Use this checklist; each item references the relevant section.

**Initial setup**

1. Create the first administrator with the setup token and add your second factor (Setup Guide, Steps 8 and 9).
2. Add at least one AI model and select the default (section 8).
3. Create groups that match content access permissions, for example Everyone, Engineering and HR (section 10).
4. Add people, or allow your company's email domain (section 10).
5. Upload the first knowledge into the appropriate groups (section 6).
6. Enable the plugins your company uses (section 9).
7. Decide the sign-in rules: second factor, passkeys and single sign-on (section 11).

**Daily**

- Check **Work in progress** for failed uploads or transcriptions, and retry them (sections 6 and 7).
- Answer the knowledge requests assigned to you (section 13).

**Weekly**

- Read **Analytics**: knowledge gaps, failed answers and cost per model (section 12).
- Review chat reports and sources that need attention (section 13).
- Remove duplicates, and move outdated knowledge to Trash or lock it (section 6).

**Monthly**

- Check that each model is healthy, has prices set and is under its spending limit (section 8).
- Review users and groups: remove departed employees and check who is an administrator (section 10).
- Test restoring a backup (section 14).

**Offboarding**

- Remove them under **Access**; their sessions end immediately. Reassign their requests and sources to a new owner (section 10).

## 6. Knowledge management

Open **Knowledge** (the book icon). The list shows every item with its owner, the date it was added, its status, and whether it is locked out of answers. You can filter by status (Completed, Pending, Processing, Failed) or by retrieval access (Unlocked, Locked), and search by title.

![The Knowledge page](screenshots/guide/05-knowledge.png)

### Add knowledge

1. Select **Add knowledge**.
2. Drag and drop files or an entire folder, or write a note.
3. Under **More options**, select the group that may read it, its folder and its sensitivity.
4. Select **Add knowledge**.

Supported types: PDF, Word, Excel, PowerPoint, CSV, JSON, Markdown, text, HTML, images and scans (read with OCR), archives (ZIP, 7z and TAR, whose files are added individually), and audio and video.

![Adding knowledge](screenshots/guide/06-add-knowledge.png)

Every item goes through **Pending**, **Processing** and **Completed**. Only completed, unlocked items can be found in answers. An item that fails shows the reason and a **Retry** action.

### Manage knowledge

- **Organize:** create folders and move items into them. People can limit a question to a folder by typing `@`.
- **Edit:** open the item's menu and select **Edit** to change the title, text, owner or files. Older answers that cited the changed text lose that source.
- **Keep an item out of answers without deleting it:** item menu, **Lock retrieval**. Locked items stay listed but are never searched.
- **Find copies:** page menu, **Duplicates**. Exact copies are found by their content.
- **Remove:** item menu, **Move to Trash**. The Trash keeps items for a limited period and can restore them.
- **Rebuild the search index:** page menu, **Index & search**, or **Access**, **System**, **Re-index**.
- **Sensitive knowledge:** page menu, **Privacy**. Restricted items are sent only to a local model; Confidential items also to models that keep no data.

## 7. Transcription

Audio and video files (MP3, WAV, M4A, MP4, MOV, WEBM and more) are transcribed **on your own server**; the audio never goes to a cloud service. The transcript keeps the times, so a source opens the recording at the relevant timestamp.

When you add a recording, the dialog closes immediately and the upload continues in the background. Open **Work in progress** (the bell at the bottom right) to monitor its progress. Each recording goes through four steps:

1. **Queued:** waiting for processing. One recording is transcribed at a time, so the panel shows how many are ahead.
2. **Extracting audio** (video) or **Preparing audio** (audio): the audio track is extracted and converted for the speech model.
3. **Transcribing:** the speech model converts audio to text. The progress bar updates during processing, for example "12:30 of 21:05 transcribed, 59%".
4. **Searchable:** the transcript is indexed and can be found in answers.

A timer shows how long the current run has taken. The time depends on the computer: a high-performance processor transcribes an hour of speech in a few minutes, a lower-performance laptop takes longer. **Pause** (the pause icon) stops a transcription and keeps the part already done; **Resume** (the play icon) continues where it stopped.

## 8. AI models

Open **AI models** (the sparkle icon). Each card is one model, with its provider, whether it is enabled and offered to people, and its measured speed and price.

![AI models](screenshots/guide/07-models.png)

### Add a model

1. Select **Add model**.
2. Select the provider: OpenRouter, OpenAI, Anthropic (Claude), Google Gemini, Hugging Face, Ollama (local), a Hugging Face GGUF model through Ollama, or **Custom** for your own or a company service.
3. Enter a display name, the provider's model ID and the API key.
4. Select **Save**. The application validates the key first, then stores it encrypted. It is never shown again.

![Adding a model](screenshots/guide/08-add-model.png)

### Model management

- **Choose the default:** under **Defaults**, pick a model directly, or select the fastest or cheapest measured over 7, 30 or 90 days.
- **Control who can use a model: Enabled** turns it on; **Available to users** allows users to pick it in the chat.
- **Set prices:** enter the input, output and cache prices per million tokens, so Analytics can show the cost. Leave them unknown if you do not know them.
- **Copy a setup: Duplicate setup** makes a copy that is disabled. Enter its key again before enabling it.
- **Order the menu:** give each model a position and save the order.
- **Fallback:** when a provider fails repeatedly, requests move to the next healthy model automatically.
- **Spending limit:** set a monthly limit per group under **Access**, **Groups**. The group's AI requests stop at the limit.
- **Remove:** model menu, **Move to Trash**. It can be restored.

**Model selection.** For everyday answers a small, fast model is usually enough. Enable a larger one for **Deep thinking**. Keep a local model (Ollama) if some knowledge is marked Restricted (section 6).

## 9. Plugins

Open **Plugins** (the plug icon). It has four tabs:

- **Plugins:** company tools.
- **Channels:** ask KnowledgeBridge from Teams or Slack.
- **Connectors:** any REST API, without code.
- **Developers:** API tokens, the MCP server and webhooks.

![Plugins](screenshots/guide/09-plugins.png)

There are five kinds of plugin:

- **Sync plugins** read a source on a schedule, as the account that authorized the connection, and add retrieved content to Knowledge. Examples: Google Drive, OneDrive, SharePoint, Confluence, Jira, GitHub, Slack, Teams, Gmail and Outlook.
- **REST connectors** describe an API with a template (address, paging and fields), so no code is needed. Examples: WordPress, SharePoint lists, Asana and any JSON API.
- **MCP plugins** answer live through their own search; no content is imported into Knowledge. Examples: Notion, Linear and Hugging Face.
- **Channels** let people ask from a chat app: Teams and Slack.
- **Webhooks** send signed events to your other systems, such as `document.indexed`, `document.failed` and `answer.gap`.

As an administrator you **turn on** a plugin and select the permitted synchronization scope. Each user then **connects their own account**; an administrator's account is never used in their place. Check the status and the last sync on each card, because settings alone do not prove the connection works. Disabling a plugin does not delete previously imported content.

## 10. Access control

Open **Access** (the people icon). Its tabs are **People**, **Groups**, **Domains**, **Single sign-on**, **System** and **Trash**.

- **Add a person: People**, **Add person**. Enter the name, email, role (User or Administrator) and groups.
- **Let colleagues sign up by themselves:** under **Domains**, allow your company's email domain. New people join the default group.
- **Create a group: Groups**, **Add group**. Each group gets its own search index, so its knowledge is fully separate.
- **Put people in a group:** open the group and select **Add people**.
- **Change a role:** the user's menu, **Edit person**, **Role**. Always keep at least two administrators.
- **Help someone who is locked out:** the user's menu offers **Unlock account**, **Set a new password**, **Reset sign-in methods** and **Sign out everywhere**.
- **Set a spending limit: Groups**, the group's menu, **Set spending limit**.
- **Remove a person:** the user's menu, **Move to Trash**. Their sessions end immediately; restore them from **Trash** if needed.
- **Single sign-on:** Google, Microsoft Entra ID or Okta, with the client details from your identity provider.
- **System health: System** shows the database, search index and transcription status, and offers **Re-index**.

**Guideline:** a user may access an item only if they are in that item's group. Put company-wide knowledge in the group everyone belongs to, and sensitive knowledge in a small group.

## 11. Security and recovery

Open **Settings**, then **Security**, for your own sign-in methods and, as an administrator, the workspace rules.

![Security settings](screenshots/guide/15-security.png)

- **Second factor for everyone** (recommended: on, the default): an authenticator app, passkey or SMS code after the password.
- **Passkeys** (recommended: on): sign in with Windows Hello, Touch ID, a phone or a security key.
- **Hardware keys only** (for high-security teams): accept only verified FIDO2 security keys as passkeys.
- **Backup codes:** one-time codes for loss of access to a phone. Each user should save theirs.
- **Confirmations** (off by default): ask again for the password or a code before sensitive actions.
- **Session limits** (keep them): administrators are signed out sooner, and after a shorter idle time.

**Administrator recovery.** After repeated incorrect password attempts an account is locked for 15 minutes. If the only administrator has lost both their email and password, the sign-in page offers **Lost the administrator? Replace it**. It creates a new administrator with the **setup token** from the server's configuration file and can move the old ones to Trash. It works only while `KB_SETUP_RECOVERY=true`; disable it on company servers once you have two administrators.

Everything sensitive (sign-ins, role changes, key changes, deletions) is written to a signed **audit trail**, which can be exported and checked offline.

## 12. Analytics

Open **Analytics** (the chart icon). Administrators see the whole workspace; users see only their own usage.

![Analytics](screenshots/guide/12-analytics.png)

- **Overview:** questions, answers, success rate, typical response time, tokens and cost for the chosen period.
- **Requests:** every request with its model, tokens, time and result.
- **Models:** calls, speed, tokens and cost per model. Compare them before choosing a default.
- **People:** search for one person and see their usage and cost.
- **Health:** failed answers by reason: Nothing found, Model said "not in the documents", Quote did not match, and Unreadable reply.
- **Activity:** usage by day, week or month, with an estimator to plan a workload.

Select 7, 30 or 90 days, or all dates, and export any report. Questions marked **Nothing found** are **knowledge gaps**: the best list of what to upload next. Costs are estimates from the prices you set, not invoices.

## 13. Review queues

Open **Collections** (the books icon). Besides each user's own history and notes, it holds the shared work queues.

![Requests and reviews](screenshots/guide/13-workspace.png)

- **Requests** are questions the knowledge could not answer, sent to an owner. Upload or point to a source that answers it, then select **Resolve** with that source.
- **Reviews** are sources with an owner and a review date. Open the source, check it, select **Mark reviewed** or mark it **Outdated**, and set the next date.
- **Chat reports** (under Analytics) are answers or sources someone flagged. Read the chat, then choose **Investigate**, **Confirm**, **Resolve** or **Dismiss** with a note.

Never resolve a request with an answer that has no source, or with a source the person who asked cannot read.

## 14. Maintenance

These run in a terminal in the project folder. The [Setup Guide](SETUP.md), Step 24, explains them in order.

Back up the database:

```bash
docker compose -f deploy/docker/compose.yml --env-file deploy/docker/.env exec -T db pg_dump -U kb -Fc knowledgebridge > knowledgebridge.dump
```

Update to new code: back up first, then get the code and start again.

```bash
git pull
.\start.ps1
```

Check that everything is running: open **Access**, **System**, or run:

```bash
docker compose -f deploy/docker/compose.yml --env-file deploy/docker/.env ps
```

- **Restore drill:** restore the backup into a test database once a month, as described in [deploy/BACKUPS.md](../deploy/BACKUPS.md).
- **Change the master key:** re-encrypts every stored key without entering them again. See [operations.md](operations.md).
- **Keep secrets out of chats:** never paste keys or passwords into questions, notes or reports.

# Part 3. User guide

## 15. Sign in

1. Open the address your administrator gave you, for example `https://kb.example.com`. The home page describes the product.
2. Select **Sign in**.
3. Sign in with your email and password, an email code, a passkey, or your company account (single sign-on), whichever your workspace offers.
4. The first time, set up a second factor: scan the QR code with an authenticator app, or add a passkey.
5. Save the backup codes it shows in a password manager.

![The home page](screenshots/guide/01-home.png)

## 16. Ask questions

Open **New chat** (the pencil icon), type a question and press **Enter**. Ask follow-ups in the same chat; it remembers the conversation. Start a **New chat** for a different topic.

The menu above the question box offers these choices:

- **AI or Search:** AI writes an answer with sources; Search lists matching passages without writing an answer.
- **Model:** one of the models your administrator allowed. The default is marked.
- **Tone:** Balanced, Professional, Detailed, Save tokens (shortest) or Cheerful. The tone changes the style, never the need for sources.
- **Deep thinking:** for complex questions with several parts. It searches more widely and checks each part.
- **Entity search:** uses known people, projects and teams to find better passages.

In the question box you can also type:

- `@` to limit the question to a folder, a file, a chat, a note or a plugin;
- `/` (in an empty box) for slash commands such as `/mode`, `/models`, `/tone`, `/rem`, `/theme`, `/usage` and `/help`.

Keyboard shortcuts:

- **Enter:** send.
- **Ctrl+Enter:** new line. The send key can be changed in Settings.
- **Ctrl+K:** go to the question box.
- **Ctrl+Shift+K:** search everything: chats, notes, reminders, knowledge and settings.
- **Ctrl+Q:** open the query settings.

## 17. Verify answers

Every sentence that states a fact carries a numbered source. Select a source to see the exact passage and its page or time, and select **Open source** to read the original. The **Citations** list below the answer shows every source used, with its owner.

![Reading an answer](screenshots/guide/04-answer.png)

If the available knowledge does not support an answer, KnowledgeBridge reports the gap rather than generating unsupported answers. Select **Request missing knowledge** to send the question to someone who knows.

Under each question and answer you can **copy**, **save to a collection**, **edit and resend**, **exclude from export** or **report** a problem. **Export** saves the whole chat as Markdown, Word, PDF, CSV, text or JSON.

Check the original source before an important decision. Answers come from your company's knowledge, but the AI that writes them can still misread it.

## 18. Collections and notes

Open **Collections** (the books icon). Its tabs are:

- **History:** your chats. Search, rename, export or delete them.
- **Notebook:** notes in a rich editor with headings, lists, to-do boxes, tables and code.
- **Prompts:** questions you reuse.
- **Requests**, **Reviews** and **Reports:** see section 13.

![Collections](screenshots/guide/16-collections.png)

**Reminders.** In the question box, type a reminder and press **Enter**. For example:

```sh
/rem "send report" 5 min
/rem "stand up" 1 hr 30 min
/rem the vendor call 4 Dec at 5 pm
```

A due reminder appears at the bottom right and stays in **Notifications** (the bell in the sidebar). In a note, the bell button sets a reminder for that note.

## 19. Personalization

Open **Settings** (the gear icon).

![Settings](screenshots/guide/14-settings.png)

- **Appearance:** theme (light, dark or follow the system), the frosted-glass style on or off, font, text size, weight, contrast, icon size, and text and element spacing.
- **Security:** your password, second factor, passkeys, backup codes and recovery email.
- **Preferences:** how a new chat starts (mode, model, tone, entity search), the send key, and every keyboard shortcut.
- **Guide:** the built-in guide, also under **Help**.

The sun icon at the top right switches between light and dark at any time. Settings are saved to your account.

## 20. Account and usage

- **Account** (the person icon at the bottom left) shows your name, job title and picture, your sign-in methods and this device's session, with **Sign out**.
- **Analytics** shows your own questions, models and tokens for 7, 30 or 90 days. Costs and other people's usage are visible only to administrators.
- **Help** opens the built-in guide, with step-by-step pages for every task.

![Help](screenshots/guide/18-help.png)

# Part 4. Technical design

## 21. Technology stack

- **Web app:** Technology: React 19, TypeScript, Vite, React Router, TanStack Query, React Hook Form with Zod, TipTap, pdf.js; Rationale: Strict types end to end, fast builds, every server response checked.
- **Backend:** Technology: Java 21, Spring Boot 4.2, Spring Security, Flyway; Rationale: Mature security, clear structure, long-term support.
- **Database:** Technology: PostgreSQL 18 (16 or newer works); Rationale: The single source of truth, with full-text search and transactions.
- **Search index:** Technology: GBrain, pinned to a tested version, on Bun; Rationale: Search by meaning and keywords, one separate source per group.
- **Documents:** Technology: Apache PDFBox, Apache POI, Commons CSV, Tesseract or Windows OCR; Rationale: Text, tables and scans read on the server.
- **Recordings:** Technology: ffmpeg and faster-whisper (runs locally); Rationale: Audio never leaves the server.
- **Re-ranking:** Technology: A local cross-encoder (ONNX); Rationale: More precise ordering of passages, on the server.
- **Sign-in:** Technology: Argon2id, WebAuthn passkeys, TOTP authenticators; Rationale: Modern sign-in that resists phishing.
- **Delivery:** Technology: Docker Compose, Caddy (HTTPS), GitHub Actions; Rationale: One command to run, automatic certificates, tested releases.

## 22. Architecture

```mermaid
flowchart LR
  user([Person in a browser])
  tools([Scripts, SDKs, AI tools])
  caddy[Caddy: HTTPS and the web app]
  api[Backend: REST API and MCP server]
  ingest[Ingestion]
  answer[Retrieval and answers]
  plugins[Plugin sync]
  db[(PostgreSQL: source of truth)]
  gbrain[(GBrain: one search source per group)]
  media[(Media files)]
  llm{{AI model providers}}
  ext{{Company tools}}
  user --> caddy
  tools --> caddy
  caddy --> api
  api --> ingest
  api --> answer
  ingest --> db
  ingest --> gbrain
  ingest --> media
  answer --> gbrain
  answer --> db
  answer --> llm
  ext --> plugins
  plugins --> ingest
```

- **The web app** is a set of static files. Caddy serves it and forwards `/api` and `/mcp` to the backend. The browser never talks to an AI provider or to the search index directly.
- **The backend** does all the work that needs trust: sign-in, permissions, reading files, search, calling AI models, plugins and the audit trail. Its Java packages match the features (`access`, `auth`, `ingest`, `query`, `models`, `integrations`, `media`, `secret` and subsequent versions) under `backend/src/main/java/com/knowledgebridge/`.
- **PostgreSQL** holds everything that lasts: people, groups, documents and their text, chats, settings, the audit trail and encrypted keys. Flyway migrations (`V1` to `V61`) build the tables.
- **GBrain** holds the search index. It can always be rebuilt from PostgreSQL (**Re-index**), so it is treated as a cache, not as the main record.

- **Web app:** Development: http://localhost:5173; Docker: https://localhost (ports 80 and 443).
- **Backend:** Development: http://127.0.0.1:8080; Docker: backend:8080, internal only.
- **PostgreSQL:** Development: 127.0.0.1:5432; Docker: db:5432, internal only.
- **GBrain:** Development: http://127.0.0.1:3131/mcp; Docker: gbrain:3131, internal only.

## 23. Ingestion pipeline

```mermaid
flowchart TD
  upload[Upload: file, folder, archive] --> sniff[Detect the real file type]
  plugin[Plugin sync] --> sniff
  rec[Audio or video] --> audio[ffmpeg: take out the audio]
  sniff --> parse[Parser per type, OCR for scans]
  audio --> transcribe[faster-whisper: timed transcript]
  parse --> md[Markdown with headings, pages and tables]
  transcribe --> md
  md --> store[(PostgreSQL: item, text, hash, group)]
  md --> sections[Sections with a context line]
  sections --> sparse[(Keyword index in PostgreSQL)]
  sections --> summaries[Chapter and item summaries]
  summaries --> index[(GBrain: sections and summaries, in the item's group)]
```

1. **File type.** `FileSniffer` reads the first bytes, so a renamed file is still read correctly.
2. **Reading.** One `DocumentParser` per type turns the file into Markdown. Tables stay tables, PDF pages are marked, and pictures and scanned pages go through OCR.
3. **Recordings.** `MediaService` stores the upload and queues it. One background worker takes out the audio and transcribes it, saving each finished piece, so a paused or interrupted run continues where it stopped.
4. **Sections.** `Sections` splits the text at headings, page markers and transcript times. Each section starts with a context line (title, heading path, page or time), so a passage found independently still says where it came from.
5. **Summaries.** For long items, `ChapterSummaries` adds a short summary per chapter and one for the whole item, so broad questions find the right chapter.
6. **Indexes.** Sections go to GBrain in the item's group, to KnowledgeBridge's own keyword index (`SparseIndex`) and to the entity table.
7. **Duplicates.** A content hash catches exact copies.

## 24. Answer pipeline

```mermaid
flowchart TD
  q[Question, tone, scope, deep thinking] --> cache{Same question, same access, cached?}
  cache -->|yes| done[Answer at once]
  cache -->|no| rewrite[Rewrite into up to 3 searches]
  rewrite --> search[Search only the person's groups]
  search --> fuse[Fuse the ranked lists]
  fuse --> recheck[Re-check each hit: exists, permitted, unlocked]
  recheck --> rerank[Re-rank and grade passages]
  rerank --> write[Model writes from these passages only]
  write --> validate[Check every quote word for word]
  validate --> show[Answer with sources, or an honest not found]
```

The steps, in order, with the class that does each:

1. **Intent** (`MessageIntent`): tells small talk ("thanks") from a knowledge question, without calling a model.
2. **Rewriting** (`QueryRewriter`): writes up to three search wordings. Only the question goes to the model, never document text.
3. **Retrieval** (`RetrievalService`): searches only the person's groups, one call per group.
4. **Keywords** (`SparseIndex`): PostgreSQL full-text search, so exact codes such as `WH-17B` and rare names rank well.
5. **Patterns** (`PatternSearch`): regular expressions and file filters.
6. **Entities** (`EntityLinks`): adds sections that mention a named person, project or team.
7. **Plugins** (`PluginEvidence`): asks live MCP plugins when the question names one.
8. **Fusion** (reciprocal rank fusion): merges all the lists fairly, without comparing their different scores.
9. **Re-ranking** (`LocalReranker`): a local model reads the question and each passage together.
10. **Grading** (`PassageGrader`): marks the helpful passages. If none helps, the search is widened once.
11. **Sensitivity** (`ClassificationGate`): Restricted items go only to a local model; Confidential items also to models that keep no data.
12. **Writing** (`AnswerService`): the model must answer in a fixed format, citing passage numbers and quotes.
13. **Checking** (`CitationValidator`): a source counts only if its quote appears exactly in a passage given in this request.
14. **Caching** (`ResponseCache`): the next person with the same access gets the same answer immediately.

**Deep thinking.** `DeepResearch` splits a hard question into parts, searches more widely, maps which passages answer which part, searches again for parts still missing, and points out sources that disagree before the answer is written. These steps follow published research (reciprocal rank fusion, Corrective RAG, Self-RAG, RAPTOR, IRCoT, self-ask and GraphRAG), adapted so that permissions apply before ranking.

## 25. Permission model

```mermaid
flowchart LR
  alice([Alice: Engineering]) --> all[kb-all: everyone]
  alice --> eng[kb-eng: engineering]
  bob([Bob: Sales]) --> all
  bob --> sales[kb-sales]
  all --> s1[(Search source kb-all)]
  eng --> s2[(Search source kb-eng)]
  sales --> s3[(Search source kb-sales)]
```

- Every item belongs to one group, and every group is a separate GBrain source with its own token, stored in encrypted form.
- A question searches only the sources of the person's groups. Bob's question can never find an engineering passage, because that source is never searched for him.
- After the search, every hit is checked again in PostgreSQL. An item deleted, moved or locked since it was indexed never appears.
- Administrators add groups on the Access page; the backend creates the GBrain source and token with `backend/scripts/group-admin.sh`.

## 26. Entity linking

Items can carry entity tags: a person, project or team, with a name, email, phone, other names, teams and projects. When a question names a tagged entity, `EntityLinks` adds the sections that mention it as one more ranked list. This helps where search by meaning is weak: names, other names and abbreviations. Typing `#Priya` in a question limits the search to items tagged with her. Entity search finds people and projects by name, other name, email or phone, within the person's permissions.

## 27. Security architecture

The full description is in [SECURITY.md](../SECURITY.md).

- **Sign-in:** Argon2id password hashing, a second factor by default (authenticator app, passkey or SMS), backup codes, email codes and single sign-on. Repeated failures lock the account for 15 minutes.
- **Sessions:** kept on the server, in cookies scripts cannot read, with shorter limits and an idle timeout for administrators.
- **Stored secrets:** every stored key or token has its own AES-256-GCM key, which is itself encrypted by the master key (`KB_SECRET_KEY`, or a key service). The master key can be changed without entering the secrets again.
- **Setup and recovery:** creating the first administrator, and replacing a lost one, need the setup token. Repeated invalid token attempts are locked out like passwords.
- **Production guard:** in production mode the server refuses to start with unsafe settings and names the configuration errors, never the values.
- **Outgoing calls:** model and plugin addresses are checked first (`EndpointGuard`), so the server cannot be tricked into calling private addresses.
- **Audit:** sensitive actions are recorded. The export is signed and can be checked offline with `tools/audit`.
- **Supply chain:** dependencies and secrets are scanned on every push, and released images carry signed build records.

## 28. Data storage

- **People, groups, documents and their text, chats, settings and the audit trail** are in PostgreSQL. Back them up with `pg_dump`, and practice restoring as described in [deploy/BACKUPS.md](../deploy/BACKUPS.md).
- **Stored keys and tokens** (model keys, plugin tokens, single sign-on secrets, authenticator seeds) are in PostgreSQL, encrypted. They can be read only with `KB_SECRET_KEY`, so keep that key safe and offline.
- **Uploaded originals and recordings** are in the media folder (with Docker, the `media` volume). Back up the folder or volume.
- **The search index** is in GBrain. It needs no backup, because **Re-index** rebuilds it from PostgreSQL.

## 29. Integration interfaces

- **REST API** with personal access tokens, at `/api/v1`. The contract is in [api/openapi.yaml](api/openapi.yaml). Enable it with `KB_PUBLIC_API_ENABLED=true`.
- **TypeScript and Python SDKs** in `sdk/typescript` and `sdk/python`. They use the REST API.
- **MCP server** for AI tools, at `/mcp`, with the tools `search_knowledge`, `get_item`, `ask_question` and `list_folders`. Enable it with `KB_MCP_SERVER_ENABLED=true`.
- **Webhooks** under **Plugins**, **Developers**, **Webhooks**. Always available to administrators.
- **Agents** at `/api/agents/runs`: they plan, call allowed tools and wait for approval before changing data.

## 30. Performance

The web app meets the Core Web Vitals targets: the main content appears within 2.5 seconds, the page responds within 200 milliseconds, and layout shifts are minimized during loading.

- **Screens load on demand,** so the sign-in page loads only the required resources, within a size budget checked by a browser test.
- **Libraries are kept in their own cached file,** so they stay cached across releases.
- **Fonts are split by alphabet,** so the browser downloads only the character sets in use.
- **Caddy caches and compresses files,** so repeat visits load almost nothing and a new release becomes available immediately.
- **Server data is cached in the browser,** so lists open instantly when revisited and refresh in the background.
- **Every server call has a time limit,** so a slow service shows an error instead of an indefinite loading indicator.
- **Recordings upload in the background,** so the upload dialog closes immediately and progress shows in Work in progress.

# Part 5. Development

## 31. Developer reference

### Repository structure

- `frontend/`: the React web app. `src/features` has one folder per screen, `src/services` the server requests, `src/domain` the types and Zod schemas, `src/styles` the styles and `src/mocks` the browser-only demo. Tests are in `tests` and `e2e`.
- `backend/`: the Spring Boot service. Code is in `src/main/java/com/knowledgebridge/<area>`, database migrations in `src/main/resources/db/migration`, plus tests, `config` and `scripts`.
- `deploy/`: `docker` (Compose and Dockerfiles), `windows` (Windows services with Caddy), `keys` (key services) and `BACKUPS.md`.
- `docs/`: this manual, the Setup Guide, the extension guide, operations, the API contract, the roadmap and the screenshots.
- `sdk/`: the TypeScript and Python clients.
- `tools/`: transcription, re-ranking, retrieval evaluation, the audit checker, a load test, and `docs` (screenshots and the Word guides).
- `test-documents/`: sample files to try uploads and answers.
- `.github/`: the automated checks, security scans and release workflows.

### Common commands

All commands run in the project folder. The [Setup Guide](SETUP.md) explains each in Steps 6, 20 and 21.

Start everything in Docker (Windows, then macOS or Linux):

```powershell
.\start.ps1
./start.sh
```

Start the development setup:

```powershell
.\start.ps1 -Dev
./start.sh --dev
```

Backend tests:

```bash
mvn -f backend/pom.xml test
```

Web app checks and browser tests (in the `frontend` folder):

```bash
npm run typecheck
npm run lint
npm test
npm run test:e2e
```

Retake the guide screenshots: start the demo in the `frontend` folder with `npx vite --port 5199`, then run in the project folder:

```bash
node tools/docs/capture-guide.mjs
```

Rebuild the Word guides:

```bash
node tools/docs/build-guides.mjs
```

### Coding conventions

- **Settings** are environment variables, each listed with its meaning in `backend/config/local.properties.example`. Never put a secret in code, a commit, a URL or a log.
- **Database changes** are new Flyway files (`V62__short_name.sql` and subsequent versions). Never edit a migration that has shipped.
- **Server responses** are checked in the web application with Zod schemas in `frontend/src/domain/`. `src/services/springTransports.ts` is the only file that knows server addresses.
- **Permissions** are checked on the server before any data is read. The web app hides what a user is not authorized to use, but never relies on that.
- **Code style:** small functions, a comment on every public type and method, lines under 140 characters, and tests with every change.

### Extension points

Every common extension is one class that Spring finds automatically. [EXTENDING.md](EXTENDING.md) gives detailed instructions.

- **A file type:** implement `ingest/DocumentParser`.
- **A plugin that syncs:** implement `integrations/SourceFetcher`.
- **A plugin without code:** add a REST connector template on the Plugins page.
- **A model protocol:** implement `ai/LlmClient` and register it in `LlmRouter`.
- **An agent tool:** implement `agents/AgentTool`. Tools that change data wait for approval.
- **A key service** (Vault, KMS): implement `secret/KeyProvider`, or set `KB_SECRET_KEY_COMMAND`.
- **Another search engine:** implement `gbrain/SearchIndex` as the primary bean, then re-index.
- **A webhook event:** publish a `KbEvent` and add it to `SUBSCRIBABLE`.

### CI/CD pipeline

```mermaid
flowchart LR
  push[Push or pull request] --> ci[ci.yml]
  ci --> b[Backend tests with PostgreSQL]
  ci --> f[Web app: types, lint, unit, build, browser]
  b --> c[Containers: build, start, smoke test]
  f --> c
  push --> sec[security.yml: secrets and dependencies]
  tag[Version tag] --> rel[release.yml: signed images]
  rel --> ghcr[(GitHub Container Registry)]
```

To publish a release, tag it and push the tag:

```bash
git tag v1.0.0
git push origin v1.0.0
```

## 32. Development process

KnowledgeBridge was built in short, complete steps. Each step followed the same loop: research (official documentation, papers and similar products), a plan with acceptance checks, the smallest complete change, automated tests (unit, integration against a real PostgreSQL, browser and accessibility), a security and accessibility review, and documentation. An AI coding assistant helped with research, code and reviews, with automated checks that enforce the coding rules, keep secrets out of code and logs, and require evidence for every finished step.

## 33. Glossary

- **Access group:** a set of people and the knowledge they may read. Each group has its own search source.
- **Citation:** a link from a sentence in an answer to its supporting passage.
- **Embedding:** a numerical vector that captures the meaning of a text, used to find similar passages.
- **GBrain:** the open-source search service used as the index.
- **Hybrid search:** search that combines meaning (embeddings) and exact words (keywords).
- **Knowledge gap:** a question not supported by the available knowledge. It can become a knowledge request.
- **MCP:** Model Context Protocol, a standard way for AI tools to call other services.
- **Passage or section:** a short segment of a knowledge item, indexed and cited independently.
- **RAG:** retrieval-augmented generation: retrieve relevant passages before generating an answer.
- **Re-index:** rebuilding the search index from PostgreSQL.
- **Retrieval lock:** a control that excludes an item from retrieval without deleting it.
- **Setup token:** a one-time secret in the server's configuration file, needed to create or replace the administrator.

## 34. References

- [SETUP.md](SETUP.md): installing and running, step by step.
- [EXTENDING.md](EXTENDING.md): every extension point, with exact steps.
- [operations.md](operations.md): backups, restoring, the master key and locked accounts.
- [SECURITY.md](../SECURITY.md): the security design and how to report a problem.
- [ROADMAP.md](ROADMAP.md): completed and planned work.
- [api/openapi.yaml](api/openapi.yaml): the public REST API contract.
- [ACCESSIBILITY.md](ACCESSIBILITY.md): accessibility results.
