#!/usr/bin/env bash
# Backs up KnowledgeBridge from inside WSL or Linux.
#
#   backup.sh [destination-dir] [--with-index]
#
# PostgreSQL is the source of truth (documents, originals, users, groups, encrypted model keys and group tokens).
# The GBrain index is rebuilt from it with "Re-index" on the People & access > System tab, so it is only copied
# with --with-index (this stops the search service for a few seconds).
#
# The secrets bundle (local.properties and ~/.gbrain/kb.env) contains the master key KB_SECRET_KEY. Without that key the
# encrypted model keys and group tokens in the database cannot be read, so keep the bundle, but keep it OFFLINE and
# apart from the database dump. It is written with owner-only permissions.
#
# Encryption (required in production): set KB_BACKUP_GPG_RECIPIENT to the fingerprint of the backup custodian's
# OpenPGP public key, imported here with "gpg --import". Every file is encrypted while it is written, so no plain copy
# touches the disk, and this machine never holds the key that opens the backups. KB_BACKUP_SECRETS_GPG_RECIPIENT may
# name a different custodian for the secrets bundle. KB_BACKUP_REQUIRE_ENCRYPTION=true refuses to back up without a
# recipient. A SHA-256 manifest is written beside the files; prove each backup with restore-drill.sh.
# See deploy/BACKUPS.md.
set -euo pipefail
shopt -s nullglob

dest="${1:-$HOME/kb-backups}"
with_index=false
[[ "${2:-}" == "--with-index" || "${1:-}" == "--with-index" ]] && with_index=true
[[ "${1:-}" == "--with-index" ]] && dest="$HOME/kb-backups"

props="${KB_PROPS:-$(cd "$(dirname "$0")/.." && pwd)/config/local.properties}"
db="${KB_DB:-knowledgebridge}"
keep="${KB_BACKUP_KEEP:-14}"
recipient="${KB_BACKUP_GPG_RECIPIENT:-}"
secrets_recipient="${KB_BACKUP_SECRETS_GPG_RECIPIENT:-$recipient}"
stamp="$(date +%Y%m%d-%H%M%S)"

if [[ -z "$recipient" ]]; then
  if [[ "${KB_BACKUP_REQUIRE_ENCRYPTION:-false}" == "true" ]]; then
    echo "KB_BACKUP_REQUIRE_ENCRYPTION is on but KB_BACKUP_GPG_RECIPIENT is empty: no backup was written." >&2
    exit 2
  fi
  echo "WARNING: this backup is NOT encrypted. Set KB_BACKUP_GPG_RECIPIENT (see deploy/BACKUPS.md)." >&2
fi

umask 077
mkdir -p "$dest"
restart_index=false
cleanup() {
  rm -f -- "$dest"/*.partial
  if $restart_index; then systemctl --user start gbrain-kb || true; fi
}
trap cleanup EXIT

get() { grep -E "^$1=" "$props" | head -1 | cut -d= -f2-; }
export PGPASSWORD="$(get DB_PASSWORD)"
user="$(get DB_USER)"

# Writes standard input to "$1", encrypted for the recipient "$2" when there is one.
seal() {
  if [[ -n "$2" ]]; then
    gpg --batch --yes --quiet --trust-model always --encrypt --recipient "$2" --output "$1"
  else
    cat > "$1"
  fi
}
ext() { if [[ -n "$1" ]]; then printf '.gpg'; fi; }

dump="knowledgebridge-$stamp.dump$(ext "$recipient")"
secrets="secrets-$stamp.tar.gz$(ext "$secrets_recipient")"
written=("$dump" "$secrets")

echo "Dumping PostgreSQL database $db ..." >&2
pg_dump -h 127.0.0.1 -U "$user" -Fc "$db" | seal "$dest/$dump.partial" "$recipient"
mv -- "$dest/$dump.partial" "$dest/$dump"

echo "Saving secrets bundle (keep offline) ..." >&2
tar -C / -czf - "${props#/}" "${HOME#/}/.gbrain/kb.env" | seal "$dest/$secrets.partial" "$secrets_recipient"
mv -- "$dest/$secrets.partial" "$dest/$secrets"

if $with_index; then
  echo "Copying the GBrain index (service stopped briefly) ..." >&2
  index="gbrain-index-$stamp.tar.gz$(ext "$recipient")"
  systemctl --user stop gbrain-kb
  restart_index=true
  sleep 2
  tar -C "$HOME" -czf - .gbrain | seal "$dest/$index.partial" "$recipient"
  mv -- "$dest/$index.partial" "$dest/$index"
  written+=("$index")
fi

(cd "$dest" && sha256sum -- "${written[@]}") > "$dest/knowledgebridge-$stamp.sha256"

# Keep the newest N of each kind. nullglob makes a kind with no files an empty list, not an error.
for pattern in 'knowledgebridge-*.dump' 'knowledgebridge-*.dump.gpg' 'secrets-*.tar.gz' 'secrets-*.tar.gz.gpg' \
    'gbrain-index-*.tar.gz' 'gbrain-index-*.tar.gz.gpg' 'knowledgebridge-*.sha256'; do
  files=("$dest"/$pattern)
  (( ${#files[@]} > keep )) || continue
  mapfile -t old < <(ls -1t -- "${files[@]}" | tail -n +"$((keep + 1))")
  rm -f -- "${old[@]}"
done

echo "Backup written to $dest (stamp $stamp)$( [[ -n "$recipient" ]] && printf ', encrypted' )" >&2
ls -l "$dest" | tail -n 8 >&2
