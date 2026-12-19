# Pre-Release Hardening & Polish Plan

- **Base branch / SHA:** `main` @ `f63a11004f9695c44e04a44ddca6ecfedcaaae1f`
- **Protocol:** [docs/wave-protocol.md](../wave-protocol.md)
- **Owner decisions confirmed 2026-12-19:**
  1. **D-043 & D-066:** Keep as-is (Classic semantic grids stay gameplay truth for release; keep `v01a` `p95 <= 2.0` frames gate strictly intact while eliminating multi-worker Playwright contention).
  2. **Threat-0 badges & Rail Feast + Split Charges:** Make Threat-0 badges strictly **per-plane** (via backward-compatible `clearedCampaignPlanes?: readonly WeaponId[]` on `ProfileSaveV4` while keeping `maxThreatClearedByPlane` clamped `0..5`). Scale Rail Feast fragment payout under Split Charges so two overclocked phase shifts equal 1 full bomb (2 half-charges).
  3. **Production debug bridge & sourcemaps:** Gate write/cheat methods on `window.__FIRE_SHARKER__` to `localhost`/`127.0.0.1`/`[::1]`/`DEV`/`?debug=1` (keeping E2E & `gfx:capture` 100% working while protecting remote public origins), and strip `*.map` from GitHub Pages deploy artifacts in `.github/workflows/pages.yml`.
- **Execution & Validation Model:**
  - Workers: `gpt-6.3-astra` (`reasoningEffort: "high"` / `"medium"`) in isolated worktrees (`isolation: "worktree"`) with strictly disjoint owned paths.
  - Phase-End Validation Committee (after EVERY major phase): **2× `claude-opus-5-5` (`effort: "xhigh"`) + 2× `gemini-helium` (`thought_level: "xhigh"`)** (updated from 3×+3× per owner confirmation).

---

## Major Phase 1 — Simulation, Boss Mechanics, Weapons/Overhauls, Modules & Online Co-op

**Shared-file / Integrator ownership:** `src/platform/storageV4.ts` (`clearedCampaignPlanes` persistence tie-in), `tests/sim/v07Freeze.test.ts` & `tests/sim/determinism.test.ts` (ONE coordinated `pnpm freeze:sim -- --write` by integrator after merging P1-A..P1-D).

| Worker | Model | Owned Paths (Disjoint) | Deliverables |
|---|---|---|---|
| **P1-A** | `gpt-6.3-astra` (high) | `src/sim/{step,replay}.ts`, `src/sim/math/fixed.ts`, `src/sim/state/{world,pools,events}.ts`, `src/sim/systems/{input,movement,combat,capacitor,economy,progression}.ts`, `tests/sim/{replay,survivalInvariants,coopContract,math,statePools,warheads,trophyBoons}.test.ts` | Clear dash on death/handoff; Ramming Prow hit-stop fix; buffered dash direction; boss armor snapshot before wingmen/friendly-fire beams; S8 held-mine loop `break` + claw penetration fix; Reactive Armor held-mine cut; S7 cluster bomblet shot-chain; victory crate banking when downed; Gold Rush deathbomb & Tractor Focus 1-tick fix; schema-9 `restoreValue` validation; JSON/FSHK replay parity & surplus-input rejection; `intSqrt` large operand; O(1) `allocEnemyBullet` high-water tracking; `grantFullBombFractionFragments` Split Charges helper; remove dead beacon level-down & duplicate `resetBossState`. |
| **P1-B** | `gpt-6.3-astra` (high) | `src/sim/systems/{boss,enemies,stageMechanics,timeline}.ts`, `src/content/bosses/coreS{3,9,10}.ts`, `src/content/sectors/sector{8,9,10}.ts`, `tests/sim/{bossRigV2,bossDismantle,stageMechanics,threatMechanics,pacingInvariants}.test.ts` | Unbound beam sweep fix (`ACE_CRESCENT` / `T4_ACE_CRESCENT_ECHO`); S3/S9/S10 shutter-vs-tether live firing fix; S9 D-088 `justMaterialized` i-frame exploit & dash sweep preservation; preserve linked turret mounts until Step 9 cascade on secondary kills; cancel hull beams during S6/S8 dives; S8 `grabOrdnance` double-cooldown fix; spawn lead-in off-by-one fix; S10 solo-survivor HP clamp; S10 `AFT_RAIL` min Y; S8 overlapping gusts; duplicate S9 `sniper_lock` cue; Rail Feast Split Charges scaling in `onPhaseEntered`; deduplicate `sector9`/`sector10` builders & `circleHitsBox`. |
| **P1-C** | `gpt-6.3-astra` (high) | `src/sim/systems/weapons.ts`, `src/sim/systems/weapons/{shared,spread,flame,flamer,beam,seeker}.ts`, `src/sim/systems/{actives,refitOffer,pilotStatsMut}.ts`, `src/content/{profileAccess,saveTypes,strings.en}.ts`, `src/content/overhauls/{beam,flamer}.ts`, `tests/sim/overhauls/*.test.ts`, `tests/sim/{refitOffer,refitModules,actives}.test.ts`, `tests/content/profileAccess.test.ts` | PD Drone held-mine exclusion; Designator Beacon `isWaspTarget()` guard (D-077); Lightning Rod boss-graze order; Harmonic Lock & Slag Anchor `enemyIntangible` guard; Solar Flare shutter/pierce blocking; Thermal Aegis Return-to-Sender orbiter reflection; White Heat secondary burning kills; Kinetic Fan 1-tick climb fix; co-op Flak slow-field fair sharing; autofire final-takeoff-tick lock; per-plane T0 badges (`clearedCampaignPlanes`); accurate copy in `beam.ts`, `flamer.ts`, `strings.en.ts`; deduplicate `tierTotalDmgSub`, `modulesByOrdinal`, `isWaspTarget`, remove dead helpers. |
| **P1-D** | `gpt-6.3-astra` (high) | `tests/e2e/{onlineCoop,v02}.spec.ts`, `playwright.config.ts`, `server/**`, `src/platform/onlineRoom.ts`, `src/ui/overlays/{OnlineLobby,CombatOverlays}.tsx`, `tests/platform/cloudflareRelay.test.ts` | Fix `onlineCoop.spec.ts` schedule-driven Refit expectations (S5×2, no S9) — P0 fix; idempotent Ready & immediate button disable (fix double-tap disconnect); clear/rebroadcast pause hold on `finished()` & reconnect retry + final hash payload; parameterize `v02` weapon cases & isolate Playwright timing contention (keeping `v01a` `<=2.0` gate); expose RTT/reconnect in `OnlineView`; gamepad nav in `OnlineLobby`; fix `cloudflareRelay.test.ts` expiry test; deduplicate origin parsing. |

**Phase 1 Integration & Verification:**
1. Merge P1-A..P1-D into `main` cleanly; wire `clearedCampaignPlanes` persistence in `src/platform/storageV4.ts` + tests.
2. Run `pnpm freeze:sim -- --write --reason "Pre-release Phase 1 sim bug fixes (S10 crescent sweep, S3/S9/S10 tethers, S9 D-088, dash/prow/overhaul/held-mine fixes)"`.
3. Run `pnpm verify:v1` + `onlineCoop.spec.ts` + `v01a.spec.ts` + `v02.spec.ts` + `sim:probe` (Core + Classic).
4. Convene **Committee #1** (`2× claude-opus-5-5 xhigh` + `2× gemini-helium xhigh`). Fix any P0/P1/P2 findings and re-verify before Phase 2.

---

## Major Phase 2 — Visuals, Rendering, Classic CVD (D-048), UI/Co-op/Mobile, Audio & Persistence

**Shared-file / Integrator ownership:** `src/render/renderer.ts` (owned exclusively by P2-A; P2-B owns `bossVisualsCore/`, `bossVisualsClassic/`, `livingWorld.ts`, `vfx.ts`, `moduleFx.ts`), `pnpm freeze:art` (run by integrator for Classic S5 landmark tent emblem update).

| Worker | Model | Owned Paths (Disjoint) | Deliverables |
|---|---|---|---|
| **P2-A** | `gpt-6.3-astra` (high) | `src/render/{renderer,v8LegacyAudit}.ts`, `src/render/shaders/crtPresentFilter.ts`, `src/render/sprites/{v8Packs,proceduralBakery}.ts`, `src/render/terrain/**`, `tests/render/{bulletContrast,seaLight,coreStageTiles,stageTiles,crtPresent,rendererFoundations,v8PackMapping}.test.ts` | Portrait resize `sceneRenderOpts` transform fix; `clearSectorSpritePools` clearing `moduleSpritePool`; WebGL context loss/restoration hooks; **Classic 5-mode CVD D-048 compliance** (`setVision` for C1 + Classic landmark substitutions + full 10-stage `bulletContrast.test.ts`); Cinder Kamikaze rotation; `cachedV8FxMeta` reuse; avoid redundant landmark `Assets.load`; reject unmapped sector fallback; Core landmark scroll pop & S8 rig building span clipping; bridge snap; S3 campaign casting wheel; Knife-Edge 8 px graze ring; Prism Lancer `bp2` pip; S8 state sprites; Kiln-Heart bullet slowdown render; CRT fractional scanlines; `v8LegacyAudit` `L1_GroundFX`; C4/C5/C7 arena transition smoothing. |
| **P2-B** | `gpt-6.3-astra` (high) | `src/render/bossVisualsCore/**`, `src/render/bossVisualsClassic/**`, `src/render/{livingWorld,vfx,v8BeamSeeker,v8OverhaulFx,moduleFx}.ts`, `src/render/overhauls/**`, `assets/sprites/classic_s5-landmarks/**`, `tools/artgen/stages/classic_s5_landmarks.mjs`, `tests/render/{bossRigCompositor,classicBossVisuals,livingWorld,v8Fx,v8FxBeamSeeker}.test.ts` | S10 shuttered broadside armored covers & bridge-HP scar tier; S1–S4 dormant-guard shutter fix; S3/S5 live-pose steam/cryo; S8 claw held-mine sync & eye glow offset; S2 closed-port muzzle suppression; C9 escort death rewind & scaled HP; C4/C5 wreck fire anchoring; C7 `Math.floor(a)%3` spark & wingmen glow; C3/C7/C8/C9 wreck fire fade; Phantom Echo Flamer nose-clip fix; Deathbomb double-FX fix; legacy 150t boss warning removal; accurate Split/Carpet/Reactive blast rings; Sovereign guard & Modules #18–#23 VFX; Volt Wasp missile launch visual clearance; **replace Classic S5 red-cross hospital tents with green medical crosses** (preserving palette & shadows); consolidate boss `h01`/`pushSprite` helpers. |
| **P2-C** | `gpt-6.3-astra` (high) | `src/ui/hud/**`, `src/ui/overlays/{WeaponSelectOverlay,DraftPickerOverlay,PauseOverlay,DebriefOverlay,OptionsOverlay,V8TitleStage,CoopInputWarning,refitModel}.*`, `src/ui/nav/**`, `src/ui/format.ts`, `src/ui/styles/**`, `src/platform/inputPoller.ts`, `src/app/touchZones.ts`, `tests/ui/**`, `tests/platform/inputPoller.test.ts` | Bind co-op Flight Deck strip to P1 sources; fix Refit Tab+Enter focus routing; validate checkpoint mode on Resume; fix mobile `BossStrip` clipping `CORE SEALED`/`SUBMERGED` (D-091); fix desktop co-op wing overflow for Split Charges + Active; fix Boss Practice horizontal nav & clamp PH3 to boss phase count; rename `AFTERBURNER` → `ACTIVE`; fix Classic Pause `STAGE`/Abort copy, warning caption overlap, lockout badge contrast (≥4.5:1), boss strip dark backing; fix Attract Xbox Start; fix post-blur keypress loss, SWAP `lostPads`, analog octants, Pause Fullscreen Enter, `PlaneCard` ARIA ID, `touchZones` S10 trench walls; add HUD Sovereign guard pips & Modules #18–#23 badges; deduplicate `previewPilotStats`. |
| **P2-D** | `gpt-6.3-astra` (high) | `src/app/{gameController,hudStore,debugBridge}.ts`, `src/platform/{storageV4,loop}.ts`, `src-tauri/**`, `tests/app/gameController.test.ts`, `tests/platform/{storageV4,loop,tauriBridge}.test.ts` | Fix `restartSortie` failed-settlement reward loss; `resumeCheckpoint`/`discardCheckpoint` `transitionSeq` race; atomic settlement + practice snapshot retry; durable multi-tab ownership fencing; Rust `is_valid_store` envelope validation before `.bak` promotion; transactional retirement of corrupt checkpoints; selective settings merge; IndexedDB first-transaction init fallback; preserve `sectorClears`/`maxMedalChain` across resume; Classic Practice par weapon levels & badge; `My Last Build` recording; validate co-op inputs on restart/resume; pass `localPilotMask` online; pass final hash on `finished()`; distinct Classic C2/C4/C7/C9 hardpoint labels & S3 escaped railgun state; preserve `loop.ts` alpha on pause; gate write methods on `window.__FIRE_SHARKER__` for remote public origins; cache `HudStore`/`bossHud`/latency sorting; clean Tauri online-room availability. |
| **P2-E** | `gpt-6.3-astra` (high) | `src/audio/**`, `tests/audio/**` | AudioWorklet failed-unlock retry & readiness gating; Core music pause/resume lookahead rewind; Boss tempo acceleration note generations; Stasis SFX throttle + voice-steal crossfade; S7 boss theme (`bgm_boss_act`); Classic Game Over FM one-shot parity; DC-blocker in `fmCore.ts`; distinct S7–S9 hazard warning SFX + Sovereign/Trophy/Modules #20–#23 cues; gentle pause music ducking; zero-alloc `fmWorklet.ts` `copyInto()`; clean unused `PSG_FLAME_LOW` & duplicated drum map. |

**Phase 2 Integration & Verification:**
1. Merge P2-A..P2-E into `main`; run `pnpm freeze:art` for `classic_s5-landmarks` if its sheet hash updated; verify `renderer.ts` C9/C10 16-dir boss turret traverse & `bossHud` / `contextlost` wiring between P2-A & P2-D.
2. Run `pnpm build`, fresh `gfx:capture` (Core, Classic, UI, Weapons), inspect rendered PNGs, run `pnpm verify:v1`, full Chromium E2E, and `CLASSIC_MIX_AUDIT=1`.
3. Convene **Committee #2** (`2× claude-opus-5-5 xhigh` + `2× gemini-helium xhigh`). Fix any findings and re-verify before Phase 3.

---

## Major Phase 3 — Build/Bundle Optimization, Tooling Hardening, Test Coverage & Docs Sync

| Worker | Model | Owned Paths (Disjoint) | Deliverables |
|---|---|---|---|
| **P3-A** | `gpt-6.3-astra` (medium) | `vite.config.ts`, `package.json`, `.github/workflows/pages.yml`, `scripts/**`, `tools/gfx/{metrics,capture,s2dEvidence}.mjs`, `tools/uiart/captureUi.mjs`, `tools/artgen/stages/classic_s5_kit.mjs`, `tests/tools/**` | Chunk-split / defer heavy startup modules so Vite emits zero >600 kB chunk warnings; strip `*.map` before Pages upload in `pages.yml`; harden `check-boundaries.mjs` (`Function`, `eval`, template/computed dynamic imports, computed worklet globals) + negative tests; fix `freeze.mjs art` for Core S7–S10 table pins; validate `balance-sweep.mjs` CLI args & share probe arg validation; separate pre-light vs rendered assertions in `metrics.mjs` with 4-decimal precision; remove hardcoded dev-home paths in `classic_s5_kit.mjs`; fix `captureUi.mjs` failure handling; remove obsolete `s2dEvidence.mjs`; align `package.json` `engines.node`. |
| **P3-B** | `gpt-6.3-astra` (medium) | `README.md`, `ARCHITECTURE.md`, `CORE_DESIGN.md`, `docs/{decisions,verification}.md`, `tests/e2e/v10.spec.ts`, `tests/sim/{bossBudgets,v06Balance,humanBalance}.test.ts`, `src/platform/storage.ts` | Bring all docs to 100% ground-truth parity (10 Core sectors, 5 acts, Schema 9, 6 bays, 17,500 rail, D-078 Shrike/Torch stats, 20 stages, 54 packs, 83 enemies, 18 Core tracks, per-plane T0 badges, T2 sweep); settle `D-043` & `D-066` (`verify` → `active`); extend `v10.spec.ts`, `bossBudgets.test.ts`, `v06Balance.test.ts` to all 10 Core sectors/bosses; fix vacuous `<= 100%` assertion in `humanBalance.test.ts`; remove unreferenced `src/platform/storage.ts` barrel if safe. |

**Phase 3 Integration & Final Sign-Off:**
1. Merge P3-A & P3-B into `main`.
2. Run full `pnpm verify:v1` + ALL 21 Chromium Playwright E2E specs + `CLASSIC_MIX_AUDIT=1` + 20-stage `tilegen --check` + `enemyHitGeometry --check` + `freeze:sim` + fresh visual capture verification.
3. Convene **Committee #3** (`2× claude-opus-5-5 xhigh` + `2× gemini-helium xhigh`) for final release sign-off!

---

## Integration Log

### Phase 1 (2026-12-19)
- **Base SHA:** `dc7104301bb6388b12767d1681cc31cb14e11a19`
- **Merged Workers (4/4 clean worktree merges, branches & worktrees cleaned):**
  - `P1-A` (`a8c534e5684df5dd5172be8d0649a3f607631adb`) — Sim Core, Combat, Survival, Economy & Replay
  - `P1-B` (`3a13763348252a1c0b15c4a54ad62e8855e49d72`) — Boss Rig v2, S10 Sweeps/Tethers & S9 Walls
  - `P1-C` (`95a3195d889564469ab8384c29aa9626d609ae0f`) — Weapons, Overhauls, Per-Plane T0 Badges & Copy
  - `P1-D` (`69a19affcdf3d171480050bd402fcd24da7d884b`) — Online Co-op P0 E2E, Netcode & Playwright Timing Isolation
- **Phase 1 Integration & Freeze Commit:** `00169af81a0cb5ab389c64234214570836362e30`
  - `CONTENT_HASH`: `723_778_459` -> `4_286_738_273` (`SIM_SCHEMA_VERSION = 9`, `REPLAY_FORMAT_VERSION = 4` preserved).
  - Integration fixes: wired `grantFullBombFractionFragments` in `boss.ts`, `clearedCampaignPlanes` in `storageV4.ts`, preserved piercing-kill penetration on held mines in `combat.ts`, updated Lancer mirror worst-build pin `22_279 -> 22_321` in `v07Baselines.test.ts`.
  - Verification on `00169af8`: `pnpm verify:v1` **EXIT 0** (194/194 Vitest files, 4,314/4,314 tests, build, `v01a` + `smoke`) and `onlineCoop` + `v01a` + `v02` + `v10` Playwright E2E **20/20 PASSED**.
- **Committee #1 (`2× Opus xhigh + 2× Helium xhigh`):**
  - Identified 2 P1 regressions + 4 P2/P3 follow-ups:
    1. **P1 (Opus):** S7 cluster bomblet shot-chain (`stepOrdnanceIntercepts`) called full `detonateOrdnanceBlast` and harmed nearby pilots (bypassing `sectorClearInvuln`). Fixed with `harmPilots = false` on shot-intercept chains + `sectorClearInvuln` guard + point-blank regression test.
    2. **P1 (Helium):** Legacy all-zero Threat-0 saves lost or shifted badges across losses, second-plane clears, merges, or corrupt non-array `clearedCampaignPlanes`. Fixed in `src/platform/storageV4.ts` via `legacyZeroThreatPlanesV4` + `issue(...)` validation + regression tests.
    3. **P2 (Helium):** Final-takeoff-tick `runwayLocked()` was bypassed in `flame.ts:419`, `flamer.ts:851`, `spread.ts:405`. Fixed by sharing `runwayLocked(world, tables)` across `weapons.ts` and all 3 overhaul steppers.
    4. **P2 (Opus):** `firefox`/`webkit` Playwright projects lacked `dependencies: ['chromium-timing']`. Fixed in `playwright.config.ts`.
    5. **P3 (Helium):** Finished online seats could be swept as expired disconnects in `server/roomCore.mjs`; `v07Freeze.test.ts` needed Phase 1 provenance comment. Fixed both.
    6. **P2/P3 routed to Phase 2 (`P2-D`, owning `src/app/gameController.ts`):** wire `this.online?.finished(world.tick, finalStateHash >>> 0)` at `gameController.ts:2032` and catch `encodeReplayJson` errors on >2h replays at `gameController.ts:2678`.
  - Verification of Committee #1 fixes: `check:boundaries`, `typecheck`, 12 targeted suites (523/523 tests), and `pnpm freeze:sim` (0 drift) all **EXIT 0**.

### Phase 2 (2026-12-19)
- **Base SHA:** `e3a6e4b2d2bab43dc2cdf6cf2f6637bae2270b29` (after Phase 1 Committee #1 commit `2f203a3c` + optional HUD contracts `e3a6e4b2`)
- **Merged Workers (5/5 zero-conflict merges, worktrees & branches cleaned):**
  - `P2-A` (`666194c6`) — Renderer Core, Portrait Resize, WebGL Context Loss, Classic 5-Mode CVD (37 swatch-mode pairs fixed, all Classic & Core sheets pass OKLab ΔE >= 12), Terrain & Boss Poses
  - `P2-B` (`4725b492`) — Core & Classic Boss Visuals (S10 shutter covers, C9 escort death rewind), VFX, Echo origin, Volt Wasp launch clearance, Sovereign/Module #18–#23 cues, Classic S5 hospital tents olive-green medical cross (`e0bbd1536d2996750f1c1ebdf3dfa28833d00e6c291d22d85036957af56efe7f`)
  - `P2-C` (`bc5c5815`) — Cabinet HUD, Mobile BossStrip status priority, Desktop co-op wing compactness, Co-op P1-only action strip, Refit Tab+Enter fix, Input/Touch & Accessibility
  - `P2-D` (`1d9c40b6`) — App Controller, Settlement/Resume/Discard Integrity, Durable Multi-Tab Fencing, Debug Write Gating (Owner Decision #3), Loop Pause Alpha, Rust `is_valid_store`
  - `P2-E` (`c6bf4af4`) — Audio Worklet Unlock Retry & Classic Fallback, Sequencer Blur Rebase & Note Generations, Stasis Throttle, Voice-Steal Crossfade, 5 Hz DC-Blocker, Zero-Alloc Worklet, Distinct Cues & Pause Ducking
- **Phase 2 Integration & Pin Commits:** `6ce23052` (S8 `partHoldingMine`, Classic S5 `stageTiles.test.ts` pin, Phase 2 audio hooks), `e81ffc10` (`airframes.test.ts` & `v07Baselines.test.ts` exact pins for Volt Wasp clearance & `torchGoutFrame`).
  - Verification on `e81ffc10`: 4,418/4,418 Vitest, `CLASSIC_MIX_AUDIT=1` 17/17, `pnpm build`, `test:smoke` 3/3, 13 Chromium E2E specs 52/52, Rust `cargo test` 9/9, `pnpm freeze:sim` 0 drift. Visually verified green hospital crosses, Volt Wasp fuselage clearance, S10 shutter covers, and dark-backed BossStrip.
- **Committee #2 (`2× Opus xhigh + 2× Helium xhigh` — 2 APPROVE, 2 REQUEST_CHANGES):**
  - Surfaced 1 blocker (`verifyLease` locking out healthy single tab after >60s sleep/background), 3 majors (Chromium aborting async `pagehide` lease release on reload/bfcache; rotating-hull S2 dead-part wrecks drifting ~57 px; S3 Foundry yard vista phase misalignment on non-768-multiple origins), plus 14 surgical minors.
- **Phase 2 Committee #2 Remediation (2/2 zero-conflict merges -> `172ef41c`):**
  - `P2-Rem-A` (`e046e6f6`) — Rotated boss-part wreck poses with captured `ang1024`, snapped S3 Foundry yard origin to global 768 px phase, skipped lost-context GPU warm-up hooks, removed projector closure alloc, closed S10 shutter 6 px gap, unified Volt Wasp launch lift helper, simplified Kraken typing & C9 scratch allocs, Classic S5 olive ramp, and added real Chromium `WEBGL_lose_context` E2E test in `tests/e2e/rendererRecovery.spec.ts`.
  - `P2-Rem-B` (`a0ae9cff`) — Fixed `verifyLease` same-tab sleep/visibility renewal, `sessionStorage` + `navigator.locks` reload/bfcache recovery, synchronous pending lease rollback, lease-conflict Resume/Discard refresh, full debrief rebuild on settlement retry, WebGL context-loss HUD notice + `online.hold(lost)` + 5s auto-recreate fallback, consistent packaged Tauri debug-write policy + `?weaponLevel=` gating, accurate `sys_hull_breakaway` (`breakawayTicks`) & `sys_warhead_reserve_pump` HUD gating, and 3-attempt AudioWorklet retry backoff cap.

### Phase 3 (2026-12-19)
- **Base SHA:** `427b4e39778de86e5ce910b1ad8f932f047d2417`
- **Merged Workers (2/2 zero-conflict merges -> `c24fe027`, worktrees & branches cleaned):**
  - `P3-A` (`7477f8b1`) — Split Vite chunks (ZERO `> 600 kB` warnings; entry `843.54 kB -> 189.51 kB`, max chunk `595.54 kB`), recursive `*.map` removal in `.github/workflows/pages.yml`, aligned `engines.node` & added `verify:release` (preserving `verify:v1`), hardened `check-boundaries.mjs` + negative tests (`tests/tools/checkBoundaries.test.ts`), fixed `freeze.mjs art` Core S7–S10 pins, unified probe CLI validation (`scripts/probe-options.mjs`), added explicit `--lit` mode & 4-decimal failures in `tools/gfx/metrics.mjs`, fixed `captureUi.mjs` failure exits, removed personal scratch path in `classic_s5_kit.mjs` & deleted obsolete `tools/gfx/s2dEvidence.mjs`.
  - `P3-B` (`fe0d0506`) — Synced `README.md`, `ARCHITECTURE.md`, `CORE_DESIGN.md`, `docs/verification.md`, and `docs/decisions.md` to 100% ground truth (20 stages, 19 end bosses, 83 enemies, 54 sprite packs, 18 Core + 8 Classic tracks, settled D-043 & D-066 to `active`, recorded D-093–D-095); expanded `v10.spec.ts`, `bossBudgets.test.ts`, and `v06Balance.test.ts` to all 10 Core sectors; replaced vacuous `humanBalance.test.ts` check with 57/60 fleet floor (60/60 measured); deleted dead `src/platform/storage.ts`.
