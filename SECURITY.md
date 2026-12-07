# KnowledgeBridge Security Policy

Vulnerability reporting, data protection controls, and deployment responsibilities for KnowledgeBridge.

## Overview

KnowledgeBridge protects company knowledge with layered controls: encrypted credentials, strong authentication,
permission checks before every search, and a server that refuses to start with unsafe settings. This policy explains
how to report a vulnerability, what the application protects by design, and what each deployment must provide.

The [User Manual, section 27](docs/USER_MANUAL.md#27-security-architecture) places these controls in the overall
architecture.

## Contents

1. [Vulnerability reporting](#1-vulnerability-reporting)
2. [Credential encryption](#2-credential-encryption)
3. [Password storage](#3-password-storage)
4. [Authentication](#4-authentication)
5. [Session management](#5-session-management)
6. [Access control](#6-access-control)
7. [Web protections](#7-web-protections)
8. [Upload handling](#8-upload-handling)
9. [Audit logging](#9-audit-logging)
10. [Production safeguards](#10-production-safeguards)
11. [Deployment responsibilities](#11-deployment-responsibilities)

## 1. Vulnerability reporting

Report a suspected vulnerability privately. For this repository, open a private security advisory on GitHub
(**Security**, then **Report a vulnerability**). For a running installation, contact the team that operates it.

- Do not open a public issue that contains details of the vulnerability.
- Include the steps you took, the result you observed, and the version or commit.
- Never include real passwords, keys or personal data in a report.

## 2. Credential encryption

KnowledgeBridge stores AI model keys, plugin access and refresh tokens, REST and MCP keys, single sign-on client
secrets, authenticator seeds and search-group tokens.

- **Envelope encryption:** every value is encrypted with AES-256-GCM under its own random data key. The data key is
  wrapped by a key-encryption key from a `KeyProvider` (by default `KB_SECRET_KEY` from the service environment), and
  the key identifier is stored beside it.
- **Record binding:** the owning record is bound into each ciphertext, so a value copied to another record fails to
  decrypt.
- **Key rotation:** keys rotate without downtime with `KB_SECRET_KEY_PREVIOUS` and `KB_REWRAP_SECRETS`.
- **No disclosure:** stored credentials are never returned by the API or written to logs.

## 3. Password storage

- **Hashing:** passwords and backup codes use Argon2id (19 MiB memory, 2 iterations, 1 lane, the OWASP minimum), with
  at most four hashes computed at once.
- **Migration:** older bcrypt hashes still verify and are re-hashed with Argon2id at the next sign-in.
- **Password rules:** at least 12 characters with mixed character types, checked against common passwords and the
  account name.
- **Lockout:** five incorrect attempts lock the account for 15 minutes.

## 4. Authentication

- **First factor:** password, email code or passkey.
- **Second factor:** an authenticator app, passkey or SMS code, required by default.
- **Single sign-on:** Google, Microsoft and Okta through OpenID Connect with PKCE and a verified email address.
- **Recovery:** backup codes and a recovery email address. Recovery sessions are limited and announced by email.

## 5. Session management

- **Storage:** sessions are kept on the server, in HttpOnly cookies with SameSite=Lax, and Secure in production.
- **Request protection:** a CSRF token is required on every change.
- **Limits:** an idle timeout and a maximum age, with shorter limits for administrators.
- **Sign-out:** per device, or on every device at once.
- **Step-up confirmation:** sensitive administrator actions (permanent deletion, and changes to models, people or
  privacy rules) can require the password, a passkey or an email code, followed by the second factor.

## 6. Access control

- **Access groups:** every document belongs to one access group, and every group has its own search index.
- **Enforcement:** every search, answer, citation and file download is limited to the groups of the signed-in person,
  and every search result is checked again against current permissions.
- **Private chats:** chats are visible only to their owner.
- **Roles:** administrators manage the workspace; members use it.

## 7. Web protections

- **Response headers:** Content-Security-Policy (scripts only from this site, no framing by other sites), HSTS,
  X-Frame-Options, X-Content-Type-Options, Referrer-Policy `no-referrer` and a Permissions-Policy, sent by the
  application itself.
- **Outbound requests:** calls to AI models and plugins go only to HTTPS and public addresses. Requests into the
  server's own network are refused unless an administrator allows them.

## 8. Upload handling

- **Limits:** maximum file sizes, and file types identified by content rather than by name.
- **Archives:** at most 5,000 files and 2 GB per archive, an expansion-ratio limit, and no paths outside the archive.
- **Memory:** a hard memory cap for compressed formats.

## 9. Audit logging

Sign-ins, administrator actions and security changes are recorded without passwords, codes or keys. The audit export
is signed and can be verified offline with `tools/audit`.

## 10. Production safeguards

With the `prod` profile the server refuses to start when:

- a required secret is missing, or is read from a file;
- cookies are not marked Secure, or the public address does not use HTTPS;
- a development shortcut is switched on (seed accounts, demo sign-in, codes in the log, or disabled confirmations).

The error message names each setting, never its value.

## 11. Deployment responsibilities

Each installation must provide:

- **HTTPS** in front of the application. The Docker setup includes Caddy, which obtains certificates automatically;
  [deploy/windows/Caddyfile](deploy/windows/Caddyfile) is an example for Windows services.
- **Secret storage:** secrets as environment variables or from a key service (see
  [EXTENDING.md](docs/EXTENDING.md), Key storage), never in files inside the repository. Generate `KB_SECRET_KEY` with
  `openssl rand -base64 32` and keep a copy in a password manager or vault.
- **Encryption at rest:** disk encryption for the database, `KB_MEDIA_DIR` and the search index.
- **Backups:** encrypted, regularly tested backups (see [deploy/BACKUPS.md](deploy/BACKUPS.md)).
- **Message delivery:** SMTP (and optionally Twilio), so sign-in codes reach people.
- **Setup token:** `KB_SETUP_TOKEN`, to create the first administrator. Remove it once the administrators exist.
- **Scanning:** dependency and container scanning in your pipeline, and a review of the security items in
  [ROADMAP.md](docs/ROADMAP.md).
