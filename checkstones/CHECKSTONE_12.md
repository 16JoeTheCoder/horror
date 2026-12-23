# CHECKSTONE 12: Hardening, saving, modifiers

**Status: DONE, with the gate of CS14.**

- `store.rs`, `tally.rs`: SQLite file under `DATA_DIR`, keyed by a hash of the login secret; badges, totals, unlocked modifiers. A missing or broken file never stops a match.
- Modifiers for the host: borrowed voices, jams, rude, storm.
- With `DEV_ACTIONS=0`: foreign Origin refused, at most two rooms per address, dev keys dead.

## Gaps
- The Docker image was not built: this machine has no Docker.
