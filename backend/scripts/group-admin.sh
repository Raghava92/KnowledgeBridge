#!/usr/bin/env bash
# Creates or removes the GBrain source and token behind a knowledge group.
#
#   group-admin.sh create <group-id>   registers source <id>, prints "TOKEN=<token>" as the only token output
#   group-admin.sh remove <group-id>   revokes the token and removes the (empty) source if it exists; its folders are moved aside
#
# Both actions can be repeated safely: create reuses a registered source, remove skips a source that does not exist.
# GBrain records every checkout path with the identity (inode) of its folder and refuses a new folder at a path it has
# seen (recovery_required), so each new source gets a path never used before: <root>/<group-id>.<timestamp>.
# Test: backend/scripts/tests/group-admin.test.sh
#
# Called by the backend (GroupProvisioner) with a fixed argument list. GBrain on PGLite allows one writer, so the
# search service is stopped while sources and tokens change and is ALWAYS started again (trap), even on failure.
# stdout carries only the token line; everything else goes to stderr or /dev/null so the token is never logged.
set -euo pipefail

action="${1:-}"
id="${2:-}"
if [[ ! "$action" =~ ^(create|remove)$ ]] || [[ ! "$id" =~ ^[a-z][a-z0-9-]{1,30}$ ]]; then
  echo "usage: group-admin.sh create|remove <group-id>  (id: lowercase letters, digits, hyphens)" >&2
  exit 2
fi
if [[ "$id" == "kb-all" ]]; then
  echo "kb-all is a system group" >&2
  exit 2
fi

export PATH="$HOME/.bun/bin:$PATH"
UNIT="gbrain-kb"
ROOT="$HOME/kb-sources"

# shellcheck disable=SC1090
set -a; . "$HOME/.gbrain/kb.env"; set +a

restart() {
  systemctl --user start "$UNIT" || true
  for _ in $(seq 1 45); do
    curl -sf http://127.0.0.1:3131/health >/dev/null 2>&1 && return 0
    sleep 1
  done
  echo "warning: $UNIT did not report healthy within 45 seconds" >&2
}
trap restart EXIT

systemctl --user stop "$UNIT"
sleep 2

registered() { gbrain sources list 2>/dev/null | grep -Eq "^[[:space:]]+${id}[[:space:]]"; }
set_aside() {
  mkdir -p "$ROOT/.removed"
  mv "$1" "$ROOT/.removed/$(basename "$1")-removed-$(date +%Y%m%d-%H%M%S)"
}
# Folders of this group: the old fixed path and the dated ones (ids have no dots, so "<id>.*" is this group only).
set_aside_all() {
  local old
  for old in "$ROOT/$id" "$ROOT/$id".*; do
    if [[ -d "$old" ]]; then set_aside "$old"; fi
  done
}

if [[ "$action" == "create" ]]; then
  if ! registered; then
    # Leftover folders are moved aside, never deleted; the new source gets a path GBrain has never claimed.
    set_aside_all
    dir="$ROOT/$id.$(date +%Y%m%d-%H%M%S-%N)"
    mkdir -p "$dir"
    git -C "$dir" init -q
    echo "# $id" > "$dir/README.md"
    git -C "$dir" add .
    git -C "$dir" -c user.name=kb -c user.email=kb@localhost commit -qm init
    gbrain sources add "$id" --path "$dir" --no-federated >/dev/null
  fi
  gbrain auth revoke "kb-$id" >/dev/null 2>&1 || true
  out="$(gbrain auth create "kb-$id" --scopes read,write 2>&1)"
  token="$(grep -o 'gbrain_[A-Za-z0-9_-]*' <<<"$out" | head -1 || true)"
  if [[ -z "$token" ]]; then
    echo "could not read the new token" >&2
    exit 3
  fi
  gbrain auth rescope --token "kb-$id" --sources "$id" >/dev/null
  echo "TOKEN=$token"
else
  gbrain auth revoke "kb-$id" >/dev/null 2>&1 || true
  # A group whose source was never created (or is already gone) has nothing to remove.
  if registered; then gbrain sources remove "$id" --confirm-destructive >/dev/null; fi
  set_aside_all
fi
