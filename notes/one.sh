#!/usr/bin/env bash
# one.sh <repo> <suite> [filter]: builds and runs one server suite, short output
S=/tmp/claude-1000/s/281504632527/scratchpad; cd "$1/server" || exit 1; export PATH=$HOME/.cargo/bin:$PATH CARGO_TARGET_DIR=$S/cs07-target CARGO_PROFILE_RELEASE_LTO=off CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 CARGO_PROFILE_RELEASE_OPT_LEVEL=2
nice cargo test --release --test "$2" -- $3 $4 > $S/one.log 2>&1; grep -E "^error|^warning" -A9 $S/one.log | head -60; grep -E "^test |panicked|^seed|^[A-Z] " -A1 $S/one.log | grep -vE "^--|^note|^$" | sort -u | cut -c1-260 | head -60
