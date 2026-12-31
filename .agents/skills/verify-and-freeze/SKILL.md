---
name: verify-and-freeze
description: Choose Fire Sharker checks while editing, before a push or for a release, and re-freeze sim or art pins. Use when tests, golden hashes, CONTENT_HASH or sprite hashes change.
---

# Verify and freeze

- While editing: `pnpm test:changed --plan`, then `pnpm test:changed`. Run any deferred suites it prints. Map: [verification.md](../../../docs/verification.md).
- Before pushing to `main`: commit, then `PLAYWRIGHT_PORT=<free> pnpm verify:v1`. With the hook (`pnpm hooks:install`), use `verify:v1:stamp` on a clean tree.
- Sim drift: inspect `pnpm freeze:sim`, then `pnpm freeze:sim -- --write --reason "<why>"` for an agreed change. `--write` updates `CONTENT_HASH` in [Core gates](../../../docs/verification.md#core-gates) alongside the test pins.
- Art drift: `pnpm freeze:art -- --pack <id>`, then add `--write`. If enemy geometry moved, run `node tools/simsize/enemyHitGeometry.mjs --check`.
- Review schema and replay-format changes separately and edit approved pins in `docs/verification.md` by hand. Never edit an expected hash just to pass.
- Leave no `.only` and no entries in `tests/QUARANTINE.md`.
