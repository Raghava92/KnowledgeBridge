#!/bin/sh
# First start: creates the brain, the two built-in knowledge groups (kb-all for everyone, kb-eng for engineering) and one
# read-write token per group, written to /shared/gbrain/<group>.token for the backend. Later starts reuse them and recreate
# only kb-all (the group that cannot be deleted) when it is missing; a removed group, kb-eng included, stays removed.
# Then serves GBrain over HTTP on the container network (port 3131) under gbrain-supervisor.ts, which also offers the
# backend a group-admin endpoint (port 3132) guarded by admin.token. Tokens are never printed.
set -eu

tokens=/shared/gbrain
sources="$HOME/kb-sources"

first_start=false
if [ ! -f "$HOME/.gbrain/config.json" ]; then
  first_start=true
  # Same embedding model as development (backend/scripts/setup-gbrain.sh), so a moved index keeps working.
  gbrain init --pglite --non-interactive \
    --embedding-model "${GBRAIN_EMBEDDING_MODEL:-openrouter:openai/text-embedding-3-small}" \
    --embedding-dimensions "${GBRAIN_EMBEDDING_DIMENSIONS:-1536}" \
    --expansion-model "${GBRAIN_EXPANSION_MODEL:-openrouter:anthropic/claude-haiku-4.5}" >/dev/null
fi

ensure_group() {
  id="$1"
  # A failed listing must not read as "not registered": that would move a live group's folder aside.
  if ! listed="$(gbrain sources list 2>/dev/null)"; then
    echo "could not list the GBrain sources; not changing group $id" >&2
    exit 4
  fi
  if ! printf '%s\n' "$listed" | grep -Eq "^[[:space:]]+${id}[[:space:]]"; then
    # GBrain refuses a folder at a path it has seen before (a removed group, or a start that stopped half way), so a
    # folder left at the usual path is moved aside and the source gets a fresh dated path, as gbrain-group.sh does.
    dir="$sources/$id"
    if [ -e "$dir" ]; then
      mkdir -p "$sources/.removed"
      mv "$dir" "$sources/.removed/$id-left-$(date +%Y%m%d-%H%M%S)"
      dir="$sources/$id.$(date +%Y%m%d-%H%M%S-%N)"
    fi
    mkdir -p "$dir"
    git -C "$dir" init -q
    echo "# $id" > "$dir/README.md"
    git -C "$dir" add .
    git -C "$dir" -c user.name=kb -c user.email=kb@localhost commit -qm init
    gbrain sources add "$id" --path "$dir" --no-federated >/dev/null
  fi
  if [ ! -s "$tokens/$id.token" ]; then
    gbrain auth revoke "kb-$id" >/dev/null 2>&1 || true
    token="$(gbrain auth create "kb-$id" --scopes read,write 2>&1 | grep -o 'gbrain_[A-Za-z0-9_-]*' | head -1 || true)"
    if [ -z "$token" ]; then
      echo "could not create the token for $id" >&2
      exit 3
    fi
    gbrain auth rescope --token "kb-$id" --sources "$id" >/dev/null
    # Readable by the backend's user: the volume is mounted only into the backend, and read-only there.
    umask 022
    printf '%s' "$token" > "$tokens/$id.token"
  fi
}

ensure_group kb-all
if [ "$first_start" = true ]; then ensure_group kb-eng; fi

# The backend proves it may create and remove groups with this random token (readable only through the shared volume).
if [ ! -s "$tokens/admin.token" ]; then
  umask 022
  head -c 48 /dev/urandom | base64 | tr -d '\n/+=' > "$tokens/admin.token"
fi

exec bun /usr/local/bin/gbrain-supervisor.ts
