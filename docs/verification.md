# Verification gates

Run the owning checks while editing. Run `pnpm verify:fast` per wave (fast contract tests, build and Chromium smoke) and `pnpm verify:v1` on the integrated SHA before landing (boundaries, types, full Vitest, build and smoke). Record exact commands, exit status and SHA in the wave handoff.

- `pnpm check:boundaries && pnpm typecheck` checks the import law and strict types, including the sim-only `tsconfig.sim.json`.
- `pnpm exec vitest run tests/sim/v07Freeze.test.ts` pins the sim schema, replay format and `CONTENT_HASH`, and enforces an empty [quarantine ledger](../tests/QUARANTINE.md) and zero focused tests. Run `pnpm exec vitest run tests/sim/determinism.test.ts -t golden` to exercise the frozen Core and Classic final-state hashes.
- Keep retired mechanics out of live code. For cleanup touching legacy symbols, search `src/` for the specific identifiers and inspect the storage migration references. The registry freeze and UI polish suites guard the retired tables and rendered vocabulary.
- Full Vitest takes about four minutes, with `classicCampaignLive` usually the longest suite. For assets, select tests explicitly. `vitest related` and `--changed` miss asset-only changes because tests read the files at runtime.
- Preserve the gate's exit code. Set `set -o pipefail` before piping output or save the log and capture the gate's exit status before printing it.

## Choose checks by changed area

Use the paths below with `pnpm exec vitest run`.

| Changed | Targeted checks |
| --- | --- |
| `src/sim` | Owning `tests/sim/` suite (survival, hit-stop, boss dismantle, co-op, refits or Overhaul primitives). For step or state changes, run `tests/sim/replay.test.ts` and the golden cases. For cross-stage timing, cover `campaignClear`, `pacingInvariants`, and `classicCampaignLive` as relevant. Use `v07Balance` for end-build balance. |
| `src/content` | `tests/content/contentHashCoverage.test.ts`, `tests/sim/v07Freeze.test.ts` and affected goldens. Use `v07Catalog` for the Overhaul, Module, kit and hull contracts, `budgets` / `v07TtkEnvelope` for balance, and `classicStages1to5` / `classicStages6to10` for affected Classic stages. |
| `src/render` | Owning `tests/render/` suite. Use `shaders` / `crtPresent` for filters, `readability` / `v07Baselines` for opaque-core coverage, `bulletContrast` for OKLab separation and clutter, `stagePackRace` / `assetFailurePaths` for loading, and `v8Fx` / `v8FxBeamSeeker` / `v8TorchFx` for effects. |
| `src/ui`, `src/app` | Owning `tests/ui/` suite for overlays, navigation or layout. Use `crtSettingRow`, `titleArtManifest` or `v8PolishP6` for presentation. Run `tests/app/gameController.test.ts` for launch, checkpoint and controller flows. |
| `src/audio` | `tests/audio/audioEngine.test.ts`, plus `tests/audio/classicOst.test.ts` for track changes. |
| `src/platform` | `tests/platform/` suites for input, loop, Storage V4 (including display-scale migration, opacity and CRT settings), legacy fixtures and Tauri. |
| `assets/sprites` | Owning `*Pack` / `*ArtBible` suite and `v8PackMapping`. Check atlas and VRAM limits with `v07Baselines` and the matching pack budgets. For enemy art, run `tests/content/enemyHitGeometry.test.ts` for sprite-to-sim geometry, socket parity and lead-ins, plus `node tools/simsize/enemyHitGeometry.mjs --check`. |
| `assets/tiles`, `assets/maps` | Matching `stageTiles` / `coreStageTiles` and stage-specific tests for RAM budgets, hashes and water/solid agreement. Run `node tools/tilegen/stage/build.mjs <stage> --check`. |
| `tools`, `scripts` | Owning `tests/tools/` suite (for example `gfxMetrics` or `tilegen*`) and the touched generator's `--check` where supported. |
| Player-visible changes | `pnpm test:smoke` for Chromium boot-to-gameplay. Use the owning `tests/e2e/` Playwright spec for layout at `1280×720` and other supported viewports. Use the assigned `PLAYWRIGHT_PORT` and `--project=chromium` for direct Playwright runs. |

## Probes, visuals and freezes

- Use `pnpm sim:probe -- <args>` for headless stage metrics.
- Run `pnpm build` then `pnpm gfx:capture` for player-visible evidence. The visual harness also has `pnpm gfx:metrics`, `pnpm gfx:sheet` and `pnpm gfx:compare`. See the [gfx README](../tools/gfx/README.md).
- For intentional changes to frozen values, inspect `pnpm freeze:sim` or `pnpm freeze:art -- --pack <id>` before applying `--write`. Re-run owning guards after applying the freeze. For wave integration, follow the [wave protocol](wave-protocol.md).
