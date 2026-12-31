# Platform, UI and audio

[Architecture index](../../ARCHITECTURE.md#topic-index)

## 5. Audio (`src/audio/`)

The [Core Refit arrangements](../../src/audio/refitScore.ts) loop two bars of selected voices from the incoming score. The controller starts its original intro once the next flight can advance. Classic uses Carrier Landing through the bay and [per-track gain](../../src/audio/tracks/classic/fallbackGain.ts) on synthesized fallback notes and noise only.

The controller sends the current wreck age alongside events, including silent ticks. Both the visual reactor and the last blast use age 68. The Core clear fanfare starts with the large banner at age 76. Hit-stop and pauses freeze that clock. Armor breaks resolve their sound and steam from the matching live socket. Repeated hits use independent histories per pilot.

Classic streaming uses an 88 MiB decoded PCM cache with up to three entries. Protect current playback first, then the short clear cue and the next stage. A live source and in-flight decodes can use additional memory. Current Overhaul events select distinct synth cues, subject to the shared two-per-100-ms effect budget. Kinetic Tempo cues are exempt and use a separate 50 ms cooldown per cue and pilot. The controller tags retreats only in the Core audio copy, keeping replay events and Classic music intact.

* `AudioEngine` consumes `SimEvent[]` and UI cues, unlocks on the first gesture, and drives a same-origin `AudioWorklet` 4-operator FM synth with PSG-style noise.
* [tracks/catalog.ts](../../src/audio/tracks/catalog.ts) defines the 18 Core and 8 Classic track IDs, including the Classic stage-clear cue and the shared Debrief theme, and maps sectors and bosses to tracks. [tracks/loader.ts](../../src/audio/tracks/loader.ts) loads each track definition on demand. `tracks/registry.ts` is the eager full table used by tests.
* SFX voice limits and retrigger cooldowns keep heavy danmaku clean; Carpet Run and Split Charges bombs keep the standard bomb cue.

### Classic soundtrack provenance

The eight Ogg Vorbis files in [public/audio/classic](../../public/audio/classic/) are from the 1990 *Fire Shark* Mega Drive / Genesis soundtrack. Commit `d4e824237` added the five stage themes and two endings. Commit `f7d9cd6d0` added the clear cue. The repository records no redistribution license for these recordings. Permission remains unverified.

The clear cue uses one of two identical channels, encoded at 44.1 kHz with `libvorbis -q:a 3`. Its 1,137,998 samples preserve the original loop points. [classicOst](../../tests/audio/classicOst.test.ts) checks the assets and FM/PSG headroom. [classicMix](../../tests/audio/classicMix.test.ts) checks fallback loudness parity.

---

## 6. Platform, Persistence & App Layer

### 6.1 Input & Loop

The 60 Hz loop polls input on every animation frame, even while paused. A pause paints one final scene. Resize, accessibility, diagnostics or renderer readiness changes call `invalidateRender` to coalesce redraws. A simulation step can pause the loop synchronously when a Refit opens. The pause drops elapsed wall time and any whole-step backlog. It keeps only the sub-step remainder of the last painted pose until resume.

In solo and online touch flight, Slim uses the full arena for steering on portrait screens up to a 2:3 width-to-height ratio. The top inset and instrument strip share space. The action buttons stay anchored above the bottom safe area. A resize observer measures their bounds in field coordinates. The controller checks both pilots, shots, beams and hazardous ground against those bounds to fade the overlays without changing touch ownership.

Slim projects the same 270×360 simulation onto a taller raster with 540 columns and up to 1440 rows. The renderer scales world positions, terrain and boss geometry together, then compensates individual aircraft and bullet sprites so they keep their proportions. This overrides integer fitting during Slim flight. Unfolding or rotating restores the standard presentation on the same canvas.

On touch, the stick origin follows the contact even when the indicator must stop at an edge. The optional `?touch=relative` pad hands the input poller a bounded direction reader. It is sampled once per local input tick, and only the existing eight-way input mask enters the simulation and replay.

`inputPoller.ts` produces per-pilot `u16` masks (8-way, `FIRE`, `FOCUS`, `BOMB`, `SWAP` bit 7 kept for compatibility, `ACTIVE` bit 8 driving whichever Active Module is equipped — Afterburner Thrusters, Phantom Echo, Stasis Field, or Hijack Tether, and `AUTOFIRE_TOGGLE` bit 9) from keyboard, touch and the Gamepad API. Pause is a host action outside the mask, so replays never record it; one keyboard for two players is refused. `loop.ts` runs the fixed 60 Hz accumulator and auto-pauses on tab blur.

### 6.2 Storage V4 (`platform/storageV4.ts`)

`src/platform/storageV4.ts` exposes the public API and owns IndexedDB and run leases. Behind it, `src/platform/storage/v4Codec.ts` handles schemas and codecs, and `src/platform/storage/v4TauriFile.ts` implements the desktop file store.

* **`PROFILE_DB_VERSION = 4`**, desktop envelope `FILE_STORE_FORMAT_VERSION_V4 = 4`.
* **`ProfileSaveV4`** (key `'profile_v4'`): `schemaVersion: 4`, `writerBuild`, `lastP1Weapon` / `lastP2Weapon`, `coopModeEnabled`, `lastCampaignMode`, `arcadePureDefault`, `reachedBossIds`, `clearedBossIds`, `clearedCampaignPlanes` (per-plane Threat 0), `maxThreatClearedByPlane`, `practiceSnapshots` (per plane, incl. weapon level), top-20 `highScores`, `bestSectorTicks`, `bestCampaignTicks`, `settledRunIds` (cap 64), `settings` (incl. v0.8 `playerFireOpacity` clamped `0.5–1.0` default `1.0`, `displayScaleMode` default `'auto'` with one-time `displayScaleModeRev = 1` migration from `'sharp_fit'`, and `crtMode` default `'off'`), `stats`. Boss Practice / Drop-In / Threat access is *derived* from it by `content/profileAccess.ts`.
* **`RunCheckpointV4`** (key `'run_checkpoint'`): owner/run ids, `simSchemaVersion: 10`, `contentHash`, `paidThroughSector`, mode, `nextSectorId: CampaignSectorId`, seed, `LaunchRunSpecV4`, world snapshot, input log, draft commands, reached/cleared bosses — full mid-campaign resume for Core and Classic, guarded on the web by a durable IndexedDB lease.
* **Legacy records** (`'squadron_save'`, `'squadron_save_backup_v1/v2'`) are kept untouched as read-only archives. A pure, self-contained extractor derives the first `'profile_v4'` from them (settings, plane mapping, boss progress, threat grandfathering) without importing any retired module; non-V4 checkpoints are discarded with a notice. Records from a newer build raise `NewerBuildDetectedError` and are never overwritten.
* **Write boundaries:** `saveProfile` overwrites the whole normalized profile. `commitProfileMutation` is the serialized read-modify-write path. `commitSectorCheckpoint` and its close-flush variant `saveCheckpointNow` claim the lease and store profile and checkpoint in one transaction. `commitSortieSettlement` settles a run in one transaction and is idempotent by run id.

The browser checks the run lease in the same transaction as a checkpoint write. Settlement tombstones the run. A stale tab receives `RunLeaseConflictError` and the controller stops retrying that run. This fencing protects persistent progress independently of online room membership.

### 6.3 App Layer
* `AppScreen = 'title' | 'combat'`. The title screen *is* the Flight Deck.
* `src/app/gameController.ts` connects the loop, sim, renderer, audio and storage. In `src/app/`, `launchSpec.ts` builds launch specs (including Doctrine Kits and practice snapshots) and checkpoints. `runSession.ts` holds the world and replay recorder for inputs, draft commands and periodic state hashes. `storageCoordinator.ts` queues profile writes, checkpoints and run settlements. `hudProjection.ts` builds the `HudSnapshot` published to `hudStore.ts`.
* `debugHost.ts` supplies the controller operations that `debugBridge.ts` exposes through `window.__FIRE_SHARKER__` for E2E and diagnostics (`getHud`, `getWorld`, `startSortie`, `startDirectCombat`, `dispatchDraftAction`, profile seed/export, replay verify, latency/coverage/render diagnostics). Production remote origins require `?debug=1` for writes. Dev builds and non-Tauri HTTP(S) loopback hosts allow writes by default.
* On WebGL context loss, `src/render/pipeline/presentation.ts` notifies `src/app/rendererHost.ts`, which holds play and starts a five-second restoration deadline. On restore, Pixi recovers textures and the presentation code rebinds render targets, invalidates terrain and requests a repaint. On timeout, the host remounts the renderer and prepares the sector again.

### 6.4 Online co-op

[`onlineRoom.ts`](../../src/platform/onlineRoom.ts) owns the client connection. The controller coordinates paired inputs, pauses, reconnection and refits. Both clients run the deterministic simulation. [`server/roomCore.mjs`](../../server/roomCore.mjs) implements the shared room protocol (including 120 s lone-host lobby grace). [`rooms.mjs`](../../server/rooms.mjs) serves WebSocket rooms for development, preview and the standalone Node entry [`start.mjs`](../../server/start.mjs) with per-IP socket/room caps and opt-in `TRUST_PROXY=1`. [`cloudflare/worker.mjs`](../../server/cloudflare/worker.mjs) adapts it to Durable Objects, saving structural room changes immediately while throttling steady-state input snapshots to a 2 s heartbeat and keeping one storage alarm at the next room or quota deadline.

---

## 7. UI Architecture (`src/ui/`)
* **Layout contract & unified pixel scale:** `1280×720`, zero scroll, all fonts `≥ 11 px` (`--t-micro: 11px` floor in `tokens.css`). Under the modular arcade-cabinet stylesheets (`styles/v8chrome.css` + `styles/v8deck.css` eager; `styles/v8combat.css` + `styles/refitBay.css` lazy in `ui-combat`, with `[data-cvd]` semantic tokens in `tokens.css`), every bezel plate, rivet, border, icon, and bitmap glyph shares **one integer pixel unit `--px`** (`2px` @ 720p/800p/900p, `3px` @ 1080p, `4px` @ 1440p) with zero mixed-density scaling, using bundled original bitmap fonts (`Sharker Pixel` 5×7 Regular/Heavy at `10/20 × --px`, `Sharker Pixel Compact` 4×5 at `8 × --px`; see [assets/ui/fonts/README.md](../../assets/ui/fonts/README.md)). Flight Deck frame `≤ 696 px` / rows `≤ 638 px`; 2P Refit Bay `≤ 572 px` in every step (`REFIT_LAYOUT_PX`).
* **Attract & Flight Deck** (`V8TitleStage.tsx`, `WeaponSelectOverlay.tsx`): full-viewport arcade Attract / `PRESS START` curtain with 4-layer 640×400 pixel hero art (`hero-sea`, `hero-coast`, `hero-smoke`, `hero-planes` + 3-frame `hero-flame`) and 234×66 swept-fin logo shown once per browser session (skipped under `navigator.webdriver`/jsdom unless `?attract=1`), followed by the Flight Deck (`top / mode / campaign / submode / deck / launch`) displaying ≥ 45% hero banner backdrop and 56×38 integer-scale 3/4 aircraft portraits. The compact touch deck and the Debrief use the 46×48 top-down plane sprites. Strip navigation uses `useFocusNav`, plane deck uses `useDualCursorNav` in 2P with clean handoff; READY-locked pilots never detach.
* **Refit Bay** (`DraftPickerOverlay.tsx` + pure `refitModel.ts`): stepper, overhaul / module / crate cards with 28×28 per-card icons and rank-delta bars, per-pilot reroll, inline 2×3 SWAP drawer with loss-first bay deltas, and benched badges. Asymmetric 2P navigation lives in `overlays/useCoopRefitNav.ts` and the pure `nav/refitPaneNav.ts` in the async `ui-combat` chunk. `nav/coopNav.ts` keeps `coopNavBindings` in the eager `ui` chunk for both the Flight Deck and Refit Bay.
* **HUD** (`hud/CombatFrame.tsx`, `hud/V8WingCabinet.tsx`), **Pause**, **Debrief**, **Options / Controls** (`settings/SettingsPanel.tsx`, 13 rows incl. `CRT FILTER`): read-only views of `HudSnapshot`; zero vertical chrome with slim in-field boss bar; decorative cabinet hardware (`V8WingCabinet.tsx`: tactical scope respecting reduced-motion, emblem plate, speaker grilles, avionics) fills spare wing space; P1 crimson / P2 cool cyan-steel accents; shared label helpers in `format.ts` (`sortieModeTag`, `stageWord`) and `buildModel.ts`.
* Retired meta vocabulary must not appear in rendered UI; `tests/ui/v07UiPolish.test.ts` scans every screen's markup and the stylesheets.
