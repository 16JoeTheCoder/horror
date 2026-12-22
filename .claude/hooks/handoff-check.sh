#!/usr/bin/env bash
# SubagentStop: a worker cannot hand off while files it owns fail to typecheck. Errors in files of the
# other, still running worker are ignored, or the two would block each other.
. "$(dirname "$0")/owners.sh"
in="$(cat)"; root="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
agent="$(jq -r '.agent_type // ""' <<<"$in")"
case "$agent" in worker-a|worker-b) ;; *) exit 0;; esac
[ "$(jq -r '.stop_hook_active // false' <<<"$in")" = true ] && exit 0 # one retry, never a loop
cd "$root/client" || exit 0; [ -x node_modules/.bin/tsc ] || exit 0
mine="$(npx tsc --noEmit --pretty false 2>&1 | grep -E '^[^ ].*error TS' | while IFS= read -r l; do
  f="${l%%(*}"; f="$(realpath -m --relative-to="$root" "$f")"; owned_by "$agent" "$f" && echo "$l"; done)"
[ -z "$mine" ] && exit 0
{ echo "Handoff refused: files you own do not typecheck."; head -20 <<<"$mine"; } >&2; exit 2
