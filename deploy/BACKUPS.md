# Encrypted Backups

PostgreSQL holds everything that matters (people, groups, documents and their originals, settings, audit, encrypted
credentials). The search index is rebuilt from it. A backup is only finished when a restore drill has proved it opens.

## 1. Custodian Key

Backups are encrypted to an OpenPGP **public** key. The private key stays with the backup custodian (a person, an
offline machine or a key service), never on the server, so a stolen server or backup disk reveals nothing.

```bash
# On the custodian's machine: make the key (protect it with a passphrase) and export the public half.
gpg --quick-gen-key "KnowledgeBridge backups <backups@your-company.example>" future-default default 2y
gpg --armor --export backups@your-company.example > kb-backup-public.asc

# On the server (WSL or Linux), as the account that runs backups: import it and note the fingerprint.
gpg --import kb-backup-public.asc
gpg --list-keys --with-colons backups@your-company.example | awk -F: '$1=="fpr"{print $10; exit}'
```

Set `KB_BACKUP_GPG_RECIPIENT` to that fingerprint (the full fingerprint, not a name). Optionally set
`KB_BACKUP_SECRETS_GPG_RECIPIENT` to a second custodian for the secrets bundle, which holds `KB_SECRET_KEY`.
Set `KB_BACKUP_REQUIRE_ENCRYPTION=true` in production so a missing recipient stops the backup instead of writing plain files.

## 2. Backup

| Where | Command |
| --- | --- |
| WSL or Linux | `KB_BACKUP_GPG_RECIPIENT=<fingerprint> bash backend/scripts/backup.sh [destination] [--with-index]` |
| Windows (scheduled task) | `deploy/windows/Backup-KnowledgeBridge.ps1 -GpgRecipient <fingerprint> -RequireEncryption` |

Each run writes `knowledgebridge-STAMP.dump.gpg`, `secrets-STAMP.tar.gz.gpg` (and `gbrain-index-STAMP.tar.gz.gpg` with
`--with-index`) plus `knowledgebridge-STAMP.sha256`. Data is encrypted while it is written: no plain copy touches the disk.
The newest `KB_BACKUP_KEEP` (default 14) of each kind are kept. Copy the files to storage outside the server
(object storage with versioning and object lock, or offline media). Keep the secrets bundle apart from the dumps.

## 3. Restore Drill

Run on a drill machine that holds the custodian's private key, against a PostgreSQL server that serves nobody:

```bash
export PGHOST=drill-db.internal PGUSER=kb_drill   # a role with CREATEDB; password in ~/.pgpass
bash backend/scripts/restore-drill.sh /backups/knowledgebridge-20261205-020000.dump.gpg
```

The drill checks the SHA-256 manifest, decrypts, checks the archive format, restores into a scratch database
(`kb_restore_drill_*`), checks the Flyway history (no failed migration), counts users, documents, groups and audit
entries, requires at least one user (and `KB_DRILL_MIN_DOCUMENTS`, if set), then drops the scratch database (`--keep`
leaves it for inspection). Each drill appends one JSON line to `restore-drills.jsonl` (or `KB_DRILL_LOG`):

```json
{"at":"2026-12-05T05:08:51Z","backup":"knowledgebridge-20261205-000850.dump.gpg","result":"ok","reason":"","seconds":1,
 "schemaVersion":"60","users":1,"documents":2,"groups":1,"auditEntries":1}
```

Keep that log: it is the evidence auditors ask for. Run a drill after every backup, or at least weekly, and alert on any
line whose `result` is not `ok`. A failed drill gives a reason: `checksum`, `decrypt`, `format`, `createdb`, `restore`,
`schema`, `tables` or `empty`.

A full restore of production is in docs/operations.md (Restore); afterwards run **Re-index** on Access > System.

## Tests

`bash backend/scripts/tests/backup-restore.test.sh` (WSL or Linux) runs both scripts end to end against a throwaway
PostgreSQL cluster and a throwaway gpg key: plain backups refused when required, encrypted output with no plain copy,
a passing drill, and a changed backup failing on the checksum and, without the manifest, on gpg's integrity check.

## Extension Points

- **age instead of gpg**: replace the `seal` function in `backup.sh` and the `*.gpg)` branch in `restore-drill.sh`.
- **Point-in-time recovery**: `pg_dump` is a nightly snapshot. For minutes of data loss at most, add WAL archiving
  (`archive_mode`, pgBackRest or WAL-G with their own encryption) on the database server; the drill still applies.
- **Managed databases** (RDS, Azure Database for PostgreSQL): use the provider's encrypted snapshots, and run
  `restore-drill.sh` against a `pg_dump` taken from a restored snapshot to keep the same evidence.
