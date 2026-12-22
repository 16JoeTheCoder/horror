#!/usr/bin/env bash
# PreToolUse on file-writing tools: a worker or playtester may only write its own paths. Exit 2 blocks the call.
. "$(dirname "$0")/owners.sh"
in="$(cat)"; root="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}"
agent="$(jq -r '.agent_type // ""' <<<"$in")"; file="$(jq -r '.tool_input.file_path // .tool_input.notebook_path // ""' <<<"$in")"
[ -n "$agent" ] && [ -n "$file" ] || exit 0
file="$(realpath -m "$file")"
case "$file" in "$root"/*) rel="${file#"$root"/}";; *) exit 0;; esac # scratch files outside the repo are fine
if ! owned_by "$agent" "$rel"; then
  echo "$agent does not own $rel. Report what you need changed there in your handoff instead." >&2; exit 2
fi
