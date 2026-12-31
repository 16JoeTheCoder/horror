#!/usr/bin/env bash
# The checkstone gate. Usage: [REQUIRE_GPU=0|1] [HEADED=1] scripts/verify_checkstone.sh CS02
# Twelve gates, all must pass: rust, typescript, assets, runtime (one player in a live browser), monsters (five
# players and the horde), storm, world (maps, doors, carrying), survival (building, one
# night), dread (darkness, scares, the failing torch), maps (both story maps: tour, Mule, lockers, collapse, lift), audio (loudness, measured offline) beside the VPS budget. The first three are independent and run side by side; the others need
# their build output and run one after the other, so browsers never distort the tick timings.
# REQUIRE_GPU=1: the browser must render on a hardware GPU and hold 60 fps, never SwiftShader. This is the
# default wherever nvidia-smi finds a card; CI and cloud runners fall back to software. 0 forces the fallback.
set -uo pipefail
cd "$(dirname "$0")/.."
cs="${1:-CS00}"; tag="$(echo "$cs" | tr 'A-Z' 'a-z')"
card="$(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -1)" || card=""
if [ -z "${REQUIRE_GPU:-}" ]; then if [ -n "$card" ] && [ -z "${CI:-}" ]; then REQUIRE_GPU=1; else REQUIRE_GPU=0; fi; fi
export REQUIRE_GPU
export GDQ_PROJECT="${GDQ_PROJECT:-horror}"
cpu() { GDQ_PROJECT=horror GDQ_CLASS=cpu gdq exec cpu -- "$@"; }
webgl() { GDQ_PROJECT=horror GDQ_CLASS=webgl node scripts/gdq-render.mjs "$@"; }
logs="qa/logs/$tag"; rm -rf "$logs"; mkdir -p "$logs"
declare -A status; order=(rust typescript assets runtime monsters storm world survival dread maps audio admin budget)

rust() (
  set -e; cd server
  cpu cargo check --all-targets --message-format short 2>&1 | tee check.tmp
  # Cargo replays cached warnings, so this also catches warnings from earlier builds.
  if grep -qE '(^|: )warning' check.tmp; then rm -f check.tmp; echo "WARNINGS ARE ERRORS"; exit 1; fi
  rm -f check.tmp
  # Separate target profiles, so these two do not wait for each other.
  cpu cargo build --release >release.tmp 2>&1 & rel=$!
  cpu bash ../scripts/verify/rust_tests.sh 2>&1 || { wait $rel; rm -f release.tmp; exit 1; }
  wait $rel || { cat release.tmp; rm -f release.tmp; exit 1; }
  rm -f release.tmp
)
typescript() ( set -e; cd client; [ -d node_modules ] || cpu npm ci --no-audit --no-fund; npm run typecheck; npm run build )
assets() ( cpu node scripts/verify/assets.mjs )
runtime() ( webgl scripts/verify/runtime.mjs "$tag" )
monsters() ( webgl scripts/verify/monsters.mjs "$tag" )
storm() ( webgl scripts/verify/storm.mjs "$tag" )
world() ( webgl scripts/verify/world.mjs "$tag" )
survival() ( webgl scripts/verify/survival.mjs "$tag" )
dread() ( webgl scripts/verify/dread.mjs "$tag" )
# Sector-9 (CS17) has its own script and its six pictures.
maps() ( webgl scripts/verify/maps.mjs "$tag"; a=$?; webgl client/qa/cs17.mjs; b=$?; webgl client/qa/cs175.mjs; c=$?; webgl client/qa/cs19.mjs; d=$?; webgl client/qa/cs19_ambush.mjs; e=$?; [ $a$b$c$d$e = 00000 ] )
audio() ( webgl scripts/verify/audio.mjs )
budget() ( cpu node scripts/verify/budget.mjs "$tag" )
admin() ( webgl scripts/verify/admin.mjs )

# A part that passed with exactly these inputs is not run again. FORCE=1 runs everything.
stamps=qa/logs/stamps; mkdir -p "$stamps"
inputs() { case "$1" in
  rust) echo server/src server/tests server/Cargo.toml shared scripts/verify/rust_tests.sh;; assets) echo client/public scripts/verify/assets.mjs tools/sculta;;
  typescript) echo client/src client/index.html client/package.json client/vite.config.ts shared;; budget) echo server/src shared scripts/verify/budget.mjs scripts/verify/bot.mjs;;
  maps) echo server/src shared client/src client/public client/qa/lib.mjs client/qa/cs17.mjs client/qa/cs175.mjs client/qa/cs19.mjs client/qa/cs19_ambush.mjs scripts/verify/bot.mjs scripts/verify/light.mjs scripts/verify/maps.mjs;;
  *) echo server/src shared client/src client/public client/qa/lib.mjs scripts/verify/bot.mjs scripts/verify/light.mjs "scripts/verify/$1.mjs";; esac; }
stamp() { echo "$1-$REQUIRE_GPU-$(find $(inputs "$1") -type f -print0 2>/dev/null | sort -z | xargs -0 sha1sum | sha1sum | cut -c1-16)"; }

gate() { # name: runs it, keeps the log, records the result
  local key; key="$(stamp "$1")"
  # The build products have to be there too.
  if [ -z "${FORCE:-}" ] && [ -f "$stamps/$key" ] && [ -f client/dist/index.html ] && [ -x server/target/release/horror-server ]; then cp "$stamps/$key" "$logs/$1.log"; echo "0 0" >"$logs/$1.rc"; return 0; fi
  gate_run "$1"; local rc=$?; [ $rc = 0 ] && cp "$logs/$1.log" "$stamps/$key"; return $rc
}
gate_run() {
  local t0=$SECONDS; "$1" >"$logs/$1.log" 2>&1; local rc=$?
  echo "$rc $((SECONDS - t0))" >"$logs/$1.rc"; return $rc
}

if [ ! -d client/node_modules ]; then (cd client && cpu npm ci --no-audit --no-fund) >"$logs/npm.log" 2>&1; fi
for g in rust typescript assets; do gate $g & done; wait
if [ "$(cut -d' ' -f1 "$logs/rust.rc")$(cut -d' ' -f1 "$logs/typescript.rc")" = "00" ]; then for g in runtime monsters storm world survival maps; do gate $g; done # each of them measures 60 fps, so each has the graphics card alone
  gate dread & gate audio & wait # dread times nothing by frames, sound is rendered offline
  gate admin & gate budget & wait # the load test has CPUs of its own
else for g in runtime monsters storm world survival dread maps audio admin budget; do echo "1 0" >"$logs/$g.rc"; echo "skipped: build failed" >"$logs/$g.log"; done; fi

fail=0; echo "== $cs, GPU ${card:-none found}, REQUIRE_GPU=$REQUIRE_GPU =="
for g in "${order[@]}"; do
  read -r rc sec <"$logs/$g.rc"
  if [ "$rc" = 0 ]; then echo "PASS  $g (${sec}s)"; else echo "FAIL  $g (${sec}s)"; fail=1; tail -25 "$logs/$g.log" | sed 's/^/      /'; fi
done
grep -hE '^test result' "$logs/rust.log" | awk '{p+=$4; f+=$6} END {print "tests: " p " passed, " f " failed"}'
grep -hE '^(ASSETS|ADMIN|RUNTIME|MONSTERS|STORM|WORLD|SURVIVAL|DREAD|AUDIO|BUDGET|MAPS)' "$logs"/*.log
exit $fail
