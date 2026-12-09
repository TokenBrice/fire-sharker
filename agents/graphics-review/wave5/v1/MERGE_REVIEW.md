# Wave 5 v1: merge review (9dc6360, wave 3 lead merges, plane merges, wave 4 integration)

Review only. No source was changed. Base: `HEAD` = 7c17ffa.

**Method.** For every merge in `9dc6360^..HEAD`, `git show --remerge-diff` listed the conflicted files, and I read each conflict next to both parents. A script then took every line each parent added since the merge base (more than 12 characters) and looked for it in the merge result. For 9dc6360 I ran it on both sides and on the 14 `src/` files both sides had edited. For all later conflicted merges I ran it on both parents, and once more from 0dc4339 and 5f37e53 up to `HEAD`. Every line that went missing is explained below. I also read the full `9dc6360..HEAD` diffs of `renderer.ts`, `vfx.ts`, `arcadeBanners.ts`, `pixelFont.ts`, `SettingsPanel.tsx`, `kit.tsx`, `storageV4.ts` and `tests/**`, looking for changes that apply when the flag is off.

## 1. Findings

**No P0.** I found no functional loss of v0.7 or v0.8 Phase 0 behaviour.

### P1-1: the R1 hit table no longer matches the art for 7 enemies, with no limit on how long

- **Where:** `tests/content/enemyHitGeometry.test.ts:33-41` (8bc4c70) and `src/content/enemyHitGeometry.ts`. Running `node tools/simsize/enemyHitGeometry.mjs --check` today reports "stale".
- **Intents:**
  - R1 (D5): a shot should connect where the sprite is drawn.
  - Wave 4 f1, f2 and core-a: they resized sprites after R1 had measured them.
- **What the merge did:**
  - Kept R1's table.
  - Widened the art-match tolerance from 1–2 px to 2–5 px for 6 enemies.
  - Allowed a `null` row for `enemy_boss_drone`, which therefore keeps its pre-R1 radius.
  - Gave none of this an expiry.
- **Effect in play:**
  - `enemy_slag_minelayer` is drawn 53 px wide but sized for 43 px, so about 5 px of each drawn wing cannot be hit.
  - `enemy_heavy_crawler` is drawn at 39×45 but sized for 47×51, so shots connect in empty air.
  - `enemy_missile_corvette` is now 41 px wide but sized for 35 px.
- **Judgement:** the stated reason is sound. Regenerating the table would push the seed-777 lowHold Spread clear to 3,642t, over the 3,600t gate, and the gate must not be loosened. But the tolerances have no end. Any further art change within 5 px now passes silently.
- **Fix:**
  1. Replace the tolerances with exact pins of today's measured art size for those 7 ids, for example an `expectedArt: { w, h }` per exception. Then the next art change fails the test.
  2. Add a TODO naming the second re-freeze that plan §8 budgets.
  3. In that re-freeze, regenerate the table with `enemy_boss_drone` left out first. It is the likely cause of the Spread boss-clear slowdown, since a bigger drone soaks Spread shots. Then re-run `tests/sim/determinism.test.ts:420`.

### P1-2: the CRT setting changes the UI with the flag off

- **Where:**
  - `src/ui/settings/SettingsPanel.tsx:36` (`SETTING_ROWS` includes `'crt'`)
  - `src/render/renderer.ts:1287` (`?crt=`) and `:2599` (`resolveCrtPresent`)
  - `src/platform/storageV4.ts:454`
- **Intents:**
  - c1 (D12): an optional CRT mode, off by default.
  - Locked rule: new art stays behind `isV8ArtEnabled()` and flag-off stays unchanged. The wave brief also says the CRT mode is behind the flag.
- **What happened:**
  - The CRT row is shown and works with no `?v8art=1`.
  - v0.7's Options and Pause settings list grew from 12 to 13 rows. `arcadeUi.test.ts:745` was re-pinned 12 → 13, with "c1" as the only reason.
  - `?crt=` also works with the flag off.
  - Pixels are unchanged unless a player picks the mode, but a v0.7 UI flow changed.
- **Fix, an owner call:**
  - Either filter `'crt'` out of `SETTING_ROWS` unless `isV8UiEnabled()` (`src/ui/v8ui.ts`), and make `resolveCrtPresent` return `'off'` unless `isV8ArtEnabled()`. The storage field can stay; it is harmless.
  - Or record an explicit owner exception in plan §2 and keep it.

### P2: cleanup and weakened guarantees

1. **Two lead merges were committed in a state that does not compile.**
   - 36d2a67 (wire-s9) dropped the closing `},` and `options` of the `classic_s6` kit in `stageTiles/registry.ts`, which is a syntax error.
   - 8fb0817 (boss-c8) repaired it silently. The resulting `options` match the w6 tip, `{ glints: false, animateSea: false }`.
   - fa6b9cd (boss-c9) declared `const overlay` twice in `renderer.ts`. 9a72aac fixed it.
   - `HEAD` is correct. But 36d2a67, d1e5f32, d6978ac, 9a71637, 2d71524, 2df6fb5, 1c6ab0c and fa6b9cd do not build, which is a bisect hazard.
   - Fix: add that list to the integration notes as `git bisect skip` candidates, and run `pnpm typecheck` before every lead merge commit.
2. **Dead v0.8 player-ring geometry.** In `src/render/vfx.ts:1113-1117`, `focusHalfW`, `focusHalfH`, `focusArm` and `grazeRingScale` have been unused since 9dc6360. That merge rightly kept v0.7's focus brackets and dashed graze ring, and v0.7 deleted the `graze_ring` sprite. But `tests/render/v8Fx.test.ts:432-434` still pins these fields, which suggests a feature that no longer exists. Fix: delete the fields and those assertions.
3. **Unreachable Spread branches.**
   - `vfx.ts:705`: `v8Hull && wpn_spread` can never be true, because `v8PlaneRig` only defines `wpn_flamer` and `wpn_flame` (`v8PlaneRigs.ts:33,42`), and the Cyan Shrike is a p1 jet.
   - `vfx.ts:1073`: `m.kind === 'spread' ? 2` is unreachable for the same reason.
   - Fix: remove both, or give the jets entries in `v8PlaneRigs` if the forward push is still wanted.
4. **The VFX rig check is looser than the renderer's.** The renderer applies the plane rig only when the pack frame really replaced the plane (`renderer.ts:5029`, `this.v8Pack?.aliases.has(id)`). `vfx.ts:655`, `:696` and `:1072` check only `v8Art`. If a pack fails to load under the flag, the v0.8 nozzle clip and muzzle lift land on the v0.7 hull. Fix: pass a `v8PlaneDrawn(weaponId)` predicate, or an alias set, into `samplePlayerShots` and `appendMuzzleSamples`.
5. **Plane size caps loosened with no need.** `src/content/planeHulls.ts:25,27` relaxed the caps from 56/14 to 72/18, re-pinned at `v07Catalog.test.ts:337`. The notes say "planes get redrawn at 32–36 px". But the v0.8 planes come from packs (`replaces`), not from `PLANE_HULLS`, and the largest hull is still 56×52 with a 14 px half span. Fix: restore 56/14 and the `[56, 14]` pin.
6. **Flag-off budget gates now leave a lot of room.**
   - e2e coverage moved from 35% to 50% (`v01b`, `v02.spec.ts:5`), and VRAM from 10/22 MB to 64/128 MB (`v04:7`, `v06:17`, `v10:8`, `heavySprites`, `classicRomController`).
   - All of these e2e runs are flag-off. The measured flag-off values are 33.4% and a 9.25 MB atlas, so a roughly 5× flag-off VRAM regression would now pass.
   - In `readability.test.ts:744-747`, v0.7's per-weapon caps (Beam < 28%, Flame < 25%) collapsed to ≤ 50%. That is v0.8's own choice, but it runs against lesson L4 (player fire stays compact).
   - These moves follow plan §4 / Phase 0.2, so they are not wrong. Fix: add flag-off sentinels at measured value plus margin (atlas ≤ 12 MB, total ≤ 24 MB, coverage ≤ 0.36), and restore per-weapon caps at measured plus 2 pp.
7. **Stale documentation and orphaned art.**
   - `tools/gfx/capture.mjs:12` still names `V8_PLAYER_PLANE` as the reason `--weapon` defaults to `wpn_flamer`.
   - §4 of `wave3/m0/MERGE_NOTES.md` describes the retired mapping.
   - The 9 `v8s_player_*` frames in `pilot-s` and the 8 salvage/fragment frames in `s2-small` are orphaned but still loaded, because all packs are globbed. The `.pm` sources remain too.
   - Fix: reword the comments and add a note to MERGE_NOTES. Drop the frames at the next rebuild of those packs, through the generator and manifest, never by hand.
8. **Minor, flag-on only.** `renderer.ts:5649`: `medal_cache` borrows the medal frames but gets the plate and ring rather than the medal's plain drop shadow. That is probably fine for a single drop. Worth a deliberate decision.

## 2. Every changed test expectation (9dc6360 and 8bc4c70)

| Change | Reason given | Sound? |
|---|---|---|
| Core sprites 222/272 → 248/298, Albedo cursor 576 → 592, Core 5 → 6 MB plus a 512² emissive page (`v07Baselines`, `bakeryUnits`, `weaponPlanesSprites`, `rendererFoundations`) | 26 Phase 0.6 strobe/HC frames; emissive pass | Yes. Ids and counts check out. |
| Core + S1 atlas 8,650,752 → 9,699,328 B | +1 MB emissive | Yes |
| `PLAYER_FIRE_MAX_COVERAGE_PX` 34,020 → 48,600, 2P rows re-measured | §4 opaque core; v0.8 shot art | Yes for the numbers, but see P2-6 |
| Atlas/total VRAM 10/22 → 64/128 MB (unit and e2e) | §4 envelope | Yes, but see P2-6 |
| Plane caps 56/14 → 72/18 | "redrawn planes" | **No** (P2-5) |
| Settings keys 14 → 16, `buildDecodedCustomSettings`, clamped scale `'sharp_fit'` → `'auto'` | v0.8 migration | Yes, and the two v0.8 storage tests were ported |
| `v03` scaling cycles to `AUTO`; `v06` title | v0.8 policy, v0.7 flow | Yes |
| Livery LRU tests deleted; `hitbox_p1/p2` / `graze_ring` sizes deleted; `airframe_*` emissive assertion deleted | v0.7 retired those features | Yes |
| `v07UiPolish`/`arcadeUi`: no idle boss strip; stage name moved to the wing | D11 | Yes. The idle audio caption equals `s.alertBanner` and now shows in the wing foot, so nothing is lost |
| `readability` per-weapon caps → ≤ 0.5 | taken from the v0.8 side | Questionable (P2-6) |
| 8bc4c70: tolerances widened for 7 enemies | balance gate | Reason sound, open-ended (P1-1) |
| Later: settings rows 12 → 13 | "c1" | Depends on P1-2 |

## 3. What I checked and found correct

- **Storage v4:**
  - `playerFireOpacity` is clamped to 0.5–1 and rounded to 0.01. A non-number logs an issue.
  - `displayScaleMode` `'sharp_fit'` → `'auto'` migrates exactly once and is keyed on `displayScaleModeRev`. An explicit `'integer'` is kept.
  - The value flows `gameController.ts:345` → `filters.ts` → `renderer.ts:5282,5483`.
  - SettingsPanel has `SCALING_CYCLE ['auto', 'sharp_fit', 'integer']` and the fire-opacity row.
  - `crtMode` was added safely.
- **v0.8 Phase 0 survived** in both 9dc6360 and `HEAD`:
  - The `auto` fit lives in `format.ts`.
  - Zero vertical chrome, the in-field `.fs-boss-strip` (absolute, top 0) and the idle strip returning `null`.
  - `FORBIDDEN_BULLET_BAND` 280–340 °. `chromaGate.ts` is unchanged since 0dc4339.
  - The bullet strobe/HC frames are in the Core manifest.
  - The pickup plate, group alpha, the additive emissive pass and `PLAYER_FIRE_CORE_MIN_ALPHA`.
- **v0.7 survived:** I found no line that v0.7 added to render, UI, app, platform or audio missing at `HEAD`, apart from the 8 renderer and 6 VFX lines above, each of which was deliberately merged with a flag gate. In particular:
  - Flag-off `drawHitboxes` (rings at `max(13, halfSpan+3)`, pips, dashed graze ring, brackets at r+4).
  - The `PROP_TAIL_JET_OFFSETS` per-plane offsets.
  - `muzzleNoseDyPx` sockets and the beam nose clip, which is equivalent to v0.7's.
  - `drawOverhaulPrimitives`, and `observePilotEdges`, kept alongside v0.8's `lastScrollPx`.
  - The Overhaul-bit routing that replaced hammers.
  - The planted-anchor skip in the ribbon stitcher, which mirrors `samplePlayerShots`.
- **The 9dc6360 conflict resolutions** in `atlas.ts`, `proceduralBakery.ts`, `palette.ts`, `livingWorld.ts`, `CombatFrame.tsx` and `arcade.css` match the notes.
- **Flag-off since 9dc6360:**
  - Every new renderer, VFX, banner and font path is gated: `isV8ArtEnabled()`, `this.v8Pack` (only loaded under the flag, `renderer.ts:1851`), or a gated spec getter (`c8Carrier.ts:388-396`).
  - The `arcadeBanners` refactor is equivalent.
  - Every selector in `v8cabinet.css` is scoped by `.fs-v8ui`.
  - With CRT off, the present-pass logic is identical.
- **Sim:** only R1 (dd5a620) touched `src/sim/**` and the hashed content. The golden hashes changed only there. f531385 merged cleanly.
- **`units.json`:** 13 keys added, none removed or changed. The jets ramps were only reformatted.
- **Boss overlay state:**
  - `BossOverlayState` carries the b7 fields (`partInfo`, `bossVx`), b8 (`partShutterOpen`), b9 (`y`, `partPose`) and b10 (`targetDx`, `targetDy`).
  - Each has a consumer: b7 c7/s4, b7 c7/s3, b8 c8/s3, b9 c9, b10 c10.
  - The `bossOverlayState` object in `renderer.ts:3779-3795` is complete.
  - The call sequence at `renderer.ts:3893-3902` is right: target, then `b7Boss.live = true`, then the b9 origin, then a single `collectBossOverlay(…, bx, by)`, then `live = false`.
  - The wreck calls pass `wy`.
- **`V8_UNIT_RIGS`:** 32 keys with no duplicates. `enemy_classic_heavy_tank` is b1's (`shadow [7, 9]`, alpha 0.9). The c-rail duplicate was removed in e7cc92f, and c-rail no longer ships the tank.
- **Stage registry and `stageTiles.test.ts`:** s1, s2, s3, s6 and s9 are complete, each with hashes, landmark ranges, `blitRow2x` and the sea-landmark exemptions. Each wave 3 merge equals its branch tip plus the earlier entries. The `lookAlikeOk`/`hazardYellowOk` exemptions were later removed because f3 fixed the art, which tightens the test.
- **Interim player mapping retired:** `v8PlayerId`, `V8_PLAYER` and `v8PlayerPlaneArt` have no code uses left, only comments (P2-7). The 527771a, b0b665c and b811ed7 conflicts are import unions. Neither side lost a line.
- **Commands:**
  - `pnpm check:boundaries`: 0 violations.
  - `pnpm typecheck`: clean, and `noUnusedLocals` is on, so no unused imports hide a dropped call.
  - `vitest` on `storageV4`, `v07LegacyFixtures`, `stageTiles`, `enemyHitGeometry`, `crtSettingRow` and `v07Catalog`: 281/281 passed.

## 4. What I could not check

- **No in-game capture.** The flag-off checks were done by reading code, not by comparing pixels in the browser.
- **The full vitest and Playwright suites were not re-run.** I relied on the i1 figures.
- **Not checked line by line:**
  - Auto-merged hunks in the 15 clean wave 4 merges, beyond the lost-line check and the shared-file reads above.
  - The bodies of the boss overlay modules.
  - Generated pack and tileset hashes.
- **Whether `enemy_boss_drone` alone causes the seed-777 slowdown** is a hypothesis, not tested.
- **A pre-existing issue, not caused by any merge:** `bossPartsScratch` is only refilled while the boss is live. During the wreck pass, `partAlive` and `partPose` read the last live frame's parts.
