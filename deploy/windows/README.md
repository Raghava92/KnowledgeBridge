# KnowledgeBridge on Windows (runbook)

Everything runs on Windows except GBrain, which runs in WSL because it does not support Windows. No containers.

```
Browser --https 443--> Caddy (Windows service)  --/api--> Spring Boot jar (Windows service, 127.0.0.1:8080)
                         serves the built web app                    |-- PostgreSQL 18 (WSL, 127.0.0.1:5432): source of truth
                                                                     `-- GBrain (WSL systemd user unit gbrain-kb, 127.0.0.1:3131): search index
```

Only ports 80 and 443 are opened in the firewall. The backend binds to 127.0.0.1, so nothing reaches it except Caddy.

## Requirements
- Windows 11 with WSL 3 or newer and a Linux distribution (`Ubuntu-26.04` in these examples) with PostgreSQL 18 and the `gbrain-kb` unit already working (as in development).
- Java 21, Node 22, Maven (to build once; the server only needs Java).
- [Caddy for Windows](https://caddyserver.com/download) (`caddy.exe`) and [WinSW](https://github.com/winsw/winsw/releases) (`WinSW-x64.exe`).
- A host name for the site. Public name: Caddy gets a Let's Encrypt certificate by itself (ports 80 and 443 must reach this PC). Private name: uncomment `tls internal` in `Caddyfile`, then install Caddy's root certificate (`%AppData%\Caddy\pki\authorities\local\root.crt` for the service account's profile; check the path on your machine) on every client.
- Settings for production, `backend\config\local.properties` copied from `local.properties.example`. Required: `DB_URL`, `DB_USER`, `DB_PASSWORD`, `KB_SECRET_KEY`, `GBRAIN_URL`, `GBRAIN_TOKEN` (and `GBRAIN_TOKEN_KB_ENG`), `KB_COOKIE_SECURE=true`, `KB_PUBLIC_URL=https://your.host`. The prod profile refuses to start without them (`ProductionGuard`) and lists the missing names, never values.
- **Secrets are environment variables, not file values.** `DB_PASSWORD`, `KB_SECRET_KEY` and `GBRAIN_TOKEN` must be set as machine environment variables of the service account (elevated PowerShell: `[Environment]::SetEnvironmentVariable('<NAME>', '<value>', 'Machine')`, then restart the service). Keep only non-secret settings in the file. If one of the three is only in the file, the prod profile refuses to start and names it (never its value). The same applies to `KB_SMTP_PASSWORD`, `KB_TWILIO_AUTH_TOKEN` and provider keys, which should also be set as environment variables.
- **Rotate secrets** after any exposure and at least once a year: set the new value, restart, then confirm sign-in and an answer work. The database password is changed in PostgreSQL first (`ALTER ROLE kb PASSWORD ...` in `psql`, typed there, not in a script).

## Installation
1. Build (project root): `mvn -f backend/pom.xml -DskipTests package`, then in `frontend`: `npm ci; npm run build`.
2. Elevated PowerShell in the project root:
   `.\deploy\windows\Install-KnowledgeBridge.ps1 -CaddyExe <path>\caddy.exe -WinSwExe <path>\WinSW-x64.exe -SiteAddress your.host`
   It copies the build to `C:\KnowledgeBridge`, locks `local.properties` to administrators and you, installs and starts the two services, opens ports 80/443 and registers a boot task that starts the WSL distribution.
3. Keep WSL running without a signed-in user. In `%UserProfile%\.wslconfig` add (documented by Microsoft; then `wsl --shutdown` once):
   ```
   [general]
   instanceIdleTimeout=-1
   ```
4. Check `https://your.host/actuator/health` (status only: UP/DOWN; DOWN when the database or any group's search is unreachable) and sign in.
5. Point an uptime monitor at `/actuator/health`. Logs: `C:\KnowledgeBridge\backend\logs\knowledgebridge.log` (rolls at 20 MB, 30 files, 1 GB cap) and WinSW's own logs in `C:\KnowledgeBridge\service`.

## Sign-In Codes (Optional)
- E-mail codes: set `KB_SMTP_HOST`, `KB_SMTP_PORT`, `KB_SMTP_USER`, `KB_SMTP_PASSWORD`, `KB_SMTP_FROM` in `local.properties` (any SMTP server; STARTTLS is on by default). Without them the sign-in page does not offer e-mail codes.
- SMS codes: set `KB_TWILIO_ACCOUNT_SID`, `KB_TWILIO_AUTH_TOKEN`, `KB_TWILIO_FROM`. Without them phone verification and the SMS second factor are unavailable.
- Both channels are limited to 5 codes per destination per hour and 300 per hour overall.

## Other Plugins
Each plugin needs its own OAuth application and the matching pair of settings in `local.properties`; the callback URL is always `https://your.host/api/integrations/<provider>/callback`.
- Slack (`KB_SLACK_CLIENT_ID/SECRET`): bot scopes `channels:read`, `channels:history`; invite the app to every channel you sync.
- Confluence (`KB_ATLASSIAN_CLIENT_ID/SECRET`): OAuth 2.0 (3LO) app with `read:confluence-content.all`, `search:confluence`, `offline_access`.
- Google Drive (`KB_GOOGLE_CLIENT_ID/SECRET`): web OAuth client, scope `drive.readonly` (a restricted scope: outside your own organization Google may require an app verification).
- Microsoft Teams (`KB_MICROSOFT_CLIENT_ID/SECRET`, optional `KB_MICROSOFT_TENANT`, default `organizations`): delegated permissions `ChannelMessage.Read.All`, `Team.ReadBasic.All`, `Channel.ReadBasic.All`, `User.Read`, `offline_access`, with tenant administrator consent.
- `KB_SYNC_HISTORY_DAYS` (default 30) sets how many days of Slack and Teams chat are mirrored.

## GitHub Plugin
Create a GitHub OAuth App (GitHub > Settings > Developer settings > OAuth Apps) with the callback URL `https://your.host/api/integrations/github/callback`, then add `KB_GITHUB_CLIENT_ID` and `KB_GITHUB_CLIENT_SECRET` to `local.properties` and restart the backend service. Default access is `read:user public_repo` (public repositories). For private repositories set `KB_GITHUB_SCOPES=read:user repo`: GitHub has no read-only private scope, so that grants write access too. Disconnecting in the app removes the stored token; also revoke the authorization under GitHub > Settings > Applications.

## Locked Accounts
- A person who fails to sign in 5 times (wrong password or passkey) or 10 times (wrong authenticator, SMS, e-mail or backup code) is locked. An administrator unlocks them in People and access > the unlock icon, and can set a new password there at any time (or use the shield icon to reset their sign-in methods).
- An administrator account unlocks itself after 15 minutes, so a workspace is never locked for good. Another administrator can also unlock it at once.
- If the only administrator is locked and cannot wait: from the project root run `wsl -d Ubuntu-26.04 -- bash -lc "psql -h 127.0.0.1 -U <db user> -d <db name> -c \"DELETE FROM login_attempts WHERE email = 'admin@your.host'\""` (the password comes from `local.properties`, do not paste it into chat). Then sign in normally. If every way in is lost (password manager, passkeys, phone) the administrator can use a backup code or the recovery e-mail on the sign-in page; as a last resort `KB_REQUIRE_SECOND_FACTOR=false` plus a restart lets a password alone open the setup screen again.

## Backups
- `Backup-KnowledgeBridge.ps1` dumps PostgreSQL (through `backup.sh` in WSL), copies only the dump to `C:\KnowledgeBridge\backups` and deletes dumps older than 14 days. Schedule it daily, for example:
  `schtasks /Create /TN "KnowledgeBridge backup" /SC DAILY /ST 02:00 /RL HIGHEST /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -File C:\KnowledgeBridge\service\Backup-KnowledgeBridge.ps1"`
  then run it once from Task Scheduler and confirm a new `.dump` appears. Copy the dumps to another disk or machine too.
- The secrets bundle (`backup.sh` writes it next to the dump in WSL; it contains `KB_SECRET_KEY`) is NOT copied by the script. Store it offline and apart from the dumps. Without that key encrypted model keys, plugin tokens and group tokens cannot be read.
- The GBrain index is not backed up on purpose: it is rebuilt from PostgreSQL (People and access > System > Re-index). GBrain stays on its own embedded database (PGLite) because upstream tests only cover PostgreSQL 16 and PGLite; moving it to PostgreSQL 18 was rejected for that reason.
- Restore rehearsal (does not touch production): see "Restore" in `docs/operations.md`.

## Upgrade and Rollback
1. Back up (above). 2. Build the new version. 3. `Stop-Service KnowledgeBridge`, replace `C:\KnowledgeBridge\backend\knowledgebridge-backend-0.1.0.jar` (keep the old jar as `.previous`) and the contents of `frontend-dist`, `Start-Service KnowledgeBridge`. Flyway applies new migrations on start.
4. Roll back: stop the service, put the previous jar and web app back. Migrations are additive in this project; a restore from the dump is only needed if a migration itself failed.

## Post-Change Checks
`/actuator/health` is UP; sign in; ask one question and open a cited source; the Caddy window of `Get-Service KnowledgeBridge*` shows both Running; response headers include `Strict-Transport-Security`, `Content-Security-Policy` and no `Server` (browser dev tools > Network). If the PDF preview or sign-in with a passkey breaks, the Content-Security-Policy in `Caddyfile` is the first place to look.
