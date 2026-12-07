#!/usr/bin/env bash
# End-to-end test for backup.sh and restore-drill.sh with real PostgreSQL and real gpg, touching nothing of the live
# install: a throwaway database cluster (initdb, trust sign-in, its own port), a throwaway gpg keyring with a key made
# for this run, and a made-up properties file. It checks that plain backups can be refused, that backups are encrypted
# with no plain copy left, that a restore drill passes, and that a changed backup fails the drill.
#
# Run in WSL or Linux:  bash backend/scripts/tests/backup-restore.test.sh
set -euo pipefail

scripts="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
bin="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)"
[[ -n "$bin" && -x "$bin/initdb" ]] || { echo "SKIP: PostgreSQL server programs not found"; exit 0; }
root="$(mktemp -d)"
port=$(( 20000 + RANDOM % 20000 ))
stop() { "$bin/pg_ctl" -D "$root/pg" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$root"; }
trap stop EXIT
fail() { echo "FAIL: $*" >&2; exit 1; }
pass() { echo "ok - $*"; }

"$bin/initdb" -D "$root/pg" -A trust -U kbtest >/dev/null
"$bin/pg_ctl" -D "$root/pg" -o "-p $port -k $root -c listen_addresses=127.0.0.1" -l "$root/pg.log" -w start >/dev/null
export PGHOST=127.0.0.1 PGPORT="$port" PGUSER=kbtest
psql -X -q -d postgres -c "CREATE DATABASE kbsrc"
psql -X -q -v ON_ERROR_STOP=1 -d kbsrc <<'SQL'
CREATE TABLE flyway_schema_history (installed_rank int PRIMARY KEY, version text, success boolean NOT NULL);
INSERT INTO flyway_schema_history VALUES (1, '1', true), (2, '60', true);
CREATE TABLE users (id serial PRIMARY KEY, username text);
INSERT INTO users(username) VALUES ('admin@test.local');
CREATE TABLE access_groups (id text PRIMARY KEY);
INSERT INTO access_groups VALUES ('kb-all');
CREATE TABLE documents (id serial PRIMARY KEY, title text);
INSERT INTO documents(title) VALUES ('Leave policy'), ('VPN guide');
CREATE TABLE audit_log (id serial PRIMARY KEY, action text);
INSERT INTO audit_log(action) VALUES ('document.upload');
SQL

export GNUPGHOME="$root/gnupg"
mkdir -m 700 "$GNUPGHOME"
gpg --batch --quiet --passphrase '' --pinentry-mode loopback \
  --quick-gen-key "KB backup test <backup@test.local>" future-default default 1d 2>/dev/null
fpr="$(gpg --batch --with-colons --list-keys backup@test.local | awk -F: '$1 == "fpr" { print $10; exit }')"
[[ -n "$fpr" ]] || fail "no test key"

export HOME="$root/home"
mkdir -p "$HOME/.gbrain"
echo "KB_TEST=1" > "$HOME/.gbrain/kb.env"
props="$root/local.properties"
printf 'DB_USER=kbtest\nDB_%s=%s\n' "PASSWORD" "$(head -c 12 /dev/urandom | base64)" > "$props"
backup() { KB_PROPS="$props" KB_DB=kbsrc bash "$scripts/backup.sh" "$@"; }

if KB_BACKUP_REQUIRE_ENCRYPTION=true backup "$root/plain" 2>/dev/null; then fail "a plain backup was not refused"; fi
[[ -z "$(ls -A "$root/plain" 2>/dev/null)" ]] || fail "a refused backup still wrote files"
pass "KB_BACKUP_REQUIRE_ENCRYPTION refuses a backup without a recipient"

KB_BACKUP_GPG_RECIPIENT="$fpr" backup "$root/out" 2>"$root/backup.err" || { cat "$root/backup.err"; fail "backup failed"; }
dump="$(ls "$root/out"/knowledgebridge-*.dump.gpg)"
ls "$root/out"/secrets-*.tar.gz.gpg >/dev/null || fail "the secrets bundle is not encrypted"
[[ -z "$(ls "$root/out" | grep -E '\.(dump|tar\.gz|partial)$' || true)" ]] || fail "a plain or partial copy was left on disk"
gpg --batch --list-packets "$dump" 2>/dev/null | grep -q "pubkey enc packet" || fail "the dump is not public-key encrypted"
pass "backup.sh encrypts the dump and the secrets bundle, leaves no plain copy and exits 0 without --with-index"

bash "$scripts/restore-drill.sh" "$dump" 2>"$root/drill.err" || { cat "$root/drill.err"; fail "the restore drill failed"; }
last="$(tail -1 "$root/out/restore-drills.jsonl")"
[[ "$last" == *'"result":"ok"'* && "$last" == *'"documents":2'* && "$last" == *'"schemaVersion":"60"'* ]] \
  || fail "unexpected drill log: $last"
[[ "$(psql -X -At -d postgres -c "SELECT count(*) FROM pg_database WHERE datname LIKE 'kb_restore_drill_%'")" == 0 ]] \
  || fail "the scratch database was left behind"
pass "restore-drill.sh decrypts, restores, counts and cleans up: $last"

size="$(stat -c %s "$dump")"
printf '\xff' | dd of="$dump" bs=1 seek=$(( size / 2 )) conv=notrunc status=none
if bash "$scripts/restore-drill.sh" "$dump" 2>/dev/null; then fail "a changed backup passed the drill"; fi
[[ "$(tail -1 "$root/out/restore-drills.jsonl")" == *'"reason":"checksum"'* ]] || fail "the checksum did not catch the change"
rm "$root/out"/knowledgebridge-*.sha256
if bash "$scripts/restore-drill.sh" "$dump" 2>/dev/null; then fail "a changed backup without a manifest passed the drill"; fi
[[ "$(tail -1 "$root/out/restore-drills.jsonl")" == *'"reason":"decrypt"'* ]] || fail "gpg did not catch the change"
pass "a changed backup fails the drill (checksum, and gpg integrity without the manifest)"
echo "All backup and restore checks passed."
