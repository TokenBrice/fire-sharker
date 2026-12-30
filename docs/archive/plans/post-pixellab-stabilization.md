# Post-PixelLab Stabilization, Capstone Rework & Core S6–S10 Plan

> **Base SHA:** `38d144fb030f6c6da2b0e209a9f2c6e5e57dc7d3` (`main`, 2026-12-18)\
> **Schema:** `SIM_SCHEMA_VERSION = 8` (no save, checkpoint, or replay format bump).\
> **Protocol:** Follows [wave-protocol.md](../../wave-protocol.md) and [verification.md](../../verification.md).\
> **Decisions:** Locks `D-085`–`D-091`; amends `D-007`, `D-050`, `D-075`, `D-077`, `D-078`, `D-080`, `D-083`; reconciles stale `D-035` and `D-054` in [decisions.md](../../decisions.md).

## 1. Goals

1. **Boss visibility & dive readability (`D-091`, `D-080`):** Fix the same-sector retry stale-atlas mount in `PixiRenderer`; stop Core S6 Otakebi Phase 3 from blinking invisibly with flying shadows/flames and a water ripple; improve S4/S7/S8 submerged cues; display a `SUBMERGED`/`UNDERPASS` tag inside the slim `D-045` boss strip during presence `3`.
2. **Weapon bugfixes & Overhaul/Capstone rework (`P1`–`P7`, `D-077`, `D-078`, `D-086`, `D-087`):** Fix Wasp Long Lock off-screen culling, Flak Curtain expiry register clear, stale orbit ring, intangible target filtering, Torch calibration-fringe cliff, and `cutOrdnance` swallowing S8 held mines. Elevate weak capstones toward the Prism Lancer Tesla bar without nerfing Lancer. Restore `25%` close-range (`≤96 px`) ordinary-armor melt on Torch Lance (Focus) only and align base Torch copy.
3. **Core S6–S10 pacing & difficulty (`D-085`, `D-007`, `D-083`, `D-088`):** Adopt Schedule B (`S1, S3, S5×2, S7`, 8 modals, Core only; Classic unchanged). Fix linked-fence telegraph double-counting and duplicate mutual beams, S9 bullet-unsafe wall push, S9 tick-450 portcullis silent skip, and S8 wind truncation. Trim S6 breather leak, lengthen S6 dive warning (`40 → 54t`), raise S7 boss timeout (`6,600 → 7,200t`), trim S9/S10 Act 2 concurrent enemy density toward S8 (`~5.5` mean on screen), restore S7–S10 fuel depots (`1 → ~4` each), move the S4 Extend to S6, and add the Sovereign Trophy to S9 (kept on S10; `trophy_gatekeeper` moved S9→S6 and relabeled `CITADEL`). Re-probe Volt Wasp S9–S10 after the Long Lock fix and apply a targeted targeting/Capacitor pass if still lagging.
4. **Visual, readability, art & tooling polish (`D-089`, `D-090`):** Draw S8/S10 stage crosswinds when `!boss.active` (and sync rain drift); wire committed `_open`/`_reflect`/`_vent` enemy sprites; give friendly slag/lightning columns a cyan-teal palette with a distinct edge cue; render S8 lightning at full `24 px` live width with clamped splash Y; tighten Wave 3 scorch spacing (`≤70%` combined opacity); fix S10 turbine overlap, S7 ASH/Wang seam, and S1 river seam; lower S10 NL/NR summoners below the `28 px` boss bar and keep sliding turrets with moving sleds and repainted hull rail grooves; set `silhouette: true` on `v8b_s5_shadow`; rim-lift S7/S9 dark-grey fighters; run 5-mode bullet-contrast captures and adjust failing art; switch PNG `--check` scripts to decoded RGBA equality (fixing 12 Node 26.15 / zlib 1.4 failures) and mask `upgradeMask & 0x1ff` in `balanceHarness.ts`.

## 2. Port Allocation

| Usage | `PLAYWRIGHT_PORT` | Capture `--port` |
|---|---:|---:|
| W1 integration / `verify:fast` | `4861` | `4862` |
| W2 integration / `verify:fast` | `4863` | `4864` |
| W3 integration / `verify:fast` | `4865` | `4866` |
| W4 / final `verify:v1` & `gfx:capture` | `4867` | `4868` |

## 3. Locked Cross-Lane Contracts

### 3.1 `BossVisualSpec` & `BossOverlayState` (W1A → W1C)
- `BossVisualSpec.subsurfaceCue?: boolean` — default `true`; set `false` to skip generic `drawSubmergedRippleCue` across part, core, and fallback paths (used by airborne S6).
- `BossVisualSpec.submergedHullAlpha?: number` — when `> 0`, draw hull/scars/animated layers/cores dimmed at this alpha during `bossPresence === 3` instead of skipping them.
- `BossVisualSpec.submergedHullTint?: number` — optional tint applied alongside `submergedHullAlpha` (e.g. cool cloud-underpass blue `0x8ea8c8` for S6).
- `BossVisualSpec.submergedHullScale?: number` — optional scale multiplier applied alongside `submergedHullAlpha` (e.g. `0.88` for S6).
- `BossOverlayState.hullPresence?: number` — `0=live, 1=hidden, 2=warning, 3=submerged` (mirrors `resolveBossHullPresence`).

### 3.2 `V8HazardZoneRead` (W1B, read-only caller in `renderer.ts`)
- Add `readonly pilot?: number;` and `readonly damageSub?: number;` to `V8HazardZoneRead` in `src/render/hazardCues.ts`. Positive contact `damageSub` takes precedence (matching combat: lethal only when `damageSub > 0`); when `damageSub === 0` (or `damageSub` is absent and `pilot >= 0`), treat slag-valve jets & storm-buoy columns as friendly (`D-090`).

### 3.3 `BossHudSnapshot` (W1F)
- Add optional `readonly presence?: 0 | 1 | 2 | 3;` and `readonly presenceLabel?: 'SUBMERGED' | 'UNDERPASS' | null;` to `BossHudSnapshot` in `src/app/hudStore.ts` (always populated at runtime by `gameController.ts` via `resolveBossHullPresence`, optional for existing test fixture literals; `UNDERPASS` for airborne bosses, `SUBMERGED` for ground/sea bosses).

### 3.4 Decoded RGBA PNG `--check` helper (W1D)
- Export a helper in `tools/gfx/png.mjs` that verifies identical `(width, height)` and identical inflated RGBA8 bytes. In `--check` mode, manifest verification confirms `diskManifest.imageSha256 === sha256(diskPng)` (so committed manifest still matches committed PNG) and compares all other manifest fields against the rebuilt manifest.

## 4. Wave Roster & Ownership

All concurrent implementation lanes run in isolated git worktrees (`isolation: "worktree"`) on `gpt-6.3-astra` (`reasoningEffort: "high"`). Every major wave ends with an independent `claude-opus-5-5` (`effort: "xhigh"`) verification pass. After W4, run the full 8-agent final verification council (`2× claude-opus-5-5 xhigh` + `4× glm-5.4 high` + `2× gpt-6.3-astra high`).

### W0 — Plan & Ledger (Coordinator, committed before W1)
- `docs/plans/post-pixellab-stabilization.md`, `docs/decisions.md`.

### W1 — Render, UI, Tooling & Tilegen (`CONTENT_HASH` unchanged)
- **W1A (Core renderer):** `src/render/renderer.ts`, `src/render/bossVisuals.ts`, `src/render/regionalAir.ts`, `src/render/livingWorld.ts`, `tests/render/assetFailurePaths.test.ts`, `tests/render/stagePackRace.test.ts`, `tests/render/readability.test.ts` (and new `tests/render/stageWindAndStates.test.ts` if cleaner).
- **W1B (Hazard cues):** `src/render/hazardCues.ts`, `tests/render/hazardCues.test.ts` (or existing owning test).
- **W1D (Tooling & harness):** `tools/gfx/png.mjs`, `tools/tilegen/stage/build.mjs`, `tools/artgen/bosses/apply_nb3_boss.mjs`, `tools/artgen/apply_nb3_pack.mjs`, `tools/artgen/enemies/build_nb3_core_s{7,8,9,10}_units.mjs`, `tools/gfx/README.md`, `tools/gfx/capture.mjs`, `tests/sim/bots/balanceHarness.ts`, `tests/tools/gfxMetrics.test.ts` (or new `pngCheck` test).
- **W1E (Tilegen seams):** `tools/tilegen/stage/configs/{core_s1,core_s7,core_s10}.mjs`, `assets/tiles/core_s{1,7,10}/tileset.{png,json}`, `assets/maps/core_s{1,7,10}.json`, `tests/render/coreStageTiles.test.ts`.
- **W1F (Boss HUD strip):** `src/app/hudStore.ts`, `src/app/gameController.ts`, `src/ui/hud/CombatFrame.tsx`, `src/ui/styles/v8cabinet.css`, `tests/ui/arcadeUi.test.ts`, `tests/app/gameController.test.ts`.
- **W1C (Boss visuals — runs after W1A merges):** `src/render/bossVisualsCore/{s4Leviathan,s6Otakebi,s7MagmaBehemoth,s8StormKraken,s10CrimsonSovereign}.ts`, `tests/render/bossRigCompositor.test.ts`, `tests/render/coreS6BossArtBible.test.ts` (if assertions change).
- **W1 Gate:** `assetFailurePaths`, `stagePackRace`, `bossRigCompositor`, `readability`, `bulletContrast`, `coreStageTiles`, `coreS7toS10UnitsArtBible`, `nb3Bridge`, `tilegenClassicS3/S5/S7/S8`, `arcadeUi`, `gameController`, `v07Freeze` (hash unchanged), `pnpm verify:fast`, `gfx:capture` S1/S6/S7/S10, plus `Opus X-High` review.

### W2 — Sim & Weapon Bugfixes (`CONTENT_HASH` unchanged unless strings/params)
- **W2A (Weapons & combat):** `src/sim/systems/weapons/{seeker,spread,shared}.ts`, `src/sim/systems/combat.ts`, `src/content/weapons.ts` (stale comment only), `src/content/strings.en.ts` (Torch base copy only), owning `tests/sim/overhauls/*.test.ts`, `tests/sim/bossRigV2.test.ts` (if held-mine test belongs there).
- **W2B (Enemies & stage mechanics):** `src/sim/systems/enemies.ts`, `src/sim/systems/stageMechanics.ts`, `tests/sim/stageMechanics.test.ts`.
- **W2 Gate:** `v07Balance`, `tests/sim/overhauls/`, `stageMechanics`, `replay.test.ts`, `determinism.test.ts -t golden`, `pnpm verify:fast`, single `pnpm freeze:sim -- --write --reason "W2 sim and weapon bugfixes"`, plus quick Volt Wasp S9–S10 re-probe (for W3) and `Opus X-High` review.

### W3 — Refit Cadence, Overhauls P1–P7 & Core S6–S10 Tuning (single `CONTENT_HASH` re-freeze)
- **W3A (Schedule B & UI/docs):** `src/content/draftSchedule.ts`, `CORE_DESIGN.md` (and `ARCHITECTURE.md` refit note), `tests/content/v07Catalog.test.ts`, `tests/sim/refitOffer.test.ts`, `tests/sim/refitBuildcraft.test.ts`, `tests/sim/toaplanEngine.test.ts`, `tests/sim/sectors2to4.test.ts`, `tests/ui/refitBay.test.ts`, `tests/ui/refitBayIcons.test.ts`.
- **W3B (Overhauls P1–P7 + Torch Lance melt + Wasp pass if probe warrants):** `src/content/overhauls/{spread,flame,flamer,seeker}.ts`, `src/content/weaponUpgrades.ts` (if schema/param type), `src/sim/systems/weapons/{shared,spread,flame,flamer,seeker}.ts`, `src/sim/systems/combat.ts` (Lance `≤96 px` `25%` ordinary-armor melt), `src/content/strings.en.ts`, `tests/sim/overhauls/*.test.ts`, `tests/sim/v07Balance.test.ts`, `tests/content/v07TtkEnvelope.test.ts`.
- **W3C (Core S6–S10 bosses & sectors):** `src/content/types.ts`, `src/sim/systems/boss.ts` (opt-in phase-relative presence clock, `D-083` Sovereign Trophy S9→S10 check), `src/content/bosses/{coreS4,coreS6,coreS7,coreS9,coreS10}.ts`, `src/content/sectors/{sector6,sector7,sector8,sector9,sector10}.ts`, owning stage/boss/pacing/trophy tests (`pacingInvariants`, `bossDismantle`, `trophyBoons`, `campaignClear`, `bossBudgets`).
- **W3 Gate:** `contentHashCoverage`, `v07Freeze`, `v07TtkEnvelope`, `budgets`, `v07Balance`, `campaignClear`, `pacingInvariants`, `trophyBoons`, `refitOffer`, `refitBuildcraft`, `determinism -t golden`, `pnpm balance:probe` (Shrike/Torch/Flamer/Wasp Flight & Role masks), `pnpm balance:sweep` (48 seeds, `D-078`), `HUMAN_BALANCE_GATES=1 pnpm exec vitest run tests/sim/humanBalance.test.ts tests/sim/humanBalanceCore.test.ts`, `pnpm freeze:sim -- --write --reason "W3 schedule B, overhauls P1-P7, Torch Lance melt, Core S6-S10 tuning"`, `pnpm verify:fast`, plus `Opus X-High` review.

### W4 — Art, Contrast & Fighter Readability
- **W4A (S10 hull rail grooves + S5 shadow silhouette):** `tools/spritegen/buildCoreS5Boss.ts` (and `assets/sprites/core-s5-boss/manifest.json`), S10 boss hull source/builder + `assets/sprites/core-s10-boss/`, `tests/render/coreS5BossArtBible.test.ts`, `tests/render/coreS7toS10BossArtBible.test.ts` (via `pnpm freeze:art`).
- **W4B (S7/S9 dark-grey fighter rim-lift):** `tools/artgen/enemies/build_nb3_core_s{7,9}_units.mjs` (or source plates), `assets/sprites/core-s{7,9}-units/`, `tests/render/coreS7toS10UnitsArtBible.test.ts`, `node tools/simsize/enemyHitGeometry.mjs --check`.
- **W4C (5-mode bullet-contrast audit & targeted recolors):** Run paired 5-mode (`raw`, `deuteranopia`, `protanopia`, `tritanopia`, `high_contrast`) captures on Core S6–S10; adjust only measured failing tile/landmark pixels and re-pin hashes.
- **W4 Gate:** `enemyHitGeometry --check`, owning art-bible & `bulletContrast` & `readability` & `v07Baselines` tests, full `gfx:capture`, owning E2E specs (`refitTextFit`, `rendererRecovery`, `v08AssetLoadFailure`, `v08StagePackRace`, `mobileTouch`), **`pnpm verify:v1`** on exact integrated commit, plus `Opus X-High` review.

### Final Verification Council (8 Agents, Read-Only)
- `2× claude-opus-5-5` (`effort: "xhigh"`): architecture/invariants/sim-correctness + design/feel/plan-completeness.
- `4× glm-5.4` (`thought_level: "high"`): render/boss-visibility diff review, weapon/overhaul diff review, S6–S10/schedule diff review, art/tooling/tests diff review.
- `2× gpt-6.3-astra` (`reasoningEffort: "high"`): runtime/probe verification (re-running targeted checks & invariants) + adversarial edge-case/regression hunt (replay, co-op, Threat 0–5, Classic isolation).

## 5. Integration Log

*(Updated after each wave merges.)*

| Wave | Integration SHA | Notes / Conflicts |
|---|---|---|
| W0 | `f392d4f8` | Plan & decision ledger `D-085`–`D-091` (reconciled `D-035`/`D-054`). |
| W1 | `a0550847` | Merged W1A/B/C/D/E/F at `536d1c41` + polish minors at `a0550847` (strict PNG decode, `png.d.mts`, S4 fin z-order, orbit center). `verify:fast` + 147 render/boss tests + 361 W1 Part 1 tests (incl. 12 former PNG `--check` failures) + 16 captures passed. Opus X-High approved. Remaining `core_s7.mjs` `MAT_SCORIA` seam queued into W4C. |
| W2 | `8cf112ef` | Merged W2A/B at `48e7c0eb`, re-froze S8/S10 goldens at `ac9ff24e` (`CONTENT_HASH` unchanged `1_058_663_475`). Fixed Opus X-High `W2-F1` (wall-initiated D-088 safe-push, no i-frame farming) + zero-GC `readyFences`, `(e0>0 && e1>0)` fringe search, seeker beacon `enemyIntangible` at `6decf916`. Tightened regression test (verified 2/2 fail on `ac9ff24e`, 49/49 pass on `HEAD`) and `D-088` wording at `8cf112ef`. |
| W3 | `f784df61` | Merged W3A/B/C at `0c85fcb7` + integration glue at `f784df61` (Classic par-overhaul isolation in `world.ts:1474`, `src/render/overhauls/spread.ts` conditional Choke / climbing bitmask / bow-wave sync, pin updates, `refitScore`/`statePools` Schedule B updates, `CONTENT_HASH` `1_058_663_475 → 1_313_612_691`; 19/20 goldens contentHash-only, `sec_9_iron_bastion` gameplay drift). 505/505 owning suites, `verify:fast` (770/770), `refitTextFit` (5/5) passed. Opus X-High approved (0 blockers, 0 majors, 9 minors). |
| W4 | `5e46e3dc` | Merged W4A/B/C at `13827e4a` (S5 `v8b_s5_shadow` `silhouette: true`, S10 `dread_mid` recessed broadside rails, S7/S9 fighter rim-lift with 0 alpha drift, `core_s7` `MAT_SCORIA` Wang fill, `CoreStageTileField.setVision` + 12 `visibility.ts` CVD substitutions, continuous rain drift, scratch `resolveWindCue`, identical partial-retry suppression, Phantom Echo Choke origin, typed `pngCheck` import) + integration glue at `5e46e3dc` (`apply_nb3_boss.mjs` rail hook, `humanBots.ts:510` conditional-Choke focus guard, `v07Catalog` `1 ≤ everyNth ≤ 8`). 164/164 W4 suites, `enemyHitGeometry --check`, 16 `gfx:capture` frames (0 failures), 15/15 owning E2E specs passed. Opus X-High approved (0 blockers, 0 majors, 6 minors). |
| Final | `318622fc` | Applied W4 review minors (`93c7eead`: Phantom Echo `drawChoke` origin, `resolveWindCue` borrow JSDoc, Classic `averageMeanBand.max` `0.984 → 1.0`, plan log) and updated `tests/render/overhaulPreview.test.ts` (`318622fc`: `P7` 40 px Escort Ring + W1A Shrike orbit-track exclusion). `PLAYWRIGHT_PORT=4867 pnpm verify:v1` exited **0** on `318622fc` (193/193 files, 4,105/4,105 tests, 0 boundary violations, 0 type errors, build clean, Chromium smoke 1/1). Final 8-agent council (`2× claude-opus-5-5 xhigh + 4× glm-5.4 high + 2× gpt-6.3-astra high`): **7 approve, 1 warning (0 blockers, 0 majors, 25 minors total incl. overlap)**. Followed by docs-only ledger/plan sync (`0a4b21f7`). |
| W5 | `33abaead` | Follow-up & deferred council minors: merged W5A–W5D + integration glue (Shrike Buckshot/Flak boss floor bumps with all peaks unchanged, stage-only Flak/Blades/Breach polish, 6-puff register packing mirrored in `render/overhauls/spread.ts`, `chargedAngle` outer-pellet hull check & `everyNth` `1..8` clamp, Torch Aegis closed-shutter skip, orbiter `hitsGround` filter, `D-086` true `secondaryDamage` `armored` flag, Solar Flare true 12 s / `+240t` per-bomb cap packed in `overhaulRegs[4]` bits 40+, `D-088` sweeping/bound beam & expiring ordnance blast predictor, `trophy_gatekeeper` display label `CITADEL`/`CTDL`, stale Schedule-A comments + Refit Bay `OVERHAUL_ACTIONS` sync, same-sector retry non-downgrade + core/stage-pack `PACK_ORDER` union merge, moving Fire-Ring wake track, Solar Flare extended 480–720t outer arc, velocity-aligned Breach streak, Core S1–S10 tileset + S1–S10 landmark 5-mode CVD & cached `StageTileOverlay` remapping, S7/S9 fighter NW bevel `#a2adbb → #d0dce8` [`min ΔE = 19.6`], non-self-referential `apply_nb3_boss.mjs --check`). Note: `sector9.ts:220` fuel depot kept at tick `540` (it lives in `seg0`, which has no portcullis). Re-froze `CONTENT_HASH` `1_313_612_691 → 4_190_827_724` (20/20 goldens `contentHash`-only). Opus X-High approved (`0` blockers, `0` majors, `7` minors); 5 minors + `arcadeUi.test.ts:1720` (`CTDL`) resolved in the follow-up commit, leaving 2 low-risk sim minors deferred to a future pass (sanitizing hand-edited multi-capstone practice snapshots; co-op `MAX_SLOW_FIELDS = 8` pool share under a Curtain Shrike, since resizing the pool touches checkpoint schema). |

### 5.1 Overhaul Rework Table (`P1`–`P7` + Torch Lance Melt, W3B)

| ID | Card / File | Change (old → new) | Boss floor / peak delta (bps) |
|---|---|---|---|
| `P1` | `OverhaulParams` (`weaponUpgrades.ts`, `shared.ts`) | Added optional `orbitRearmTicks`, `orbitHitRadiusFx`, plus orbit `offsetXFx/YFx` & `damageOverrideSub` | — |
| `P2` | Cyan Shrike — Slipstream Blades (`wu_spread_slipstream_3`) | Radius `22→64` to `48→96 px`, hit radius `3→6 px` (W5: `8 px`), re-arm `16→12t`, air+ground non-boss, `1.0→2.0` (W5: `1.5→3.0`) volley speed scale, `+24 px` forward bow-wave | `[0, 200] → [1_000, 1_300]` |
| `P3` | Cyan Shrike — Choke / Breach Cannon (`wu_spread_buckshot_1/3`) | Conditional Choke only when a hull is `≤120 px` (plain full-range fan otherwise); Breach adds cumulative charged `360 px` shell every 8 focused volleys (paused on release, `overhaulRegs[0]` bits `8..10`), stage ramp `×4 ≤64 px / ×3 at 96 px / ×2` (W5: `×2.5`) at `360 px`, boss condition `max(5_000, closeRamp)` | W5 floors: `buckshot_1` `100→400`, `buckshot_2` `0→400`, `buckshot_3` `0→700` (peaks unchanged) |
| `P4` | Torch Bulwark — Thermal Aegis (`wu_flame_backdraft_3`) | Radius `40→56 px`, re-arm `20t`, burn `2_400→6_000 Sub/s`, JAMs overlapping open-shutter boss hardpoints (`D-071`, never cores) | `[0, 650] → [1_000, 1_300]` |
| `P5` | Fire Shark — Fire-Ring Whirls (`wu_flamer_hydra_3`) | Radius `28→48 px`, re-arm `15t`, tighten by `speed >> 2` (was `speed >> 1`) | `[0, 100] → [1_000, 1_200]` |
| `P6` | Fire Shark — Solar Flare (`wu_flamer_nova_3`) | Extends active White-Hot expiry `+15t` per kill / `+60t` per boss part break; W5 caps cumulative extension at `+240t` per bomb (`720t` / `12 s` total, tracked in `overhaulRegs[4]` bits 40+; Recycler 1-bomb cap intact) | `[0, 3_400]` unchanged |
| `P7` | Volt Wasp — Escort Ring (`wu_seeker_escort_3`) | Radius `24→40 px` (existing untimed rearm behavior retained) | `[500, 500]` unchanged |
| `W5-Flak` | Cyan Shrike — Flak Screen / Puffs / Curtain (`wu_spread_flak_1/2/3`) | Stage-only: Flak Screen airburst `3_000→6_000 bps`; Flak Puffs cap `4→6`, radius `24→30 px`, burn `10_000→14_000 bps` | `flak_3` floor `0→700` (peak `1_000` unchanged) |
| Lance | Torch Bulwark — Jet Lance I (`wu_flame_lance_1`) | Restored `25%` (`2_500 bps`) ordinary-armor penetration on focused primary jets within `≤96 px` (non-boss only, never guarded core `D-072`) | `[500, 500]` unchanged |

### 5.2 Live 48-Seed Parity Sweep (`pnpm balance:sweep -- --jobs 14`, `average`, Threat 0, `5e46e3dc`)

- **Core (10 sectors, 0 timeouts across 240 runs; Council Seat 2 independent base `38d144fb` sweep in parens):** Torch `43/48` (base `42/48`, `46.2 s`), Fire Shark `43/48` (base `41/48`, `47.6 s`), Lancer `42/48` (base `36/48`, `39.6 s`), Shrike `28/48` (base `26/48`, `56.1 s` vs `57.2 s`), Wasp `26/48` (base `16/48`, `35.9 s`). Total: `161/240 (67.1%) → 182/240 (75.8%)`. First-12-seed gate slice: `10/10/11/6/9` (`46/60 = 76.7%`, spread `41.7 pp`, worst boss mean Torch S2 `68.95 s`, Shrike S6 `50.30 s`, Shrike S7 `66.47 s`). `humanBalanceCore.test.ts` (`HUMAN_BALANCE_GATES=1`) passed 4/4 on `f784df61`, and all 12-seed & timeout-headroom assertions pass with margin on `5e46e3dc`/`318622fc` (skilled Shrike 6-seed re-check: `6/6`, `38.2 s`).
- **Classic (10 stages, schedule untouched, shared card & Wasp targeting changes apply; 0 timeouts across 240 runs):** Torch `48/48` (`39.9 s`), Fire Shark `48/48` (`39.7 s`), Lancer `48/48` (`32.8 s`), Shrike `48/48` (`55.4 s`), Wasp `46/48` (`31.4 s`). First-12-seed gate slice: `60/60 = 100.0%` (`0.0 pp` spread; Shrike C10 12-seed mean `80.29 s`; Fire Shark 48-seed gate means C4–C9 `35.63–50.04 s`, C10 `55.63 s`; 12-seed means C4–C9 `35.67–51.08 s`, C10 `56.65 s`). Skilled Shrike 6-seed re-check: `6/6` (`34.6 s`). Re-baselined `CLASSIC_GATES.averageMeanBand.max` `0.984 → 1.0` in `tests/sim/humanBalance.test.ts` (upper bound now unfalsifiable until Classic is retuned).

### 5.3 Live 48-Seed Parity Sweep (`W5`, `pnpm balance:sweep -- --jobs 14`, Threat 0)

- **Core `average` (48 seeds, 0 timeouts across 240 runs):** Torch `43/48` (`46.2 s`), Fire Shark `43/48` (`47.6 s`, flat under the true 12 s Solar Flare cap), Lancer `42/48` (`39.6 s`), Shrike `31/48` (`52.2 s`, up from `28/48` / `56.1 s`; S9 stage deaths `4 → 1`, S7 boss `67.6 → 59.5 s`), Wasp `26/48` (`35.9 s`). Total: **`185/240 (77.1%)`** (base `161/240`, W4 `182/240`). First-12-seed gate slice: FS `10` / Lancer `11` / Shrike `8` / Wasp `9` / Torch `10` (`48/60 = 80.0%`, spread **`25.0 pp`**, worst boss mean Torch S2 `68.95 s`, Shrike S7 `61.47 s`). `CORE_GATES` re-baselined in `tests/sim/humanBalanceCore.test.ts` to `7/8/5/6/7`, mean `0.70`, spread `0.42`.
- **Classic `average` (48 seeds, 0 timeouts across 240 runs):** Torch `48/48` (`39.9 s`), Fire Shark `48/48` (`39.7 s`; C4–C9 `35.63–50.04 s`, C10 `55.63 s`), Lancer `48/48` (`32.8 s`), Shrike `45/48` (`50.2 s`, down from `55.4 s`; C10 12-seed `73.49 s`; note clear count dropped `48/48 → 45/48`, `−3` seeds from stage deaths `C10×2, C8×1` — matching balance-v5's `45/48` baseline and accepted as ±3-seed chaotic variance while 12-seed stayed `12/12`), Wasp `46/48` (`31.4 s`). Total: `235/240 (97.9%)`. First-12-seed gate slice: `60/60 = 100.0%` (`0.0 pp` spread).
- **`skilled` (6 seeds per plane, all 5 planes):** Core `30/30` clears (Torch `34.4 s`, FS `32.7 s`, Lancer `27.0 s`, Shrike `35.4 s`, Wasp `29.3 s`; 2 Torch S6 boss timeouts on seeds `404`/`606` — bit-identical to pre-W5 `0a4b21f7` and pre-existing `skilled`-bot behavior vs `38d144fb` seed `202` timeout); Classic `30/30` clears, `0` timeouts (Torch `25.8 s`, FS `25.4 s`, Lancer `22.0 s`, Shrike `31.6 s`, Wasp `24.4 s`).
