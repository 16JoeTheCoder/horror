# Path ownership, sourced by the hooks. owned_by <agent> <repo-relative path> succeeds when the agent may write it.
owned_by() {
  case "$1" in
    worker-a) case "$2" in
      tools/sculta/*|client/public/assets/world/*|client/public/assets/monsters/*|client/public/assets/weapons/*|client/public/assets/buildables/*|client/public/assets/vehicles/*|client/src/textures/*|client/src/world/*|client/src/entities/*) return 0;; esac; return 1;;
    worker-b) case "$2" in
      client/src/net/*|client/src/lobby/*|client/src/fps/*|client/src/physics/*|client/src/audio/*|client/src/build/*|client/src/replay/*|client/src/ui/*|client/src/fx/*) return 0;; esac; return 1;;
    playtester) case "$2" in qa/*) return 0;; esac; return 1;;
  esac
  return 0 # MAIN and ad-hoc agents are bound by CLAUDE.md, not by this table
}
