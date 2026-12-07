# KnowledgeBridge Privacy Notice

How KnowledgeBridge handles personal data, and what an organization that deploys it is responsible for.

## Overview

KnowledgeBridge is self-hosted software. The project team does not run a hosted service, receives no data from
installations, and has no access to any organization's knowledge, questions or accounts. Each organization that
installs KnowledgeBridge decides what data it stores and is the data controller for that data.

This notice describes what the software processes so that a deploying organization can write its own privacy notice
for employees. It is not legal advice.

## Contents

1. [Data the software stores](#1-data-the-software-stores)
2. [Where data is processed](#2-where-data-is-processed)
3. [Browser storage and cookies](#3-browser-storage-and-cookies)
4. [Retention and deletion](#4-retention-and-deletion)
5. [Protection measures](#5-protection-measures)
6. [Deployer responsibilities](#6-deployer-responsibilities)
7. [Home page and demo](#7-home-page-and-demo)
8. [Contact](#8-contact)

## 1. Data the software stores

- **Accounts:** name, email address, access groups, a password hash (Argon2id), second-factor settings, passkeys and
  sign-in history with device and IP address.
- **Knowledge:** uploaded documents, recordings, transcripts, notes and items imported from connected company tools.
  These can contain personal data about anyone named in them.
- **Usage:** questions, answers, feedback, knowledge requests, and token and cost records per request.
- **Audit trail:** a signed record of security-relevant actions, including who did what and when.
- **Settings:** encrypted AI provider keys, plugin credentials and system configuration.

## 2. Where data is processed

- **On the organization's own server:** the database, the search indexes, file storage, speech transcription
  (faster-whisper), text recognition (Tesseract) and re-ranking all run inside the deployment. Recordings are never
  sent to a cloud transcription service.
- **At a hosted AI provider, only if an administrator connects one:** the question and the passages retrieved for it
  are sent to that provider to write the answer. Passages are limited to what the person may see. Items marked as
  restricted can be limited to a local model so that they never leave the server.
- **At connected company tools:** connectors read from the services an administrator authorizes, using the
  credentials the administrator provides.

KnowledgeBridge contains no analytics, advertising or tracking code and sends no telemetry to the project team.

## 3. Browser storage and cookies

- **Session cookie:** a secure, HTTP-only cookie keeps a person signed in. It is strictly necessary and is not used
  for tracking.
- **Local storage:** appearance settings (theme, fonts, layout), notification preferences and the last selected AI
  model are kept in the browser on that device only.

## 4. Retention and deletion

- **Deleted knowledge** moves to Trash and is permanently removed after the retention period an administrator sets.
  Search indexes are updated when an item is deleted.
- **Accounts** can be deactivated or deleted by an administrator. Audit entries are kept for accountability, as set
  by the organization's own retention policy.
- **Backups** follow the organization's backup schedule; deleted data remains in a backup until that backup expires.
  See the [Operations Guide](docs/operations.md).
- **Hosted AI providers** keep request data according to their own terms. Check each provider's data use and
  retention settings before connecting it.

## 5. Protection measures

Access is checked before every search, credentials are encrypted with per-secret envelope encryption, all traffic
uses HTTPS, and every sign-in requires a second factor by default. The [Security Policy](SECURITY.md) describes each
measure.

## 6. Deployer responsibilities

An organization that deploys KnowledgeBridge should:

1. Tell employees what is collected and why, in its own privacy notice.
2. Identify a lawful basis for processing personal data in the documents and recordings it uploads, where laws such
   as the GDPR or state privacy laws apply.
3. Get consent before uploading recordings of meetings where the law requires it.
4. Review the data processing terms of every hosted AI provider and connected tool, and sign a data processing
   agreement where required.
5. Set retention periods for Trash, audit entries and backups, and answer requests from people to access or delete
   their data.
6. Keep restricted and sensitive material on a local model when it must not leave the organization.

## 7. Home page and demo

- The public home page shows the names of the team. Photos, email addresses and profile links are shown only with
  each member's consent.
- The demo workspace, screenshots and sample files use fictional people and reserved example domains only.
- The home page uses no analytics or advertising cookies.

## 8. Contact

Report a privacy or security problem in the software privately, as described in section 1 of the
[Security Policy](SECURITY.md). Questions about data in a specific installation go to the organization that runs it.
