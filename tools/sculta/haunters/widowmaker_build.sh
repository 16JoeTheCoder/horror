#!/usr/bin/env bash
# The Widowmaker's body: widowmaker_body.py -> widowmaker.sculta -> sculta -> one skinned GLB (widowmaker_pack.py).
# The face (face.glb and the three maps) is widowmaker_face.py, run separately: it takes a few minutes.
set -euo pipefail; cd "$(dirname "$0")"; out=../../../client/src/assets/monsters/widowmaker; tmp=$(mktemp -d); trap 'rm -r "$tmp"' EXIT
python3 widowmaker_body.py
sculta eval --strict --scene --out "$tmp/body.glb" --render widowmaker.png --size 900 widowmaker.sculta > "$tmp/log" || { tail -8 "$tmp/log"; exit 1; }
python3 widowmaker_pack.py "$tmp/body.glb" "$out/body.glb"
