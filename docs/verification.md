# Verification gates

Run the owning checks while editing. Run `pnpm verify:fast` per wave (`pnpm test:changed`, build and fast Chromium smoke) and `pnpm verify:v1` on the exact commit SHA before landing or pushing to `main` (boundaries, types, full Vitest, build, timing and smoke). Record exact commands, exit status and SHA in the handoff or report.

## Local-first testing vs. GitHub CI

- Install the local pre-push hook with `pnpm hooks:install`. Run `pnpm verify:v1:stamp` on a clean worktree. It records the starting SHA only if verification passes, the worktree is still clean and `HEAD` is unchanged. A new SHA needs fresh verification.
- `ci-checks.yml` covers automated checks and `release-parity.yml` covers release verification. Keep the local pre-push gate even when CI passes.
- **Pages CI ([pages.yml](../.github/workflows/pages.yml)) is intentionally minimal** so Pages deploys stay fast (~1 minute). It runs `pnpm install --frozen-lockfile`, `tests/sim/v07Freeze.test.ts` (schema/replay/`CONTENT_HASH`/quarantine/no-`.only` pins), and `pnpm build` (boundaries, sim + full typecheck, Vite bundle, web-bundle check). It then strips `*.map` files and source-map comments and re-checks the bundle with `node scripts/check-web-bundle.mjs --post-strip`. It does **not** run full Vitest or Playwright.
- **Pre-push gate (mandatory locally):** Never push changes touching `src/`, `assets/`, `public/`, `server/`, `src-tauri/`, `tools/`, `scripts/`, `tests/`, `package.json`, lockfiles, or build/test configs to `main` without running `pnpm verify:v1` locally (with a free `PLAYWRIGHT_PORT`) on the exact commit being pushed and confirming exit status `0`. For player-visible changes beyond boot-to-gameplay, also run the owning `tests/e2e/` Playwright spec locally. `verify:v1` does not compile or test Rust, so also run `cargo test --manifest-path src-tauri/Cargo.toml` for `src-tauri/` changes. If a follow-up commit lands after running `verify:v1`, re-run the required gate on the new `HEAD` before pushing.
- **Docs-only or workflow-only commits:** The hook requires a stamp for `docs/verification.md` and `tests/QUARANTINE.md` because Pages checks both. Other changes confined to Markdown docs or `.github/workflows/` may skip full Vitest and Playwright. Run `pnpm exec vitest run tests/sim/v07Freeze.test.ts && pnpm build` when anything build-adjacent changes and record what was skipped and why. Run `v07Freeze` after editing this guide. Its `G-doc-pins` case reads the three live literals only from [Core gates](#core-gates).

## Release and browser checks

Use a free `PLAYWRIGHT_PORT` for every run. `PLAYWRIGHT_PORT=4195 pnpm verify:release` runs boundaries, typecheck, full Vitest, `pnpm build:bundle`, timing and full Chromium.

For quick feedback, `pnpm test:smoke` includes `--no-deps` and skips timing. `pnpm verify:v1` explicitly runs `--project=chromium-timing` (`v01a.spec.ts`, one worker) before smoke. In `pnpm verify:release`, [Playwright](../playwright.config.ts) runs `chromium-timing` first because the full `chromium` project depends on it. The D-066 input latency gate remains mandatory at p95 ≤ 2.0 frames. Diagnose it with `PLAYWRIGHT_PORT=4195 pnpm exec playwright test --project=chromium-timing`.

For release, check that the Pages upload excludes `*.map`. Test production debug writes on a remote origin without the query flag and with `?debug=1`. Loopback preview allows writes by default, so a successful local E2E run alone cannot establish remote gating.

### External release checklist

Record the release SHA, device or deployment, and result for each [external check](archive/plans/README.md#unverified-release-checks). Local emulation leaves hardware checks open.

- [ ] Obtain trademark clearance for “Fire Sharker” before public release. Confirm [PixelLab v2 provenance](architecture/art-pipelines.md#provenance-and-release-review) covers static art only.
- [ ] **Deploying the Cloudflare relay ends active online sorties.** Deploy the Cloudflare Worker relay with `npx wrangler deploy --config server/cloudflare/wrangler.jsonc`. Record the deployed version and fly a fresh two-device online co-op sortie with KX-6 Cobalt Glaive.
- [ ] Test touch steering and controls on real Android and iOS devices. Check thumb reach, sustained performance, heat and Safari behaviour.
- [ ] Exercise menus and flight with Steam Deck controls and a physical gamepad. Check audio quality and output latency on hardware.
- [ ] Launch packaged Tauri under strict CSP without `unsafe-eval` and confirm Pixi 8.23 renders. Review fresh Core, Classic, six-plane, co-op snow and UI captures without forced invulnerability.

## Core gates

- `pnpm check:boundaries && pnpm typecheck` checks the import law and strict types (TS 7), including the sim-only `tsconfig.sim.json`. Run `pnpm typecheck:ts5` for TS 5.9 parity.
- `pnpm exec vitest run tests/sim/v07Freeze.test.ts` pins `SIM_SCHEMA_VERSION = 10`, `REPLAY_FORMAT_VERSION = 4` and `CONTENT_HASH = 2_607_620_420`, and enforces an empty [quarantine ledger](../tests/QUARANTINE.md) and zero focused tests. Run `pnpm exec vitest run tests/sim/determinism.test.ts -t golden` to exercise the frozen Core and Classic final-state hashes.
- Keep retired mechanics out of live code. For cleanup touching legacy symbols, search `src/` for the specific identifiers and inspect the storage migration references. The registry freeze and UI polish suites guard the retired tables and rendered vocabulary.
- Full Vitest takes about four minutes, with `classicCampaignLive` usually the longest suite. Use `pnpm test:changed` for focused work. It includes asset readers that `vitest related` and `--changed` miss.
- Preserve the gate's exit code. Set `set -o pipefail` before piping output or save the log and capture the gate's exit status before printing it.

## Focused checks

The pointer skills in `.agents/skills/` direct you to the owning guides. The retained aliases are `pnpm test:campaign`, `pnpm test:changed`, `pnpm test:rust` and `pnpm test:smoke`. For other suites use `pnpm exec vitest run <path>` or `pnpm exec playwright test <path> --project=chromium`.

Run `pnpm test:changed --plan` (or `--dry-run`) to preview the static checks, Vitest commands, deferred suites and suggested follow-ups. Run `pnpm test:changed` to execute the selected checks for staged, unstaged and untracked files. Use `--base main` to include branch changes since the merge base, or `--files assets/maps/classic_s6.json,src/ui/kit.tsx` to select only those paths.

Directly edited suites always run in full. By default the runner defers other slow suites and runs affected determinism goldens separately. Use `--full` to include the deferred suites or `--no-static` to omit static checks. `pnpm test:changed --check-coverage` checks every tracked implementation and asset path against existing tests. Unmapped paths and missing tests fail selection. These focused checks supplement the wave and pre-push gates.

## Choose checks by changed area

Use the paths below with `pnpm exec vitest run`.

| Changed | Targeted checks |
| --- | --- |
| `src/sim` | Owning `tests/sim/` suite (survival, hit-stop, boss dismantle, co-op, refits or Overhaul primitives). For step or state changes, run `tests/sim/replay.test.ts` and the golden cases. For cross-stage timing, cover `campaignClear`, `pacingInvariants`, and `classicCampaignLive` as relevant. Use `v07Balance` for end-build balance. Check ten Core sectors with `v06Balance` and all 19 end bosses with `bossBudgets`. |
| `src/content` | `tests/content/contentHashCoverage.test.ts`, `tests/sim/v07Freeze.test.ts` and affected goldens. Use `v07Catalog` for the Overhaul, Module, kit and hull contracts, `budgets` / `v07TtkEnvelope` for balance, [classicStages.test.ts](../tests/content/classicStages.test.ts) for authored tables and geometry, and `classicStages1to5` / `classicStages6to10` for live runs. |
| `src/render` | Owning `tests/render/` suite. Use `shaders` / `crtPresent` for filters, `readability` / `v07Baselines` for opaque-core coverage, `bulletContrast` for OKLab separation and clutter, `stagePackRace` / `assetFailurePaths` for loading, and `v8Fx` / `v8FxBeamSeeker` / `v8TorchFx` for effects. |
| `src/ui`, `src/app` | Owning `tests/ui/` suite for overlays, navigation or layout. Use `crtSettingRow`, `titleArtManifest` or `v8PolishP6` for presentation, and add `tests/render/overhaulPreview.test.ts` for `src/ui/viz/`. For `src/app`, run `tests/app/gameController.test.ts` for launch, checkpoint and controller flows, `classicRomController` for Classic flows, `touchZones` for touch layout, and `rendererRecovery` with `tests/ui/appLazyRecovery.test.tsx` for renderer loading and recovery. |
| `src/audio` | `tests/audio/`: the engine suites for synthesis and scheduling, `engineLifecycle` for start, stop and loading, `effectRouting`, `weaponMix` and `destruction` for SFX, `refitScore` for the Refit arrangements, `musicMemory` for the streaming cache, and `classicOst` / `classicMix` for Classic tracks. |
| `src/platform` | `tests/platform/` suites for input, loop, Storage V4 (including display-scale migration, opacity and CRT settings), legacy fixtures and Tauri. |
| `src-tauri` | `pnpm test:rust` for the library, `cargo test --manifest-path src-tauri/Cargo.toml` for the full shell, plus `tests/platform/tauriHost.test.ts` for the packaging and command contracts. |
| `public` | `tests/platform/appIcons.test.ts` for icons and the web manifest, `tests/audio/{classicOst,classicMix}.test.ts` for the streamed soundtrack. |
| `server`, online co-op | `pnpm exec tsc -p tsconfig.server.json --noEmit` checks the relay implementations and declarations. `tests/platform/{onlineRoom,onlineRelay,cloudflareRelay}.test.ts` cover client and relay behavior. `onlineRelay` opens loopback TCP ports, so it needs a sandbox that allows local sockets. Run `tests/e2e/onlineCoop.spec.ts` in Chromium. |
| Recovery | Check durable lease fencing in `tests/platform/storageV4.test.ts`, controller recovery in `tests/app/gameController.test.ts` and WebGL context loss in `tests/e2e/rendererRecovery.spec.ts`. |
| `assets/sprites` | Owning `*Pack` / `*ArtBible` suite and `v8PackMapping`. Check atlas and VRAM limits with `v07Baselines` and the matching pack budgets. For enemy art, run `tests/content/enemyHitGeometry.test.ts` for sprite-to-sim geometry, socket parity and lead-ins, plus `node tools/simsize/enemyHitGeometry.mjs --check`. |
| `assets/tiles`, `assets/maps` | Matching `stageTiles` / `coreStageTiles` and stage-specific tests for RAM budgets, hashes and water/solid agreement. Run `node tools/tilegen/stage/build.mjs <stage> --check`, which compares without writing. Omit `--check` only to regenerate the stage. |
| `tools`, `scripts` | See the [artgen](../tools/artgen/README.md) and [pixelmask](../tools/pixelmask/README.md) guides. Run the owning `tests/tools/` suite (for example `gfxMetrics` or `tilegen*`) and the touched generator's `--check` where supported. Some suites already run generators in `--check` mode; none regenerate art. A generator without `--check` writes on every run, so review its asset diff. |
| Player-visible changes | `pnpm test:smoke` for Chromium boot-to-gameplay. Use the owning `tests/e2e/` Playwright spec for layout at `1280×720` and other supported viewports. Use the assigned `PLAYWRIGHT_PORT` and `--project=chromium` for direct Playwright runs. |

For campaign changes, build and run `PLAYWRIGHT_PORT=4195 pnpm exec playwright test tests/e2e/v10.spec.ts --project=chromium`. It compares all ten Core replay hashes, walks the ten-boss Practice roster and checks each biome in WebGL. C1 has no end boss. Classic C2–C10 supply the other nine boss budgets.

## Probes, visuals and freezes

- Use `pnpm sim:probe -- <args>` for headless stage metrics. When piping JSONL, run `node scripts/sim-probe.mjs` directly to avoid pnpm's banner.
- **Balance changes (D-078):** any change to weapon tables, chassis speed or shields, Overhaul or Module values, enemy HP, or waves must run `pnpm balance:sweep` (both campaigns, `average` bot, 48 seeds; about 15 minutes on 16 cores) and the opt-in human gates (`HUMAN_BALANCE_GATES=1 pnpm exec vitest run tests/sim/humanBalance.test.ts tests/sim/humanBalanceCore.test.ts`). Add the Core T2 boss sweep with `pnpm balance:sweep -- --campaign core --threat 2 --seeds 12`. Record clears, boss times and timeouts alongside T0 in the plan or handoff. The analytic gates (`v07Balance`, `v07TtkEnvelope`) assume idealized aim and cannot see standoff geometry, so they never sign off a balance change alone.
- Run `pnpm build` then `pnpm gfx:capture` for player-visible evidence. The visual harness also has `pnpm gfx:metrics`, `pnpm gfx:sheet` and `pnpm gfx:compare`. Capture uses `--port`, then `PLAYWRIGHT_PORT`, then `4195`, and always refuses `4173`. Give parallel captures distinct `--port`s. See the [gfx README](../tools/gfx/README.md).
- For intentional changes to frozen values, inspect `pnpm freeze:sim` or `pnpm freeze:art -- --pack <id>` before applying `--write`. Re-run owning guards after applying the freeze. `pnpm freeze:sim -- --write --reason "<why>"` updates the `CONTENT_HASH` in [Core gates](#core-gates) alongside the test and golden pins. Review schema and replay compatibility separately and edit approved version pins by hand. For wave integration, follow the [wave protocol](wave-protocol.md).

### Flight refinement diagnostics

- Use `pnpm balance:sweep -- --fire both --seeds 48` to compare the existing campaign bot with uninterrupted fire. The ordinary policy remains the D-078 reference.
- Use `pnpm balance:probe -- --list` for options. The default run covers 1,728 Core S6 solo boss attempts. For a short smoke run use `pnpm balance:probe -- --planes wpn_spread --seeds 101 --masks 31`. For machine-readable output use `node scripts/build-probe.mjs > agents/probe.jsonl`. Cell summaries go to stderr. Compare paired seeds, lives spent, misses, timeouts and condition use alongside winning times.
- For terrain and combat at the same tick use `pnpm gfx:capture -- --port 4195 --label paired --terrain-only` after building, then `pnpm gfx:metrics -- agents/graphics-review/captures/paired --paired --summary`. The legacy assertion thresholds include composited RGB counts. Keep their results separate from bullet separation, original palette and sprite hash tests.
- For all nine Classic arenas use `pnpm gfx:capture -- --port 4195 --label arrival --stages classic --checkpoints arena,boss --terrain-only --viewport 1280x720`. Expect 54 checkpoints with no missing companions. Exercise vision switching and row alignment with `pnpm exec vitest run tests/render/classicArenas.test.ts tests/render/seaLight.test.ts`.
- For the optional Classic loudness audit with FFmpeg run `CLASSIC_MIX_AUDIT=1 pnpm exec vitest run tests/audio/classicMix.test.ts`. Run the cabinet checks on the production build with `PLAYWRIGHT_PORT=4196 pnpm exec playwright test tests/e2e/avCabinet.spec.ts --project=chromium`.
- For the touch and recovery changes, run `PLAYWRIGHT_PORT=4196 pnpm exec playwright test tests/e2e/{mobileTouch,slimFlight,touchDeck,touchSteering,refitTextFit,rendererRecovery,v08AssetLoadFailure,v08StagePackRace}.spec.ts --project=chromium --workers=1`. Run the online co-op and v07 specs for changes to menu and input ownership.
