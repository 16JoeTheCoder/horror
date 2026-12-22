#!/usr/bin/env bash
# After compaction, put the active checkstone back in view.
cat "${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "$0")/../.." && pwd)}/checkstones/LATEST.md" 2>/dev/null || true
