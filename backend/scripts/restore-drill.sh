#!/usr/bin/env bash
# Proves a backup can be restored: checks its checksum, decrypts it, restores it into a scratch database, runs sanity
# checks, then drops the scratch database. Run it after every backup, or at least weekly, and keep the log as evidence
# for auditors.
#
#   restore-drill.sh <knowledgebridge-STAMP.dump[.gpg]> [--keep]
#
# Connection: the standard PostgreSQL variables (PGHOST, PGPORT, PGUSER, and PGPASSWORD or ~/.pgpass); the role needs
# CREATEDB. Use a separate drill server where possible, never one that serves people. The private key that opens .gpg
# files must be in the keyring of whoever runs the drill (GNUPGHOME picks another keyring); the backup machine itself
# should not hold it. One JSON line per drill is appended to KB_DRILL_LOG (default: restore-drills.jsonl beside the
# backup). KB_DRILL_MIN_DOCUMENTS fails the drill when fewer documents came back. --keep leaves the scratch database.
set -euo pipefail

file="${1:?usage: restore-drill.sh <knowledgebridge-STAMP.dump[.gpg]> [--keep]}"
keep=false
[[ "${2:-}" == "--keep" ]] && keep=true
[[ -f "$file" ]] || { echo "No such backup: $file" >&2; exit 2; }
dir="$(cd "$(dirname "$file")" && pwd)"
name="$(basename "$file")"
log="${KB_DRILL_LOG:-$dir/restore-drills.jsonl}"
scratch="kb_restore_drill_$(date +%Y%m%d%H%M%S)_$$"
work="$(mktemp -d)"
started="$(date +%s)"
result="failed"
reason="unexpected-error"
details=""

finish() {
  local code=$?
  rm -rf "$work"
  if ! $keep; then psql -X -q -d postgres -c "DROP DATABASE IF EXISTS \"$scratch\"" >/dev/null 2>&1 || true; fi
  printf '{"at":"%s","backup":"%s","result":"%s","reason":"%s","seconds":%s%s}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    "$name" "$result" "$reason" "$(( $(date +%s) - started ))" "$details" >> "$log"
  echo "Restore drill: $result${reason:+ ($reason)}. Logged to $log" >&2
  exit "$code"
}
trap finish EXIT

fail() {
  reason="$1"
  echo "$2" >&2
  exit 1
}

stamp="${name#knowledgebridge-}"
stamp="${stamp%%.*}"
manifest="$dir/knowledgebridge-$stamp.sha256"
if [[ -f "$manifest" ]]; then
  line="$(awk -v n="$name" '$2 == n' "$manifest")"
  [[ -n "$line" ]] || fail checksum "The manifest does not list $name."
  (cd "$dir" && printf '%s\n' "$line" | sha256sum --check --status) || fail checksum "$name does not match its checksum."
else
  echo "No checksum manifest beside the backup; the checksum step is skipped." >&2
fi

dump="$work/restore.dump"
case "$name" in
  *.gpg) gpg --batch --quiet --decrypt --output "$dump" "$file" 2>"$work/gpg.err" \
           || fail decrypt "gpg could not decrypt it (is the custodian's private key in this keyring?)." ;;
  *) cp -- "$file" "$dump" ;;
esac
pg_restore --list "$dump" >/dev/null 2>&1 || fail format "This is not a pg_dump custom-format archive."

psql -X -q -v ON_ERROR_STOP=1 -d postgres -c "CREATE DATABASE \"$scratch\"" >/dev/null \
  || fail createdb "Could not create the scratch database (the role needs CREATEDB)."
pg_restore --no-owner --no-privileges --exit-on-error -d "$scratch" "$dump" 2>"$work/restore.err" \
  || { tail -3 "$work/restore.err" >&2; fail restore "pg_restore stopped with an error."; }

q() { psql -X -At -v ON_ERROR_STOP=1 -d "$scratch" -c "$1" 2>/dev/null; }
version="$(q "SELECT version FROM flyway_schema_history WHERE success ORDER BY installed_rank DESC LIMIT 1")" \
  || fail schema "The Flyway history table is missing."
[[ "$(q "SELECT count(*) FROM flyway_schema_history WHERE NOT success")" == "0" ]] || fail schema "A migration had failed."
declare -A count
for table in users documents access_groups audit_log; do
  count[$table]="$(q "SELECT count(*) FROM $table")" || fail tables "The $table table is missing."
done
(( count[users] > 0 )) || fail empty "The backup has no user accounts."
(( count[documents] >= ${KB_DRILL_MIN_DOCUMENTS:-0} )) || fail empty "Only ${count[documents]} documents came back."

details=",\"schemaVersion\":\"$version\",\"users\":${count[users]},\"documents\":${count[documents]}"
details+=",\"groups\":${count[access_groups]},\"auditEntries\":${count[audit_log]}"
result="ok"
reason=""
echo "Restored schema version $version: ${count[users]} users, ${count[documents]} documents." >&2
