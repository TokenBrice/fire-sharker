# Wave 10 v6: code review of the default flip (A, `0b2789e`) and sim R2.1 (B, `acd27e1`)

Review only; no source changed. Evidence in `evidence/` (output in `evidence/out/`).

## Recommendations

- **A (default flip + lazy packs): accept, with fixes P1-1 and P1-2.**
  - The stage→pack map covers everything content can spawn.
  - Atlas VRAM returns exactly to each stage's baseline after two 16-stage cycles.
  - Context loss recovers, and failed pack loads degrade to legacy art without crashing.
  - One race can mount a whole stage without its packs; I reproduced it deterministically.
  - Nothing enforces the map against content.
- **B (R2.1): accept.** It implements every audit item, and every report number reproduced exactly on my reruns. It has no P0 or P1 findings, and three P2 notes.

## Gates run on this tree (`cf28ccb`)

| Gate | Result |
|---|---|
| `pnpm test` | **122/122 files, 3,117/3,117 passed** (`evidence/unit.log`) |
| `pnpm build` (boundaries, typecheck, bundle check) and `genStagePacks.mjs --check` | **passed**; the generator check reports packs.json up to date (`evidence/build.log`) |
| Playwright chromium, port 4910 | **40/41**. The one failure is the known flake `v01a.spec.ts:107` (`p95Frames` > 2.0 under load) |
| `v01a.spec.ts` alone | **2/2 passed** |

## A — findings

### P1-1 Stage-pack slot race: last-*resolved* wins, not last-*requested*

`loadV8StagePacks` writes one module-global slot whenever any load resolves (`src/render/sprites/v8Packs.ts:245`). It does this even for a load that a newer `prepareSector` superseded. `executeSectorSwap` then reads that slot through `peekV8StagePackBundle(sectorId)` (`src/render/renderer.ts:2304`). It does not use the bundle `prepareSector` actually awaited.

The failure sequence:
1. `prepareSector(A)` is in flight when `prepareSector(C)` starts.
2. C's packs decode first, then A's decode and overwrite the slot.
3. C's tile kit lands, the swap runs, the peek returns `null`, and C mounts with **core packs only**.

Nothing retries. The whole stage renders legacy enemies, with no v8 boss rig and no landmarks.

**Reproduced** in `evidence/race.pw.ts`. I warmed the shared packs, delayed classic_s8's PNGs by 1 s and the `core_s5` kit JSON by 2.5 s, then switched classic_s8 → sec_5:
- **Delayed run:** `v8LoadedPacks = [s2-small, v7-planes-jets, v7-planes-props]`, atlas 14.9 MB. The legacy lookups included `enemy_cryo_interceptor`, `enemy_radar_spire` and `enemy_fuel_depot`.
- **Control run:** all 10 packs mounted (`out/race-*.txt`, `out/race-*.png`).

**Reachability:**
- It needs two different-sector prepares in one renderer while a first-visit kit is still loading.
- `startDirectCombat` (debug/e2e) can hit it, and so can any in-combat flow that changes sector mid-transition.
- Leaving combat disposes the renderer, and `doInit` uses the awaited values, so title → new sortie is safe.

**Fix:**
1. In `prepareSector` (`renderer.ts:2209-2213`), keep the awaited value: `if (packLoad) pending.push(packLoad.then((b) => { loaded = b; }))`.
2. In `afterLoad`, after the `seq` check, set `if (loaded) { this.v8StageBundle = loaded; this.v8StageSectorId = sectorId; }`.
3. At `:2304`, use the init path's expression: `this.v8StageSectorId === sectorId ? this.v8StageBundle : peekV8StagePackBundle(sectorId)`.
4. Optionally, commit the slot at `v8Packs.ts:245` only for the latest requested sector.
5. Keep `race.pw.ts` as a regression spec.

### P1-2 Nothing enforces the stage→pack map against content

**Problems:**
- `genStagePacks.mjs --check` runs in neither `build` nor any test. `v8PackMapping.test.ts` only checks shape: 4–15 packs per stage, and the dirs exist. Adding an enemy from an unmounted pack to a stage would silently draw legacy art, with every gate green.
- The generator resolves each enemy's sprite and its `wreck:` (`tools/spritegen/genStagePacks.mjs:157-164`). It does not resolve the legacy husk drawn by `livingWorld.huskKindForEnemy`. `husk_convoy`, `husk_heavy_crawler` and `husk_rail_car` live in `c-rail`, and every stage using them happens to mount `c-rail` (`evidence/huskGap.mjs`: 0 gaps), but only by luck.
- The landmark parse is fragile: an 800-character window regex.

**Fix:**
1. Add a vitest that runs `computeStagePackMap()` and checks `toEqual` against `packs.json`, or append the `--check` command to `build`.
2. Add `targetToPack.get(huskKindForEnemy(eid))` per enemy in the generator.

### P2 (A)

1. **The default render path lost its unit-level readability and teardown guards.** These files now run only under `?v8art=0`:
   - `readability.test.ts`: the 2P Lv4/Lv6 ≤ 48,600 px gate, Beam continuity and nose anchor, and the Palette Law on shots.
   - `v07Baselines.test.ts`: the 2P Lv6 pins.
   - `rendererFoundations.test.ts`: the 5-step teardown, zero leaked sources and the swap-chain VRAM.
   - `heavySprites.test.ts`: "every Classic pack resolves every emitted enemy".
   - `livingWorld.test.ts`.
   - Also `bakeryWeaponsFx`, `weaponPlanesSprites`, `classicBossVisuals`, `arcadePresentation`, `bakeryUnits`, `paletteBakery` and `classicRomController` Phase C.

   I ran 9 of these files with the stub removed (`evidence/defaultpath/`), and **73 of 217 tests fail**. All of those failures are harness artifacts: the coverage reads 0 px because the test atlas has only legacy shots, and `prepareSector` is async by default. So on the default path these guarantees now exist only in e2e (`v01b`/`v02` live coverage ≤ 50 %, `v08-G1`).

   No assertion was weakened inside a test that still guards the default. The boss-bible, stage-tile, CRT, shaders and UI suites correctly test both paths.

   **Fix:** port the coverage gate and the swap/leak test to the v8 atlas: bake the core packs, then await `prepareSector`.
2. **Looser e2e sentinels.**
   - v04, v06 and v10 replaced 12/24 MB with 64/128 MB. The real default uses 23–30 MB atlas and 31–40 MB total, so a 2× regression passes.
   - `v07` `FLIGHT_DECK_MAX_FRAME_PX` = viewport height is now just a no-overflow check.

   **Fix:** add default sentinels of ≤ 40 MB atlas and ≤ 56 MB total.
3. **`tests/e2e/v08.spec.ts` has weak bounds.**
   - Boot ≤ 15 s (`:23`) is 10× the plan's target.
   - The pack count only needs to satisfy 4 ≤ n < 20 (`:162-163`).
   - The zero-legacy window is 45 ticks with no boss.
   - The non-blank screenshots would also pass on legacy art.

   **Fix:** assert `v8LoadedPacks` equals `corePacks ∪ stagePacks[sid]` (as `cycle.pw.ts` does), add a boss segment, and set boot ≤ 5 s.
4. **Failed loads are memoized for the session.** `sharedPackCache` (`v8Packs.ts:189-193`) and `coreBundlePromise` (`:220`) keep a `null` result, so one transient failure degrades every later stage. The failure itself is safe: with every PNG aborted, the classic_s3 boss ran to tick 200 with no page error (`out/packfail.txt`). **Fix:** delete the cache entry or reset the promise when a load resolves to null.
5. **Total VRAM keeps a +1.6 MB non-atlas high-water mark** after the first cycle (see Memory). It is bounded.
6. 98 stale `?v8art=1` comments remain in `src/`.

### Verified correct (A)

- **Flag semantics are consistent across all five consumers:**
  - art: `!== '0'`;
  - UI: null search means on;
  - CRT override: null under opt-out;
  - attract: gated on `isV8UiEnabled`, skipped under webdriver;
  - audit: `isV8ArtEnabled && v8audit=1`.

  Node and Tauri without `location` resolve to on, and no `=== '1'` reads remain.
- **Map completeness, cross-checked against content** (`stageEnemies.mjs`, `aliasDiff.mjs`, `huskGap.mjs`). Every one of these has its pack mounted on all 16 stages: wave enemies, boss phase and summon units, wrecks, husks, linked turrets and the S1 train. For example, `enemy_boss_drone` is only on S1, which mounts `core-a`, and `c1-boss` covers the classic_s6 heavy tank. Pickups and props are core. No alias is re-targeted versus eager loading. Classic and Core share one registry, so the campaign switch, checkpoint restore, drop-in and boss practice all go through `prepareSector` with the right sector.
- **Live cycle** (`cycle.pw.ts`): 16 stages × 2 passes, at stage start and at the boss segment, in one renderer. `v8LoadedPacks` matched `packs.json` on all 62 visits. The only legacy lookups were `bullet_enemy_*`, which no pack replaces. There were 0 errors.
- **Pack release.** Unmount now also clears the `groundFx`, `waterDebris`, `fx` and `fxEmissive` pools. The uncleared pools hold only core or procedural ids. The aftermath purge and the boss dynamic-texture destroy run before `unmountSectorPack`.
- **WebGL context loss/restore mid-boss:** 10 packs remounted, 0 errors.

## Memory: 16 stages × 2 (SwiftShader)

| | classic_s1 | Range over the 16 stages | Pass 1 → pass 2 |
|---|---|---|---|
| Atlas VRAM | 23.00 MB | 23.00–30.25 MB | **identical on every stage** |
| Total VRAM | 30.86 → 32.49 MB | 30.86–40.00 MB | +0.0 to +1.6 MB, then flat |

## B — findings

No P0 or P1.

### P2 (B)

1. **Some edits go beyond the audit's list.**
   - All 81 edits are pulls (−3 to −30 t), each to exactly its lead-in `L`. That leaves 0 slack and 0 capped members.
   - There are 0 id swaps, 0 formation-offset changes and 0 overruns, and composition is unchanged (`out/evdiff_r21.txt`).
   - **13 of the 76 variants were not in the audit's 71 groups** (`out/outside_list.txt`). A medium unit was already visible at 17–27 t, yet the escort was pulled ahead of it, for example S2 `[(17 bomber),(40 ace)] → [(10 ace),(17 bomber)]`.
   - **Spawn order changed in 20 variants.**
   - Nine pulls are medium units: 2 torpedo bombers, 2 slag minelayers, 2 rail drones and 3 mine drones.
   - No large-unit lead-in changed.
2. **Bands near their edge:**
   - S1 Beam dead air is 10.3 % of 11 % on seed `off=0`, unchanged from R2.
   - S2 Beam is at 10.1 %.
   - The 75-cell live boss band runs from 916 t (floor 900, +16 t) to 4,161 t (ceiling 4,200, −39 t), with a wall max of 4,199 of 4,320.

   None of these moved toward the edge in R2.1.
3. **`src/sim/replay.ts` (P2-7)** only adds early-return guards. It does not touch stepping or `computeStateHash`, so it is hash-neutral: matching replays verify as before, and a mismatched replay now fails with an explicit reason.
   - Production already rejects a content mismatch before calling it (`gameController.ts:2371`). The new world-vs-replay check is a tautology there, because `buildWorldFromLaunchSpec(…, file.contentHash)` copies the replay's hash.
   - The change is unrelated to the bot seed jitter, which is test-only. Boss paths return before the jitter applies.
   - Side effect: the Classic golden hashes were re-pinned for a bot change only, so in this freeze they could not reveal content drift.

### Verified correct (B)

- **Determinism and boundaries:** `check:boundaries` and `typecheck` are clean, the change is integer-only, and `SIM_SCHEMA_VERSION` stays 6. `CONTENT_HASH` rejects stale checkpoints.
- **Glacier volley:**
  - The paired path fires only when `emitters.length === bulletCount > 1`. The glacier is the only match; the other two-emitter attacks have `bulletCount` 1 or 3.
  - Bullet 0 leaves +13 px aimed `base−32` and bullet 1 leaves −13 px aimed `base+32`. That forms an open V, with fallback to the hull centre.
  - The removed O1 check was dead code because of the v0.4 `onScreen` gate.
- **Pacing gate:** 8 fixed seeds (`20260410+idx+100·off`, the same as the audit), worst value per cell, bounds unchanged. My rerun matches all 96 per-seed values in the report.
- **Other gates:**
  - 75-cell band: min 916, max 4,161, mean 1,959.2, wall max 4,199 (`out/balance75.txt`).
  - lowHold over 17 seeds: median 2,708, max 2,980, 0 over 3,600.
  - All of these match the report.

## Net sim difficulty of the overhaul (R1 + R2 + R2.1) vs v0.7

This uses 60 full campaigns per tree: 5 planes × 3 seeds × Core/Classic × baseline/mastered. The v0.7 numbers are from the wave-8 audit. The R2.1 numbers are my rerun (`out/campsum_r21.txt`), and they match the R2.1 report to the tick. "Live" excludes hit-stop ticks.

| Campaign / bot | Live clear | Boss live | Deaths v0.7 → R2.1 | Bombs v0.7 → R2.1 |
|---|---|---|---|---|
| Core baseline | **−0.1 %** | −0.9 % | 1 → 0 | 11 → 4 |
| Core mastered | **+0.0 %** | +0.5 % | 0 → 1 | 77 → 78 |
| Classic baseline | **+0.4 %** | +1.6 % | 0 → 0 | 1 → 0 |
| Classic mastered | **−0.3 %** | −1.6 % | 0 → 0 | 106 → 105 |

- **Hit-stop** adds 621–788 frozen ticks per campaign, about 1.1–1.4 % of wall-clock time.
- **Per plane**, every campaign is within ±0.7 %, except Classic Seeker at +2.7 % on the baseline bot and −1.5 % on the mastered bot.
- **Boss outliers:** Classic Seeker C2–C4 runs +24 to +30 % (baseline), and Core S5 Beam runs +10 %. Both are inside the band.
- **Pre-boss dead air, 8-seed medians, v0.7 → R2.1:**
  - Beam: S2 8.4 → 9.7 % and S3 6.8 → 7.8 %.
  - Spread: S2 6.6 → 8.3 % and S3 5.2 → 6.2 %.
  - S1 is flat, and S4–S6 are 0.3–2.2 pp *fuller*.
- **Pressure changes:** curtain origins on 3 units moved 27–34 px closer to the player, escorts arrive 3–30 t earlier, and the glacier fires its full V every volley.

**Plainly: difficulty is unchanged from v0.7.** Clear times are within ±0.4 % and boss times within ±1.6 %. Deaths are 1 per 60 campaigns both before and after. S2 and S3 are 1–1.7 pp emptier before the boss. The early Classic Seeker bosses take about a quarter longer.

Caveat: R2.1 Classic runs use the seed-jittered bot (stage time is fixed at 44,962 t, so only boss columns carry bot noise).

## Not verified

- **Tab hide/show:** Playwright cannot truly background a tab.
- **Abort-to-title and pause during a real UI load:** I covered these by reasoning about renderer disposal, not by driving the UI.
- **JS heap:** `performance.memory` was quantized and stayed flat.
- **Real-GPU VRAM:** I only measured under SwiftShader.
- **In-game look of the glacier V:** I checked the code and the unit assertion only.
- **Firefox and WebKit e2e:** not run.
