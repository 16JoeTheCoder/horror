# SETUP

## Rebuild the character assets (optional; the built GLBs are committed)
Run in a Linux / WSL (Ubuntu) terminal at the repo root:
```bash
python3 -m venv .bvenv && .bvenv/bin/pip install bpy==5.3.1      # headless Blender, Python 3.13
.bvenv/bin/python tools/rig/gen/build.py                          # rig, weapons, clips, manifest
SKINS=1 .bvenv/bin/python tools/rig/gen/build.py                  # 5 skins
```

## QA viewer
Run in a terminal (VS Code terminal or WSL) inside `tools/rig`:
```bash
npm install
npm run viewer      # -> tools/rig/dist/viewer.html (self-contained, open in any browser)
npm run qa          # headless Chrome: scripted combo, prints worst floor clipping / IK error / drift
npm run typecheck   # strict TypeScript check of the controller, skins and characters.ts
```

## Agentic deployment
Only `tools/rig/dist/viewer.html` is deployable right now (a static page). The deployment agent builds it, then publishes the `tools/rig/dist` folder.

**Cloudflare (Pages, recommended):**
```bash
cd tools/rig && npm install && npm run viewer && cp dist/viewer.html dist/index.html
npx wrangler pages deploy dist --project-name horror-rig-viewer --branch main
```
Needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the environment. Optional custom domain: add `rig.josefyang.com` in the Pages project settings.

**Firebase (Hosting, alternative):**
```bash
cd tools/rig && npm install && npm run viewer && cp dist/viewer.html dist/index.html
npx firebase-tools deploy --only hosting --project <firebase-project-id> --public dist
```
Needs a Firebase CI token or a logged-in `firebase-tools`. If the project has no `firebase.json`, the agent creates one with `{"hosting": {"public": "tools/rig/dist"}}`.

No secrets live in this repo.
