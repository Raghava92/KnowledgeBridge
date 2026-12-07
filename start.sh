#!/usr/bin/env bash
# Starts KnowledgeBridge on Linux or macOS with one command.
#
#   ./start.sh           Everything in Docker (database, search, backend, HTTPS web app) at https://localhost.
#                        The first run writes deploy/docker/.env with new random values.
#   ./start.sh --dev     Development: starts GBrain, the backend (log in .runtime/backend.log) and the web app at
#                        http://localhost:5173. Ctrl+C stops both. Needs the one-time setup in docs/SETUP.md, Steps 15 to 20.
#   ./start.sh --check   Only reports what is installed, what is missing and how to fix it. Changes nothing.
#   ./start.sh --stop    Stops the Docker containers (data is kept).
# When something is missing, the script says what it is, how to install or fix it, and which Setup Guide step covers it.
# Secrets are never printed: they stay in deploy/docker/.env or backend/config/local.properties.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="$ROOT/deploy/docker/.env"
COMPOSE=(docker compose -f "$ROOT/deploy/docker/compose.yml" --env-file "$ENV_FILE")
export PATH="$HOME/.bun/bin:$PATH"

has() { command -v "$1" >/dev/null 2>&1; }

port_open() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

is_macos() { [[ "$(uname -s)" == Darwin ]]; }

is_wsl() { [[ -r /proc/version ]] && grep -qi microsoft /proc/version; }

open_url() {
  if has xdg-open; then xdg-open "$1" >/dev/null 2>&1 || true
  elif has open; then open "$1" || true
  fi
}

# Stops with a plain explanation: what is wrong, numbered steps to fix it, and the Setup Guide step that covers it.
#   fail_help "problem" "Step N" "first step" "second step" ...
fail_help() {
  local problem="$1" guide="$2" number=1 step
  shift 2
  {
    echo
    echo "KnowledgeBridge cannot start yet: $problem"
    echo 'What to do:'
    for step in "$@"; do
      echo "  $number. $step"
      number=$((number + 1))
    done
    echo "Setup Guide: docs/SETUP.md, $guide (also the Setup Guide PDF behind the Documentation icon on the home page)."
    echo 'Then run this command again. ./start.sh --check lists everything that is still missing.'
  } >&2
  exit 2
}

# The install command for a package on this system, as the Setup Guide gives it.
install_hint() {
  if is_macos; then echo "brew install $1"; else echo "sudo apt update && sudo apt install -y $2"; fi
}

# The Java major version on PATH (8 for "1.8.0"), or 0 when it cannot be read.
java_major() {
  local text major
  text="$(java -version 2>&1 | head -n 1)" || true
  major="$(printf '%s' "$text" | sed -n 's/.*version "\([0-9]*\)\.\{0,1\}\([0-9]*\).*/\1 \2/p')"
  case "$major" in
    '1 '*) echo "${major#1 }" ;;
    '') echo 0 ;;
    *) echo "${major%% *}" ;;
  esac
}

# The Node.js version on PATH without the leading v, or nothing.
node_version() { node --version 2>/dev/null | sed -n 's/^v\([0-9]*\.[0-9]*\.[0-9]*\).*/\1/p'; }

# True for a Node.js version the web app supports: 22.22.2+, 24.15+ or 26 or newer.
node_supported() {
  local major minor patch
  IFS=. read -r major minor patch <<< "${1:-0.0.0}"
  if (( major >= 26 )); then return 0; fi
  if (( major == 24 )); then (( minor >= 15 )); return; fi
  if (( major == 22 )); then (( minor > 22 || (minor == 22 && patch >= 2) )); return; fi
  return 1
}

# systemd runs GBrain as a service on Linux (and in WSL); macOS has none and runs GBrain beside the app.
systemd_running() { [[ "$(ps -p 1 -o comm= 2>/dev/null)" == systemd ]]; }

check_development_tools() {
  local java node
  has java || fail_help 'Java 21 (JDK) is not installed, or this terminal cannot find it.' 'Step 15' \
    "Run: $(install_hint '--cask temurin@21' 'openjdk-21-jdk')" \
    'Close this terminal and open a new one.'
  java="$(java_major)"
  (( java >= 21 )) || fail_help "Java $java is found first on PATH; KnowledgeBridge needs Java 21 or newer." 'Step 15' \
    "Run: $(install_hint '--cask temurin@21' 'openjdk-21-jdk')" \
    'Make Java 21 the default (Linux: sudo update-alternatives --config java; macOS: export JAVA_HOME=$(/usr/libexec/java_home -v 21)).' \
    'Close this terminal and open a new one.'
  has mvn || fail_help 'Maven is not installed.' 'Step 15' \
    "Run: $(install_hint maven maven)" \
    'Close this terminal and open a new one.'
  if ! has node || ! has npm; then
    if is_macos; then
      fail_help 'Node.js (with npm) is not installed.' 'Step 15' 'Run: brew install node@22' 'Close this terminal and open a new one.'
    fi
    fail_help 'Node.js (with npm) is not installed.' 'Step 15' \
      'Install Node.js 22 or newer from https://nodejs.org/en/download (the distribution packages are often too old).' \
      'Close this terminal and open a new one.'
  fi
  node="$(node_version)"
  node_supported "$node" || fail_help "Node.js $node is not supported; the web app needs 22.22.2 or newer (22, 24.15+ or 26+)." 'Step 15' \
    'Install a current Node.js from https://nodejs.org/en/download (macOS: brew upgrade node@22).' \
    'Close this terminal and open a new one.'
  [[ -f "$ROOT/backend/config/local.properties" ]] ||
    fail_help 'the development settings file backend/config/local.properties does not exist.' 'Step 19' \
    'Run: cp backend/config/local.properties.example backend/config/local.properties' \
    'Run: nano backend/config/local.properties' \
    'Fill in DB_PASSWORD, GBRAIN_TOKEN, GBRAIN_TOKEN_KB_ENG, KB_SECRET_KEY and the other values Step 19 explains.'
  has psql || fail_help 'PostgreSQL is not installed.' 'Step 17' \
    "Run: $(install_hint postgresql@18 postgresql)" \
    "Start it: $(if is_macos; then echo 'brew services start postgresql@18'; else echo 'sudo systemctl enable --now postgresql'; fi)" \
    'Create the database as Step 17 shows (bash backend/config/create-db.sh).'
  if ! is_macos && ! systemd_running; then
    if is_wsl; then
      fail_help 'systemd is off in this WSL distribution, and the search service (GBrain) needs it.' 'Step 16' \
        "Run: printf '[boot]\\nsystemd=true\\n' | sudo tee /etc/wsl.conf" \
        'In Windows PowerShell run: wsl --shutdown' \
        'Open the Linux window again.'
    fi
    fail_help 'systemd is not running, and the search service (GBrain) needs it.' 'Step 18' \
      'Use a Linux system that boots with systemd (most current distributions do).'
  fi
}

show_row() { printf '  %-9s %-24s %s\n' "$1" "$2" "${3:-}"; }

show_tools() {
  local todo=() java node item number=1
  echo 'Docker start (default):'
  if has git; then show_row found git 'getting and updating the code'
  else show_row missing git 'getting and updating the code'; todo+=("Git: $(install_hint git git) (Step 3)"); fi
  if has openssl; then show_row found openssl 'creates the random values once'
  else show_row missing openssl 'creates the random values once'; todo+=("OpenSSL: $(install_hint openssl openssl) (Step 3)"); fi
  if has docker; then
    show_row found docker containers
    if docker info >/dev/null 2>&1; then show_row running 'Docker engine'
    elif is_macos; then show_row stopped 'Docker engine' 'open Docker Desktop (./start.sh opens it too)'
    elif is_wsl; then show_row stopped 'Docker engine' 'start Docker Desktop on Windows; turn on WSL integration (Step 5)'
    else show_row stopped 'Docker engine' 'sudo systemctl start docker; check the docker group (Step 26)'; fi
    docker compose version >/dev/null 2>&1 || { show_row missing 'Compose plugin'; todo+=('Docker Compose plugin (Step 5)'); }
  else
    show_row missing docker containers
    todo+=('Docker: Docker Desktop on macOS, Docker Engine with the Compose plugin on Linux (Step 5)')
  fi
  echo
  echo 'Development (./start.sh --dev):'
  if has java; then
    java="$(java_major)"
    if (( java >= 21 )); then show_row found "java $java" backend
    else show_row 'too old' "java $java" 'needs 21 or newer'; todo+=('Java 21 (Step 15)'); fi
  else show_row missing java backend; todo+=("Java 21: $(install_hint '--cask temurin@21' 'openjdk-21-jdk') (Step 15)"); fi
  if has mvn; then show_row found mvn 'backend build'
  else show_row missing mvn 'backend build'; todo+=("Maven: $(install_hint maven maven) (Step 15)"); fi
  node="$(has node && node_version || true)"
  if [[ -n "$node" ]] && node_supported "$node"; then show_row found "node $node" 'web app'
  elif [[ -n "$node" ]]; then show_row 'too old' "node $node" 'needs 22.22.2 or newer'; todo+=('Node.js 22.22.2 or newer (Step 15)')
  else show_row missing node 'web app'; todo+=('Node.js 22 or newer from https://nodejs.org/en/download (Step 15)'); fi
  if has psql; then show_row found psql database
  else show_row missing psql database; todo+=("PostgreSQL: $(install_hint postgresql@18 postgresql) (Step 17)"); fi
  if ! is_macos; then
    if systemd_running; then show_row on systemd
    else show_row off systemd 'needed by GBrain'; todo+=('systemd (Step 16 in WSL)'); fi
  fi
  if has bun; then show_row found bun 'runs GBrain'; else show_row missing bun 'runs GBrain'; todo+=('Bun (Step 18)'); fi
  if has gbrain; then show_row found gbrain search
  else show_row missing gbrain search; todo+=('GBrain: bash backend/scripts/setup-gbrain.sh (Step 18)'); fi
  if [[ -f "$ROOT/backend/config/local.properties" ]]; then show_row found local.properties 'development settings'
  else show_row missing local.properties 'development settings'; todo+=('backend/config/local.properties (Step 19)'); fi
  echo
  echo 'Optional (recordings and local re-ranking in development):'
  if has python3; then show_row found python3; else show_row missing python3 'Python 3.12 (Step 23)'; fi
  if has ffmpeg; then show_row found ffmpeg; else show_row missing ffmpeg "$(install_hint ffmpeg ffmpeg) (Step 23)"; fi
  if [[ -d "$ROOT/tools/media/.venv" ]]; then show_row found tools/media/.venv
  else show_row missing tools/media/.venv 'Python environment (Step 23)'; fi
  echo
  if (( ${#todo[@]} )); then
    echo 'To do, in this order (steps in docs/SETUP.md, also the Setup Guide PDF on the home page):'
    for item in "${todo[@]}"; do echo "  $number. $item"; number=$((number + 1)); done
    echo 'After installing a tool, open a new terminal. After joining the docker group, sign out and in again.'
  else
    echo 'Everything needed is installed.'
  fi
}

random_value() { openssl rand "$@" | tr -d '\n'; }

init_docker_settings() {
  [[ -f "$ENV_FILE" ]] && return
  has openssl || fail_help 'openssl is missing (needed once to create random values).' 'Step 3' \
    "Run: $(install_hint openssl openssl)"
  local line name
  # The three required values start empty in the example; each gets a new random value.
  (umask 077
    while IFS= read -r line || [[ -n "$line" ]]; do
      name="${line%=}"
      case "$line" in
        DB_PASSWORD=|KB_SETUP_TOKEN=) echo "$name=$(random_value -hex 24)" ;;
        KB_SECRET_KEY=) echo "$name=$(random_value -base64 32)" ;;
        *) echo "$line" ;;
      esac
    done < "$ROOT/deploy/docker/.env.example" > "$ENV_FILE")
  echo 'Created deploy/docker/.env with new random values (kept on this computer, ignored by Git).'
}

# Docker must be installed and its engine running. On macOS a closed Docker Desktop is opened and awaited.
check_docker() {
  if ! has docker; then
    if is_macos; then
      fail_help 'Docker Desktop is not installed.' 'Step 5' \
        'Run: brew install --cask docker-desktop (or download it from docker.com)' \
        'Open Docker Desktop from Applications, accept its terms and wait until it says "Engine running".' \
        'Close this terminal and open a new one.'
    fi
    fail_help 'Docker is not installed.' 'Step 5' \
      'Install Docker Engine and the Compose plugin for your distribution: https://docs.docker.com/engine/install/' \
      'Run: sudo usermod -aG docker $USER, then sign out and in again (or run: newgrp docker).'
  fi
  docker compose version >/dev/null 2>&1 || fail_help 'the Docker Compose plugin is missing.' 'Step 5' \
    "$(if is_macos; then echo 'Update Docker Desktop.'; else echo 'Run: sudo apt install -y docker-compose-plugin'; fi)"
  docker info >/dev/null 2>&1 && return
  if is_macos; then
    echo 'Docker Desktop is not running. Opening it (this can take a minute or two)...'
    open -a Docker || true
    local waited=0
    while (( waited < 180 )); do
      sleep 5
      waited=$((waited + 5))
      docker info >/dev/null 2>&1 && { echo 'Docker engine running.'; return; }
    done
    fail_help 'Docker Desktop did not report "Engine running".' 'Step 5 and Step 26 (Docker Not Running)' \
      'Open Docker Desktop and read its message. Accept its terms if it asks.' \
      'Wait until it says "Engine running".'
  fi
  if is_wsl; then
    fail_help 'Docker is not reachable from this WSL distribution.' 'Step 5 and Step 26 (Docker Not Running)' \
      'Start Docker Desktop on Windows and wait until it says "Engine running".' \
      'In Docker Desktop: Settings > Resources > WSL integration, turn on this distribution, then Apply.'
  fi
  fail_help 'Docker is not running, or this user may not use it.' 'Step 26 (Docker Permission Error)' \
    'Run: sudo systemctl enable --now docker' \
    'Run: sudo usermod -aG docker $USER' \
    'Sign out and in again (or run: newgrp docker).'
}

start_docker() {
  check_docker
  init_docker_settings
  echo 'Building and starting the four containers (the first time takes several minutes)...'
  "${COMPOSE[@]}" up -d --build --wait --wait-timeout 900 || fail_help 'the containers did not become healthy.' \
    'Step 26 (Unhealthy Containers)' \
    'See which one failed: docker compose -f deploy/docker/compose.yml ps' \
    'Read its log: docker compose -f deploy/docker/compose.yml logs --tail 50 <name>' \
    'If ports 80 or 443 are taken by another program, stop that program first.'
  echo
  echo 'KnowledgeBridge is running at https://localhost'
  echo 'First visit: choose "Create the first administrator" and enter KB_SETUP_TOKEN from deploy/docker/.env.'
  open_url https://localhost
}

start_search() {
  if port_open 3131; then echo 'GBrain already running on port 3131.'; return; fi
  if has systemctl && systemctl --user cat gbrain-kb >/dev/null 2>&1; then
    systemctl --user start gbrain-kb || fail_help 'GBrain did not start.' 'Step 18 and Step 26 (GBrain Restart Loop)' \
      'Run: systemctl --user status gbrain-kb' \
      'Read the reason it gives; Step 26 lists the usual causes.'
    echo 'GBrain started (service gbrain-kb).'
  elif has gbrain; then
    mkdir -p "$ROOT/.runtime"
    # macOS has no systemd: run GBrain beside the app, with the key from ~/.gbrain/kb.env when it is there.
    (set -a; [[ -f "$HOME/.gbrain/kb.env" ]] && . "$HOME/.gbrain/kb.env"; set +a
      exec gbrain serve --http --port 3131 --suppress-bootstrap-token) > "$ROOT/.runtime/gbrain.log" 2>&1 &
    PIDS+=("$!")
    echo 'GBrain started (log in .runtime/gbrain.log).'
  else
    fail_help 'the search service (GBrain) is not installed.' 'Step 18' \
      'Install Bun as Step 18 shows (https://bun.sh), then open a new terminal.' \
      "Run: bash backend/scripts/setup-gbrain.sh$(if is_macos; then echo ' --no-service'; fi)   (it ends with \"Done.\")"
  fi
}

start_development() {
  check_development_tools
  PIDS=()
  # ${PIDS[@]+...} keeps bash 3.2 (the macOS default) from calling an empty array unbound under set -u.
  trap 'kill ${PIDS[@]+"${PIDS[@]}"} 2>/dev/null || true' EXIT INT TERM
  start_search
  [[ -d "$ROOT/tools/media/.venv" ]] ||
    echo 'Note: recordings and local re-ranking stay off until the Python environment exists (Step 23, optional).'
  mkdir -p "$ROOT/.runtime"
  if port_open 8080; then
    echo 'Backend already running on port 8080.'
  else
    (cd "$ROOT/backend" && exec mvn -q spring-boot:run -Dspring-boot.run.profiles=dev) > "$ROOT/.runtime/backend.log" 2>&1 &
    PIDS+=("$!")
    echo 'Backend starting (log in .runtime/backend.log; about a minute the first time). If it stops, the log says why.'
  fi
  cd "$ROOT/frontend"
  [[ -f .env.spring ]] || cp .env.spring.example .env.spring
  [[ -d node_modules ]] || npm ci
  (sleep 5; open_url http://localhost:5173) &
  echo 'Web app on http://localhost:5173. Press Ctrl+C to stop.'
  npm run dev -- --mode spring
}

case "${1:-}" in
  --check) show_tools ;;
  --stop)
    has docker || fail_help 'the docker command is not available.' 'Step 22' 'Start Docker, or open a new terminal.'
    "${COMPOSE[@]}" down ;;
  --dev) start_development ;;
  '') start_docker ;;
  *) sed -n '2,11p' "$0"; exit 2 ;;
esac
