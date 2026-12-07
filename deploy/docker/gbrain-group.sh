#!/bin/sh
# Creates or removes the GBrain source and token behind one knowledge group, inside the GBrain container.
#
#   gbrain-group.sh create <group-id>   registers source <id>, prints "TOKEN=<token>" as the only stdout line
#   gbrain-group.sh remove <group-id>   revokes the token and removes the source; its folders are moved aside
#
# The container counterpart of backend/scripts/group-admin.sh. It is run only by gbrain-supervisor.ts, which stops the
# search service first because GBrain on PGLite allows one writer. Both actions can be repeated safely.
set -eu

action="${1:-}"
id="${2:-}"
case "$action" in create|remove) ;; *) echo "usage: gbrain-group.sh create|remove <group-id>" >&2; exit 2 ;; esac
if ! printf '%s' "$id" | grep -Eq '^[a-z][a-z0-9-]{1,30}$' || [ "$id" = "kb-all" ]; then
  echo "invalid or system group id" >&2
  exit 2
fi

ROOT="$HOME/kb-sources"

registered() { gbrain sources list 2>/dev/null | grep -Eq "^[[:space:]]+${id}[[:space:]]"; }
set_aside_all() {
  mkdir -p "$ROOT/.removed"
  for old in "$ROOT/$id" "$ROOT/$id".*; do
    if [ -d "$old" ]; then mv "$old" "$ROOT/.removed/$(basename "$old")-removed-$(date +%Y%m%d-%H%M%S)"; fi
  done
}

if [ "$action" = "create" ]; then
  if ! registered; then
    # GBrain refuses a new folder at a path it has seen before, so every new source gets a fresh dated path.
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
  token="$(gbrain auth create "kb-$id" --scopes read,write 2>&1 | grep -o 'gbrain_[A-Za-z0-9_-]*' | head -1 || true)"
  if [ -z "$token" ]; then
    echo "could not read the new token" >&2
    exit 3
  fi
  gbrain auth rescope --token "kb-$id" --sources "$id" >/dev/null
  echo "TOKEN=$token"
else
  gbrain auth revoke "kb-$id" >/dev/null 2>&1 || true
  if registered; then gbrain sources remove "$id" --confirm-destructive >/dev/null; fi
  set_aside_all
fi
