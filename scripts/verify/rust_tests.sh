#!/usr/bin/env bash
# The whole server suite: compiled once, then JOBS test programs side by side (default 4). `bigmap` reads the clock, so it runs alone
# at the end. Every program runs even if one fails. Usage: rust_tests.sh [cargo flags, e.g. --release]
set -uo pipefail
cd "$(dirname "$0")/../../server"; dir="$(mktemp -d)"; trap 'rm -rf "$dir"' EXIT
cargo test --no-run --message-format=json-render-diagnostics "$@" >"$dir/build.json" || exit 1
node -e '
for (const l of require("fs").readFileSync(process.argv[1], "utf8").split("\n")) { if (!l.startsWith("{")) continue; const d = JSON.parse(l); if (d.executable && d.profile?.test) console.log(d.target.name + " " + d.executable); }' "$dir/build.json" | sort -u >"$dir/list"
[ -s "$dir/list" ] || { echo "no test programs found"; exit 1; }
run() { n="$1"; f="$2/$1-$(basename "$3").log"; "$3" >"$f" 2>&1; rc=$?; echo "$rc $n" >"$f.rc"; }; export -f run
grep -v '^bigmap ' "$dir/list" | xargs -P "${JOBS:-4}" -L1 bash -c 'run "$1" "$0" "$2"' "$dir"
grep '^bigmap ' "$dir/list" | xargs -r -L1 bash -c 'run "$1" "$0" "$2"' "$dir"
cat "$dir"/*.log; bad=0
[ "$(cat "$dir"/*.rc | wc -l)" = "$(wc -l <"$dir/list")" ] || { echo "a test program did not finish"; bad=1; }
while read -r rc n; do [ "$rc" = 0 ] || { echo "FAILED PROGRAM $n (exit $rc)"; bad=1; }; done < <(cat "$dir"/*.rc)
echo "$(wc -l <"$dir/list") test programs"; exit $bad
