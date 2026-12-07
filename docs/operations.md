# Operations Guide

## Data Locations
| Data | Where | Backed up by |
|---|---|---|
| Documents, originals, users, groups, usage, audit, encrypted model keys and group tokens | PostgreSQL database `knowledgebridge` | `backup.sh` (dump) |
| Search index | GBrain (`~/.gbrain`, PGLite) | rebuilt from PostgreSQL; optional `--with-index` copy |
| Secrets: DB password, GBrain tokens, `OPENROUTER_API_KEY`, `KB_SECRET_KEY` | `backend/config/local.properties`, `~/.gbrain/kb.env` | `backup.sh` secrets bundle (keep offline) |

PostgreSQL is the source of truth. If the GBrain index is lost, damaged or switched to another version, open **People & access > System > Re-index** (or `POST /api/admin/reindex`); every active document is indexed again in its own group.

## Backup (WSL)
```bash
bash backend/scripts/backup.sh              # database + secrets bundle
bash backend/scripts/backup.sh ~/kb-backups --with-index   # also the search index
```
Files go to `~/kb-backups` (newest 14 of each kind are kept). Copy them to storage outside this computer. The secrets bundle contains the master key, so keep it separate from the database dump and offline.

In production, encrypt every backup to a custodian key (`KB_BACKUP_GPG_RECIPIENT`, `KB_BACKUP_REQUIRE_ENCRYPTION=true`) and
prove each one with the restore drill: see deploy/BACKUPS.md.

## Restore (WSL)

Restoring replaces the current database.

1. Stop the backend. Pick the dump: `ls ~/kb-backups`.
2. Recreate the empty database (needs your sudo password): `sudo -u postgres dropdb knowledgebridge && sudo -u postgres createdb -O kb knowledgebridge`
3. Load it: `PGPASSWORD=<DB_PASSWORD> pg_restore -h 127.0.0.1 -U kb -d knowledgebridge --no-owner ~/kb-backups/knowledgebridge-<stamp>.dump`
4. Restore `local.properties` and `kb.env` from the secrets bundle if they are gone (same `KB_SECRET_KEY` as when the dump was taken).
5. Start the backend, sign in, and run **Re-index** so the search index matches the restored data.

Verify a backup without touching production: `bash backend/scripts/restore-drill.sh <backup file>` restores it into a
scratch database, checks and counts it, drops it and logs the result (deploy/BACKUPS.md).

## Groups
Each knowledge group is a GBrain source with its own token. From the app, **Groups > Add group** runs `backend/scripts/group-admin.sh`, which briefly stops the search service (about 10-20 seconds), registers the source and token, and starts it again. Set `KB_GROUPS_SCRIPT` in `local.properties` to enable it (see the example file). Without it the button explains that provisioning is not configured.

## Domain Sign-In and Single Sign-On
**Access > Domains** lists email domains whose people may join by signing in with an email code (SMTP must be configured). Their account is created on that first sign-in, as a User in the group chosen for the domain. Frozen, trashed and permanently deleted people are never recreated.

**Access > Single sign-on** turns on Google, Microsoft Entra ID or Okta (OpenID Connect, authorization code with PKCE). For each provider:
1. Register a web application with the provider and add the redirect URI shown on the card. It is built from `KB_PUBLIC_URL`, so set that to the address people open.
2. Enter the client ID and client secret. Microsoft also needs the directory (tenant) ID, and Okta needs your Okta domain. The secret is stored encrypted with `KB_SECRET_KEY`, which must be set first, and is never shown again.
3. Switch the provider on. It then appears on the sign-in page.

Only a verified email address is accepted (for Microsoft, sign-in is limited to the one directory you entered). The address must belong to an existing account or an allowed domain. This server's own second-factor rules still apply after single sign-on.

## Master Key Rotation
Every stored credential has its own data key, wrapped with `KB_SECRET_KEY`; rotation re-wraps those data keys and never
needs the credentials to be entered again.
1. Back up the database.
2. Generate a new key (`openssl rand -base64 32`). Set it as `KB_SECRET_KEY`, and set the old key as
   `KB_SECRET_KEY_PREVIOUS` (comma separated when there are several).
3. Start the backend once with `KB_REWRAP_SECRETS=true`. The log reports how many secrets moved to the new key and how many
   older-format values remain (credentials saved before envelope encryption; each is upgraded the next time it is saved,
   for example by saving the model or plugin again).
4. When the log reports `0 older-format values remain`, remove `KB_SECRET_KEY_PREVIOUS` and `KB_REWRAP_SECRETS`.

A company that keeps keys in a key service replaces the key provider (docs/EXTENDING.md, Key storage); the steps stay the same.

## First Administrator
A fresh installation has no accounts. The sign-in page then offers "Create the first administrator". In production
(`prod` profile) the form also asks for the setup token: set `KB_SETUP_TOKEN` to a long random value, give it to the person
creating the account, and remove it afterwards. The offer disappears for good once an administrator exists. On a
development machine (`dev` profile) the sign-in page also has one-click "Demo administrator" and "Demo user" buttons
(`KB_DEMO_LOGIN`, refused in production).

## Locked-Out Administrator
An ADMIN lock clears itself after 15 minutes. A USER lock is cleared by an administrator. If every administrator is unavailable: `psql ... -c "delete from login_attempts"` clears all locks.
