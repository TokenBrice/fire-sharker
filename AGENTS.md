# Fire Sharker agent instructions

## Start here

- Work from the assigned worktree root. Run `git status --short --branch` and `git rev-parse HEAD`; confirm the base SHA from your brief before editing. Keep changes inside the owned paths and preserve existing work.
- Install with `pnpm install --frozen-lockfile`. Run `pnpm dev` for local development and `pnpm build` for the checked production build in `dist/`.
- Use [ARCHITECTURE.md](ARCHITECTURE.md) for code ownership and [CORE_DESIGN.md](CORE_DESIGN.md) for current design. Follow the code and tests for current values. Treat the [archived plans](docs/archive/plans/README.md) as execution history.
- The root [.ignore](.ignore) hides compiled `tileset.json` files, `assets/maps/*.json`, lockfiles and `docs/archive/` from `rg` and `fd`. Use `rg --no-ignore` or name the file to search them.

## Code map

- [src/sim](src/sim) owns the deterministic 60 Hz integer simulation. [step.ts](src/sim/step.ts) defines tick order.
- [src/content](src/content) owns declarative game data. [registry.ts](src/content/registry.ts) binds the sim tables to `CONTENT_HASH`.
- [src/render](src/render) owns PixiJS, the atlas, stage tiles, shaders and VFX. It reads simulation state.
- [src/ui](src/ui) owns the React cabinet, Flight Deck, HUD, overlays and gamepad navigation.
- [src/audio](src/audio) owns Web Audio, the FM/PSG worklet, tracks and event-driven SFX.
- [src/platform](src/platform) owns input, the fixed-step loop and host integration. [storageV4.ts](src/platform/storageV4.ts) owns saves and checkpoints.
- [src/app](src/app) wires the layers in [gameController.ts](src/app/gameController.ts). [debugBridge.ts](src/app/debugBridge.ts) exposes `window.__FIRE_SHARKER__` for diagnostics and E2E.
- [server/](server) owns the online co-op relay (shared room protocol, Node WebSocket server, Cloudflare Durable Object adapter).
- [src-tauri/](src-tauri) is the optional Tauri v2 desktop shell and its Rust file storage. Run `pnpm test:rust` for library tests and `cargo test --manifest-path src-tauri/Cargo.toml` for the full shell.
- [public/](public) holds icons, the web manifest and the streamed Classic soundtrack.
- [tools/](tools) contains offline generators and capture tools: `spritegen` (3D-rendered sprites), `pixelmask` (`.pm` sprite sources), `artgen` (cleanup and NB3 overlays), `tilegen` (stage tiles and maps), `uiart` (cabinet, title and font art), `simsize` (hit geometry) and `gfx` (capture and metrics). Read the [artgen](tools/artgen/README.md), [pixelmask](tools/pixelmask/README.md), [gfx](tools/gfx/README.md), [tilegen](tools/tilegen/README.md) or [spritegen](tools/spritegen/README.md) README before using that pipeline.
- [assets/sprites](assets/sprites) contains committed sprite packs. Read `assets/sprites/<pack>/MAPPING.md` where present and check the pack manifest before changing sprites, aliases or rigs.
- [tests/](tests) mirrors runtime areas under `tests/<area>/` and also covers tools and E2E.

## Contracts

- Follow the import law in [check-boundaries.mjs](scripts/check-boundaries.mjs). The build checks it and typechecks the code. Keep `src/sim` free of `Math.random`, `Date.now`, float trig, DOM, host APIs and third-party imports. In sim code outside `src/sim/math/`, call fixed-point helpers even for whitelisted integer-safe `Math` methods. Use the seeded RNG helpers and preserve replay determinism. Keep game data sim-safe and register every sim table in `BASE_CONTENT`.
- In `src/sim`, scan `world.pools.enemyBullets` with `nextLiveBullet(pool, from)` from [pools.ts](src/sim/state/pools.ts), never a linear loop over every slot. Change bullet liveness only through `b.active` or `freeSlot` so `liveBits` stays exact. Route bit scans through `lowestSetBit` in [fixed.ts](src/sim/math/fixed.ts), not `Math.clz32`.
- Preserve the sim schema, replay format, `CONTENT_HASH` and golden hashes. [v07Freeze](tests/sim/v07Freeze.test.ts) pins the contracts and [determinism](tests/sim/determinism.test.ts) runs the goldens. For an intentional change, run `pnpm freeze:sim` to inspect the drift, then `pnpm freeze:sim -- --write --reason "<why>"` for the agreed change. Goldens only cover their replay windows, so explain every re-freeze. Schema and replay-format pins stay manual review decisions. Check replay and checkpoint compatibility when changing state or serialization.
- `G-doc-pins` in [v07Freeze](tests/sim/v07Freeze.test.ts) runs in Pages CI and requires the exact `SIM_SCHEMA_VERSION`, `REPLAY_FORMAT_VERSION` and `CONTENT_HASH` literals in [ARCHITECTURE.md](ARCHITECTURE.md), [CORE_DESIGN.md](CORE_DESIGN.md) and [docs/verification.md](docs/verification.md). `pnpm freeze:sim -- --write` does not edit Markdown, so update all three by hand in the same commit.
- For intentional unit or boss sprite hash updates, run `pnpm freeze:art -- --pack <id>`; append `--write` for the agreed change. Landmark, tile, map and palette pins are reviewed by hand. If an enemy's sprite geometry changes, check `node tools/simsize/enemyHitGeometry.mjs --check` and coordinate the generated table and any sim re-freeze. After rebuilding a sprite pack that carries an NB3 overlay, re-apply it with `tools/artgen/apply_nb3_pack.mjs` or `tools/artgen/bosses/apply_nb3_boss.mjs`.
- Keep [QUARANTINE.md](tests/QUARANTINE.md) free of entries and keep focused test modifiers (`.only`) out of the tree.

## Verify

Use `pnpm test:changed --plan` to preview affected checks, including asset readers. Run `pnpm test:changed` and consult the [verification map](docs/verification.md#choose-checks-by-changed-area) for additional gates. [classicStages.test.ts](tests/content/classicStages.test.ts) covers authored Classic stages.

Run `pnpm verify:fast` per wave, `pnpm verify:v1` before landing or pushing, and `pnpm verify:release` for a release. GitHub Pages CI ([pages.yml](.github/workflows/pages.yml)) is intentionally minimal (`v07Freeze` + `pnpm build` only — no full Vitest or Playwright), so never push code, content, asset, tool, or test changes to `main` without running `pnpm verify:v1` locally on the exact commit being pushed (with a free `PLAYWRIGHT_PORT`). For docs-only or workflow-only commits, run `v07Freeze` + `pnpm build` when build-adjacent and state what was skipped and why. Full Vitest takes about four minutes. Preserve exit codes when filtering output with `set -o pipefail` or by saving the log and reporting the gate's exit status.

## Probes and visuals

- Run `pnpm sim:probe` for headless stage metrics (JSONL, deterministic). `-- --list` prints valid ids; e.g. `pnpm sim:probe -- --stage classic_s1 --seeds 7,8 --bot average --weapon wpn_flamer`, or `--campaign core|classic --ticks 2000` to sweep stages. Run `node scripts/sim-probe.mjs` directly when piping JSONL, because pnpm prints a banner to stdout. Never create throwaway Vitest configs.
- Run `pnpm balance:sweep` for any balance change (D-078) and `pnpm balance:probe` for boss build comparisons. See the [required arguments](docs/verification.md#probes-visuals-and-freezes).
- Run `pnpm build` then `pnpm gfx:capture` for rendered evidence. See the [gfx README](tools/gfx/README.md). Capture uses `--port`, then `PLAYWRIGHT_PORT`, then `4195` (`4173` is always refused); give parallel captures distinct `--port`s. It exits non-zero on a busy port, a missing frame or a `dist/` older than `index.html`, `vite.config.ts`, `src/`, `assets/` or `public/`; read the `manifest.json` it writes.
- Set `PLAYWRIGHT_PORT` to the port from your brief (or another free one) for every Playwright run, including `pnpm test:smoke` and `pnpm verify:fast`. Use `--project=chromium` when calling Playwright directly.

## Scratch, decisions and plans

- Keep `agents/` as local, gitignored scratch. Put material another agent needs in `docs/` or the task handoff. Never place temporary files under `tests/`.
- Read the [decision ledger](docs/decisions.md) before changing gameplay or visual direction. Treat owner-locked decisions as binding and flag conflicts to the owner.
- Write new plans in [docs/plans/](docs/plans/README.md) before dispatching work. Follow the [wave protocol](docs/wave-protocol.md) for parallel edits, handoffs and integration.
- When a plan lands on `main`, record its integration SHA in the [archive index](docs/archive/plans/README.md) and `git mv` it to `docs/archive/plans/` before closing the wave.

Instruction sentinel: FS-AGENTS-1
