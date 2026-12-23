#!/usr/bin/env bash
# suites.sh <repo> [-t] : compiles, optionally times a tick, runs every server suite side by side
S=/tmp/claude-1000/s/281504632527/scratchpad; cd "$1/server" || exit 1; export PATH=$HOME/.cargo/bin:$PATH CARGO_TARGET_DIR=$S/cs06-target CARGO_PROFILE_RELEASE_LTO=off CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 CARGO_PROFILE_RELEASE_OPT_LEVEL=3
[ "$2" = -t ] && cp $S/zz_time.rs tests/zz_time.rs
cargo test --release --no-run > $S/suites.log 2>&1 || { rm -f tests/zz_time.rs; grep -E "^error" -A9 $S/suites.log | head -40; exit 1; }
grep -E "^warning" -A6 $S/suites.log | grep -v "zz_time" | head -12
[ "$2" = -t ] && { cargo test --release --test zz_time -- --nocapture 2>&1 | grep -E "^fort.*(sim|enem)"; rm -f tests/zz_time.rs; }
for f in lib $(ls tests | sed 's/\.rs$//'); do ( a="--test $f"; [ $f = lib ] && a=--lib; cargo test --release $a 2>&1 | grep -E "^test result|panicked" -A1 | grep -v "^--\|^note\|^$" | sed "s/^/$f: /" | cut -c1-240 ) & done; wait
