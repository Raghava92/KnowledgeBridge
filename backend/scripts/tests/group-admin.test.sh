#!/usr/bin/env bash
# Regression test for group-admin.sh: create, remove, then create the same group again.
#
# GBrain writes an ownership marker per checkout path that records the folder's inode. A new folder at a path that
# was already claimed has another inode, and GBrain refuses it with recovery_required (seen 2026-12-03 for hr-team and
# sales). The fake gbrain below enforces that rule, so the test fails if the script ever reuses a claimed path.
#
# Run in WSL or Linux:  bash backend/scripts/tests/group-admin.test.sh
set -euo pipefail

script="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/group-admin.sh"
home="$(mktemp -d)"
trap 'rm -rf "$home"' EXIT
mkdir -p "$home/.gbrain" "$home/.bun/bin" "$home/state"
: > "$home/.gbrain/kb.env"

cat > "$home/.bun/bin/gbrain" <<'FAKE'
#!/usr/bin/env bash
# A stand-in for the gbrain CLI: sources and ownership markers on disk, tokens made up per call.
set -euo pipefail
state="$HOME/state"; root="$HOME/kb-sources"
case "$1 ${2:-}" in
  "sources list")
    for f in "$state"/source-*; do [[ -e "$f" ]] && printf '  %s  %s\n' "${f##*/source-}" "$(cat "$f")"; done; exit 0 ;;
  "sources add")
    id="$3"; dir="$5"; inode="$(stat -c %i "$dir")"
    marker="$root/.gbrain-owner-$(printf '%s' "$dir" | sha256sum | cut -c1-16).json"
    if [[ -f "$marker" ]] && [[ "$(cat "$marker")" != "$inode" ]]; then
      echo "Error [recovery_required]: The physical checkout identity changed or belongs to another owner." >&2; exit 1
    fi
    echo "$inode" > "$marker"; echo "$dir" > "$state/source-$id"; exit 0 ;;
  "sources remove") rm -f "$state/source-$3"; exit 0 ;;
  "auth create") echo "Token: gbrain_$(head -c 6 /dev/urandom | od -An -tx1 | tr -d ' \n')"; exit 0 ;;
  "auth revoke"|"auth rescope") exit 0 ;;
esac
echo "fake gbrain: unexpected call: $*" >&2; exit 9
FAKE
printf '#!/usr/bin/env bash\nexit 0\n' > "$home/.bun/bin/systemctl"
printf '#!/usr/bin/env bash\nexit 0\n' > "$home/.bun/bin/curl"
printf '#!/usr/bin/env bash\nexit 0\n' > "$home/.bun/bin/sleep"
chmod +x "$home/.bun/bin/"*

run() { HOME="$home" PATH="$home/.bun/bin:$PATH" bash "$script" "$@"; }
fail() { echo "FAIL: $*" >&2; exit 1; }

out="$(run create hr-team 2>/dev/null)" || fail "first create exited $?"
[[ "$out" =~ ^TOKEN=gbrain_ ]] || fail "first create printed no token"
first="$(cat "$home/state/source-hr-team")"

run remove hr-team 2>/dev/null || fail "remove exited $?"
[[ ! -e "$home/state/source-hr-team" ]] || fail "remove left the source registered"
[[ ! -d "$first" ]] || fail "remove left the folder in place"

out="$(run create hr-team 2>&1)" || fail "second create of the same group was refused: $out"
second="$(cat "$home/state/source-hr-team")"
[[ "$second" != "$first" ]] || fail "second create reused the claimed path $first"

out="$(run create hr-team 2>/dev/null)" || fail "repeating create exited $?"
[[ "$(cat "$home/state/source-hr-team")" == "$second" ]] || fail "repeating create did not reuse the registered source"

echo "PASS: create, remove and create again use fresh paths; a repeated create reuses the registered source"
