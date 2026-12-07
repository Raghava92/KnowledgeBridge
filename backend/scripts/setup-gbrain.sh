#!/usr/bin/env bash
# One-time setup of GBrain, the search index, for development on Linux, macOS or WSL (Windows).
#
#   bash backend/scripts/setup-gbrain.sh                install, create the index, start the gbrain-kb service
#   bash backend/scripts/setup-gbrain.sh --no-service   the same without the systemd service (macOS, or to test)
#
# What it does, each step skipped when already done:
#   1. installs GBrain at the version the backend is tested with (needs git and Bun);
#   2. creates the index (~/.gbrain) with the same embedding model as production;
#   3. creates the two built-in knowledge groups, kb-all (everyone) and kb-eng (engineering), each with its own
#      read-write token in ~/.gbrain/tokens/<group>.token, readable only by you. Tokens are never printed;
#   4. installs and starts the systemd user service gbrain-kb on http://127.0.0.1:3131/mcp.
# A group whose token file is missing gets a new token, which replaces any older token of that group.
# Semantic search needs OPENROUTER_API_KEY in ~/.gbrain/kb.env (the service reads it); without it search is keyword-only.
set -euo pipefail

REF="${GBRAIN_REF:-v0.60.328.0}"
EMBEDDING_MODEL="${GBRAIN_EMBEDDING_MODEL:-openrouter:openai/text-embedding-3-small}"
EMBEDDING_DIMENSIONS="${GBRAIN_EMBEDDING_DIMENSIONS:-1536}"
EXPANSION_MODEL="${GBRAIN_EXPANSION_MODEL:-openrouter:anthropic/claude-haiku-4.5}"
UNIT="gbrain-kb"
GROUP_DIR="$HOME/.gbrain/tokens"
SOURCES="$HOME/kb-sources"
service=true
if [[ "${1:-}" == "--no-service" ]]; then service=false; fi

export PATH="$HOME/.bun/bin:$PATH"

need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "$1 is missing. $2" >&2
    exit 2
  fi
}

install_gbrain() {
  if command -v gbrain >/dev/null 2>&1; then return; fi
  local src="$HOME/gbrain"
  if [[ ! -d "$src/.git" ]]; then
    git clone --quiet --depth 1 --branch "$REF" https://github.com/garrytan/gbrain.git "$src"
  fi
  (cd "$src" && bun install --production >/dev/null)
  mkdir -p "$HOME/.bun/bin"
  ln -sf "$src/src/cli.ts" "$HOME/.bun/bin/gbrain"
  echo "GBrain $REF installed."
}

create_index() {
  if [[ -f "$HOME/.gbrain/config.json" ]]; then return; fi
  gbrain init --pglite --non-interactive \
    --embedding-model "$EMBEDDING_MODEL" --embedding-dimensions "$EMBEDDING_DIMENSIONS" \
    --expansion-model "$EXPANSION_MODEL" >/dev/null
  echo "Index created in ~/.gbrain."
}

ensure_group() {
  local id="$1" dir
  if ! gbrain sources list 2>/dev/null | grep -Eq "^[[:space:]]+${id}[[:space:]]"; then
    dir="$SOURCES/$id.$(date +%Y%m%d-%H%M%S)"
    mkdir -p "$dir"
    git -C "$dir" init -q
    echo "# $id" > "$dir/README.md"
    git -C "$dir" add .
    git -C "$dir" -c user.name=kb -c user.email=kb@localhost commit -qm init
    gbrain sources add "$id" --path "$dir" --no-federated >/dev/null
  fi
  if [[ -s "$GROUP_DIR/$id.token" ]]; then return; fi
  gbrain auth revoke "kb-$id" >/dev/null 2>&1 || true
  local value
  value="$(gbrain auth create "kb-$id" --scopes read,write 2>&1 | grep -o 'gbrain_[A-Za-z0-9_-]*' | head -1 || true)"
  if [[ -z "$value" ]]; then
    echo "could not create the token for $id" >&2
    exit 3
  fi
  gbrain auth rescope --token "kb-$id" --sources "$id" >/dev/null
  (umask 077 && printf '%s' "$value" > "$GROUP_DIR/$id.token")
  echo "Group $id ready; its token is in $GROUP_DIR/$id.token."
}

install_service() {
  local unit="$HOME/.config/systemd/user/$UNIT.service"
  if [[ ! -f "$HOME/.gbrain/kb.env" ]]; then
    (umask 077 && echo "OPENROUTER_API_KEY=" > "$HOME/.gbrain/kb.env")
  fi
  if [[ ! -f "$unit" ]]; then
    mkdir -p "$(dirname "$unit")"
    cat > "$unit" <<'EOF'
[Unit]
Description=GBrain HTTP MCP for KnowledgeBridge
[Service]
EnvironmentFile=%h/.gbrain/kb.env
Environment=PATH=%h/.bun/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=%h/.bun/bin/gbrain serve --http --port 3131 --suppress-bootstrap-token
Restart=on-failure
[Install]
WantedBy=default.target
EOF
  fi
  systemctl --user daemon-reload
  systemctl --user enable --now "$UNIT" >/dev/null 2>&1
  echo "Service $UNIT is running on http://127.0.0.1:3131/mcp."
}

need git "Install it (Ubuntu: sudo apt install git; macOS: xcode-select --install)."
need bun "Install it with: curl -fsSL https://bun.sh/install | bash   then open a new terminal."
install_gbrain
# The index allows one writer: pause the running service while groups change, and always start it again.
if $service && systemctl --user is-active --quiet "$UNIT" 2>/dev/null; then
  systemctl --user stop "$UNIT"
  trap 'systemctl --user start "$UNIT"' EXIT
fi
create_index
mkdir -p "$GROUP_DIR" "$SOURCES"
chmod 700 "$GROUP_DIR"
ensure_group kb-all
ensure_group kb-eng
if $service; then
  trap - EXIT
  install_service
fi
echo "Done. Copy the two tokens into backend/config/local.properties (GBRAIN_TOKEN and GBRAIN_TOKEN_KB_ENG)."
