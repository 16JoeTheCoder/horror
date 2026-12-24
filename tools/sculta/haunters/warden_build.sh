#!/usr/bin/env bash
# The bodies of lane 2: Sculta, then one skin each. The faces are the three *_face.py (numpy, a minute each).
set -euo pipefail; cd "$(dirname "$0")"; out=../../../client/src/assets/monsters; tmp=$(mktemp -d); trap 'rm -r "$tmp"' EXIT
for id in frame_skip warden; do sculta eval --strict --scene --out "$tmp/$id.glb" --render "$id.png" --size 900 "$id.sculta" > "$tmp/log" || { tail -5 "$tmp/log"; exit 1; }; python3 warden_pack.py "$tmp/$id.glb" "$out/$id/body.glb"; done
