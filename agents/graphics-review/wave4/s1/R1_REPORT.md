# v0.8 §8 Re-freeze R1 — sim report (wave 4, task s1)

Branch `v08/w4-sim-r1` (base `389c962`). Owner decisions **D5** (split hit radii) and **D6** (deterministic hit-stop).
Everything below is applied unconditionally in the sim, regardless of the `?v8art=1` render flag.

## 1. What changed

| # | Change | Where |
|---|---|---|
| 1 | **Split radii (D5).** `EnemySlot.radiusFx` is now the *shot-hit* radius, `max(hitboxRadiusFx, minDim × 42%)` from a generated integer table. A new `EnemySlot.bodyRadiusFx` keeps today's `hitboxRadiusFx` for every body-contact test (pilot ram, air-boss push-out, struck-part identity). The player hitbox is unchanged at 2 px. | `tools/simsize/enemyHitGeometry.mjs` → `src/content/enemyHitGeometry.ts` (generated, checked in) → merged into `ENEMIES` (`src/content/enemies.ts`); `timeline.ts` `initEnemyStats`, `boss.ts` adds, `combat.ts` contact sites |
| 2 | **Sprite-scaled spawn/despawn.** <br>**Spawn lead-in:** a spawn whose visible box (sprite + cast shadow) would pop in is dispatched L ticks early at `authored − L·d`, where d is its first-step displacement. It slides in from fully off-screen. At the authored tick its state is identical to a plain spawn: age, path, shutter, attacks and cull are frozen during the slide, and it is **intangible** (no shots, contact, bombs, homing/seeker locks, arcs, burn, napalm, radar-spire buff). L = 0 when not needed; L is capped at 240 and at `atTick` (or the scroll-map equivalent). <br>**Cull:** the cull margin is `max(40 px, visHalf + 2 px)` per axis, so a large unit leaves only when its whole box is off. | `src/sim/systems/spawnLeadIn.ts` (new), `timeline.ts` dispatch + `placeSpawnedEnemy`, `enemies.ts` passes 1/2 + `isEnemyOffscreen`, `combat.ts` / `weapons/shared.ts` / `weapons/flame.ts` intangibility guards |
| 3 | **Per-emitter origins** from the drawn turret sockets (`V8_UNIT_RIGS`). Volleys alternate between at most 2 muzzles (`emitterFlipMask`, one bit per attack index). Pattern, count, speed and timing are identical. A muzzle off the field falls back to the hull centre (Origin-Readability Law). Linked-turret mounts were moved onto the rig sockets too. | `EnemyAttackDef.emitters` (`types.ts`), `enemies.ts` `stepEnemyAttacks`, `enemies.ts` content, sector 1–6 + Classic 1–10 mounts |
| 4 | **Per-plane player bounds.** The clamp follows each plane's drawn hull (`hullHalfWFx` / `hullNoseFx` / `hullTailFx`) with ≤ 2 px overhang (`PLAYER_HULL_EDGE_OVERHANG_FX`), never looser than the v0.7 clamp. Muzzle **X** origins already matched the jets (sibling p1 audit, `cc8faea`). Muzzle **Y** was deliberately *not* moved: the renderer's beam nose-clip computes `originY − muzzleNoseDyPx`, so moving it in the sim would double-shift the drawn beam. | `weaponPlanes.ts`, `movement.ts` `resolvePlayerBounds`, `step.ts` |
| 5 | **Hit-stop (D6).** Heavy kill (`explosionSize: 'large'`) 2, boss part break (hardpoint or non-final core) 4, bomb detonation 4, boss death 8. Reuses `world.hitStopTicks` (the level-up freeze): longest wins (`maxInt`), it is unconditional in the sim, and no setting reads it. | `constants.ts`, `combat.ts` (bomb, part break ×2, heavy kill), `boss.ts` (defeat) |
| 6 | Core boss part offsets: **not changed** (as briefed). | — |

### 1.1 Player envelope

All values are in px. The v0.7 clamp was x 8–262, y 10–350.

| Plane | Hull source | Half-W / nose / tail | Clamp x | Clamp y |
|---|---|---|---|---|
| seeker | jets 29×29 | 15 / 12 / 17 | 13–257 | 10–345 |
| beam | jets 23×38 | 12 / 17 / 21 | 10–260 | 15–341 |
| spread | jets 37×26 | 19 / 12 / 14 | 17–253 | 10–348 |
| flamer | pilot-p `v8p_player_fighter` 36×32 | 18 / 16 / 16 | 16–254 | 14–346 |
| flame | **provisional** ~40×38 (v0.7 28×26 at the Fire Shark growth) | 20 / 18 / 20 | 18–252 | 16–342 |

### 1.2 Emitters and mounts (from the `V8_UNIT_RIGS` sockets; rig px → sim Fx, +y = screen down)

| Unit | Attack | Emitter(s) | Rig socket |
|---|---|---|---|
| Missile corvette | missile | (0, +11) | turretRing (0, 11) |
| Destroyer | attack 0 / attack 1 | (0, +29) / (0, −33) | turretRings (0, 29), (0, −33) |
| Sky frigate | radial | (0, +31) | turretRing (0, 31) |
| Sky frigate | heavy_rocket | (−10, −27) ↔ (+10, −27) | turretRings (±10, −27) |
| Heavy landship | linked mounts | (0, −15), (0, +11) — was −6 / +5 | linkedSockets |
| Heavy cruiser | linked mounts | (0, −47), (0, +41) — was −14.5 / +11 | linkedSockets |

`tests/content/enemyHitGeometry.test.ts` regex-parses `V8_UNIT_RIGS` and asserts that every emitter and every linked mount, across all Core sectors and Classic stages, sits on a rig socket.

**Missing socket data.** These multi-gun or large units still fire from the hull centre because their rig has no muzzle socket: super bomber, retrofit zeppelin, heavy gunship, glacier gunship, rail locomotive, heavy landship / heavy cruiser *hull* attacks (their turret pods are correct), boss drone (no v0.8 sprite). The patrol gunboat was skipped on purpose: it rotates, and emitters are screen-frame only.

## 2. Radius table (generated; `SHOT_HIT_FACTOR_BPS = 4_200`)

Body r is the unchanged `hitboxRadiusFx`, now used for contact only. Shot r is the D5 player-shot radius, which never goes below body r. A ×1.00 row means the authored hitbox was already at least 42% of the smaller dimension. Visible half W×H includes the cast shadow (air 22, 26; ground 8, 9) and drives the spawn lead-in and cull margins. `tools/simsize/enemyHitGeometry.mjs --check` passes, and the content test checks the table against `measureEnemyArt` (radius ±1 px, extents ±2 px) and the 40–45% band.

| Enemy | Sprite | Body r (px) | Shot r (px) | ×body | Min dim (px) | Vis half W×H (px) | Pack / size |
|---|---|---:|---:|---:|---:|---:|---|
| `enemy_aa_turret` | v8l_aa_base | 12.0 | 13.9 | 1.15 | 33.0 | 25.0×26.0 | s2-ground 33x34 ground |
| `enemy_aegis_ace` | v8s_aegis_ace_d08 | 11.0 | 11.0 | 1.00 | 23.0 | 36.0×40.0 | c-small 26x23 air |
| `enemy_bomb_depot` | v8l_bomb_depot | 14.0 | 16.4 | 1.17 | 39.0 | 30.0×29.0 | c-fort 41x39 ground |
| `enemy_boss_drone` | — | 8.0 | — | — | — | — | no v0.8 sprite |
| `enemy_carrier_ace` | v8s_carrier_ace_d08 | 10.0 | 11.3 | 1.13 | 27.0 | 36.0×40.0 | c-small 28x27 air |
| `enemy_citadel_flak_turret` | v8l_citadel_flak_base | 14.0 | 14.7 | 1.05 | 35.0 | 26.0×28.0 | c-fort 35x36 ground |
| `enemy_citadel_rail_drone` | v8l_citadel_rail_drone | 12.0 | 13.0 | 1.08 | 31.0 | 38.0×45.0 | c-rail 31x32 air |
| `enemy_classic_heavy_tank` | v8b_c1_hull | 18.0 | 32.3 | 1.80 | 77.0 | 47.0×54.0 | c1-boss 77x94 ground |
| `enemy_coastal_battery` | v8l_coastal_battery_base | 15.0 | 18.1 | 1.20 | 43.0 | 30.0×31.0 | c-fort 43x45 ground |
| `enemy_cryo_interceptor` | v8s_cryo_interceptor_d08 | 10.0 | 10.9 | 1.09 | 26.0 | 36.0×40.0 | c-small 26x26 air |
| `enemy_cryo_mine_drone` | v8s_cryo_mine_drone_0 | 13.0 | 13.0 | 1.00 | 20.0 | 32.0×36.0 | c-small 20x20 air |
| `enemy_desert_convoy` | v8l_convoy_truck_d08 | 16.0 | 16.0 | 1.00 | 27.0 | 32.0×33.0 | s2-ground 27x43 ground |
| `enemy_desert_shutter_bunker` | v8l_shutter_bunker_closed | 14.0 | 14.7 | 1.05 | 35.0 | 28.0×27.0 | s2-ground 39x35 ground |
| `enemy_destroyer` | v8l_destroyer_hull | 18.0 | 18.0 | 1.00 | 39.0 | 28.0×59.0 | s2-ground 39x98 ground |
| `enemy_destructible_bridge` | v8l_bridge | 18.0 | 21.4 | 1.19 | 51.0 | 34.0×42.0 | c-fort 51x65 ground |
| `enemy_destructible_hangar` | v8l_hangar | 18.0 | 19.3 | 1.07 | 46.0 | 36.0×33.0 | s2-ground 55x46 ground |
| `enemy_dune_skimmer` | v8s_dune_skimmer_d08 | 10.0 | 10.0 | 1.00 | 21.0 | 34.0×38.0 | s2-small 24x21 air |
| `enemy_flank_interceptor` | v8s_flank_interceptor_d08 | 9.0 | 10.1 | 1.12 | 24.0 | 36.0×40.0 | s2-small 28x24 air |
| `enemy_foundry_interceptor` | v8s_foundry_interceptor_d08 | 9.0 | 10.1 | 1.12 | 24.0 | 36.0×40.0 | c-small 28x24 air |
| `enemy_fuel_depot` | v8l_fuel_depot | 14.0 | 15.1 | 1.08 | 36.0 | 29.0×27.0 | s2-ground 41x36 ground |
| `enemy_glacier_gunship` | v8l_glacier_gunship_b0 | 18.0 | 20.2 | 1.12 | 48.0 | 50.0×49.0 | c-seaair 53x48 air |
| `enemy_gunboat` | v8l_patrol_gunboat_hull | 12.0 | 12.0 | 1.00 | 23.0 | 20.0×32.0 | s2-ground 23x44 ground |
| `enemy_heavy_crawler` | v8l_heavy_crawler_hull_d08 | 17.0 | 19.7 | 1.16 | 47.0 | 41.0×42.0 | c-rail 47x51 ground |
| `enemy_heavy_cruiser` | v8l_heavy_cruiser_hull | 22.0 | 23.9 | 1.09 | 57.0 | 37.0×81.0 | s2-ground 57x142 ground |
| `enemy_heavy_gunship` | v8l_heavy_gunship_b0 | 18.0 | 20.2 | 1.12 | 48.0 | 50.0×50.0 | s2-air 55x48 air |
| `enemy_heavy_landship` | v8l_heavy_landship_hull | 22.0 | 23.1 | 1.05 | 55.0 | 36.0×41.0 | s2-ground 55x64 ground |
| `enemy_heavy_tank` | v8l_heavy_tank_hull_d08 | 16.0 | 16.0 | 1.00 | 37.0 | 36.0×37.0 | s2-ground 37x44 ground |
| `enemy_heavy_turret` | v8l_heavy_landship_turret_d08 | 10.0 | 10.0 | 1.00 | 13.0 | 25.0×26.0 | s2-ground 13x23 ground |
| `enemy_infantry_squad` | v8s_infantry_0 | 10.0 | 10.0 | 1.00 | 6.0 | 11.0×13.0 | s2-small 6x8 ground |
| `enemy_light_tank` | v8l_light_tank_hull_d08 | 12.0 | 12.0 | 1.00 | 27.0 | 29.0×30.0 | s2-ground 27x31 ground |
| `enemy_mirage_ace` | v8s_mirage_ace_d08 | 11.0 | 11.0 | 1.00 | 25.0 | 36.0×40.0 | s2-small 28x25 air |
| `enemy_missile_corvette` | v8l_missile_corvette_hull | 14.0 | 14.7 | 1.05 | 35.0 | 40.0×51.0 | c-seaair 35x50 air |
| `enemy_radar_spire` | v8l_radar_spire | 14.0 | 14.7 | 1.05 | 35.0 | 26.0×32.0 | c-fort 35x50 ground |
| `enemy_rail_cannon_car` | v8l_rail_cannon_car | 14.0 | 14.7 | 1.05 | 35.0 | 26.0×37.0 | c-rail 35x59 ground |
| `enemy_rail_flak_car` | v8l_rail_flak_car | 14.0 | 14.0 | 1.00 | 29.0 | 23.0×36.0 | c-rail 29x53 ground |
| `enemy_rail_locomotive` | v8l_rail_locomotive | 16.0 | 16.0 | 1.00 | 29.0 | 23.0×53.0 | c-rail 29x71 ground |
| `enemy_red_blimp` | v8l_blimp_red_carrier | 20.0 | 20.0 | 1.00 | 43.0 | 44.0×55.0 | s2-air 43x54 air |
| `enemy_retrofit_zeppelin` | v8l_zeppelin_retrofit | 24.0 | 24.8 | 1.03 | 59.0 | 52.0×75.0 | s2-air 59x97 air |
| `enemy_rocket_battery` | v8l_rocket_battery_base | 15.0 | 15.0 | 1.00 | 35.0 | 26.0×28.0 | s2-ground 35x36 ground |
| `enemy_scout_fighter` | v8s_scout_fighter_d08 | 9.0 | 10.1 | 1.12 | 24.0 | 35.0×39.0 | s2-small 26x24 air |
| `enemy_sea_convoy` | v8l_sea_convoy_hull | 18.0 | 18.0 | 1.00 | 31.0 | 24.0×46.0 | c-seaair 31x75 ground |
| `enemy_shutter_bunker` | v8l_fort_bunker_closed | 14.0 | 15.5 | 1.11 | 37.0 | 29.0×28.0 | c-fort 41x37 ground |
| `enemy_sky_frigate` | v8l_sky_frigate_hull | 20.0 | 31.5 | 1.57 | 75.0 | 60.0×80.0 | c-seaair 75x110 air |
| `enemy_slag_minelayer` | v8l_slag_minelayer | 14.0 | 15.1 | 1.08 | 36.0 | 44.0×43.0 | c-seaair 43x36 air |
| `enemy_super_bomber` | v8l_super_bomber_b0 | 24.0 | 30.2 | 1.26 | 72.0 | 70.0×62.0 | s2-air 96x72 air |
| `enemy_supply_convoy_truck` | v8l_supply_truck_d08 | 16.0 | 16.0 | 1.00 | 27.0 | 34.0×35.0 | c-rail 27x47 ground |
| `enemy_torpedo_bomber` | v8l_torpedo_bomber_d08 | 13.0 | 14.7 | 1.13 | 35.0 | 44.0×48.0 | c-seaair 43x35 air |
| `enemy_turret_grid_node` | v8l_grid_node_base | 14.0 | 14.7 | 1.05 | 35.0 | 28.0×25.0 | c-fort 39x35 ground |

The mini-boss rule is unchanged: body = hitbox × 1.25. The shot radius is `max(shot, body)`.

## 3. Gate values, before → after

"Before" is base `389c962` with the old bot model. "After" is this branch with the final design and the updated bot model (§5). All runs are deterministic.

### 3.1 Live boss band (v07Balance 75 cells, `[900, 4_200]` t, 0 timeouts)

| | min | max | mean | timeouts |
|---|---:|---:|---:|---:|
| before | 928 | 4,010 | 1,972 | 0 |
| after | 941 | **4,189** | 1,994 | 0 |

Per-cell delta: mean +22.5 t, range −292 … +505. The tightest cell is `sec_2_azure_armada wpn_seeker`: 4,010 → 4,189, an engaged fight of 3,711 → 3,852 plus hit-stop. That leaves **11 t of headroom** under the 4,200 ceiling. It is in band, so no compensation was applied, but a future boss-geometry re-freeze must re-check it. The overhead identity now reads `bossTicks − fightTicks − bossHitStopTicks === 299`, using new `SectorRunTelemetry.bossHitStopTicks` telemetry, and every cell has ≥ 8 t of hit-stop.

### 3.2 Pre-boss dead air (pacingInvariants, mastered Lv 6, `< 11%` and streak `< 180` t)

| Cell | before % / streak | after % / streak |
|---|---|---|
| beam S1 | 7.9 / 58 | 6.7 / 50 |
| beam S2 | 9.1 / 65 | 7.8 / 66 |
| beam S3 | 6.7 / 76 | 5.9 / 78 |
| beam S4 | 7.1 / 81 | 6.2 / 63 |
| beam S5 | 5.9 / 89 | 5.6 / 83 |
| beam S6 | 5.3 / 84 | 5.8 / 111 |
| spread S1 | 8.6 / 43 | 6.9 / 45 |
| spread S2 | 6.7 / 49 | 5.4 / 51 |
| spread S3 | 5.5 / 79 | 5.3 / 67 |
| spread S4 | 4.9 / 86 | 3.2 / 72 |
| spread S5 | 5.9 / 88 | 5.0 / 72 |
| spread S6 | 5.3 / 81 | 5.8 / 123 |

An intermediate build failed this gate: beam S1 hit 12.6% while lead-in units could still be shot and bombed. Making lead-in units **intangible** was the compensation, and it is the principled one: a unit does not exist for gameplay before its authored tick. With it, the gate improves in 10 of 12 cells.

### 3.3 Full campaigns (baseline bot, seed 20260301, Core S1–S6 / Classic 1–10)

| Run | before | after | Δ clear | deaths | bombs | kills | shatters |
|---|---|---|---|---|---|---|---|
| core:wpn_spread | Victory 56,077 | Victory 56,577 | +500 (+0.9%) | 0 → 0 | 1 → 0 | 889 → 920 | 4 → 2 |
| core:wpn_flame | Victory 54,828 | Victory 55,736 | +908 (+1.7%) | 0 → 0 | 1 → 0 | 902 → 924 | 1 → 3 |
| core:wpn_beam | Victory 58,212 | Victory 58,996 | +784 (+1.3%) | 0 → 0 | 0 → 1 | 837 → 824 | 1 → 2 |
| core:wpn_seeker | Victory 68,014 | Victory 68,796 | +782 (+1.1%) | 1 → 0 | 0 → 0 | 524 → 500 | 4 → 3 |
| core:wpn_flamer | Victory 56,732 | Victory 57,084 | +352 (+0.6%) | 0 → 0 | 0 → 1 | 885 → 927 | 0 → 0 |
| classic:wpn_spread | Victory 57,674 | Victory 58,681 | +1,007 (+1.7%) | 0 → 0 | 0 → 0 | 1322 → 1326 | 0 → 0 |
| classic:wpn_flame | Victory 56,983 | Victory 57,609 | +626 (+1.1%) | 0 → 0 | 0 → 0 | 1318 → 1330 | 0 → 0 |
| classic:wpn_beam | Victory 59,122 | Victory 60,513 | +1,391 (+2.4%) | 0 → 0 | 0 → 0 | 1292 → 1297 | 1 → 1 |
| classic:wpn_seeker | Victory 63,541 | Victory 66,265 | +2,724 (+4.3%) | 0 → 0 | 0 → 0 | 1275 → 1255 | 2 → 0 |
| classic:wpn_flamer | Victory 59,490 | Victory 60,400 | +910 (+1.5%) | 0 → 0 | 1 → 0 | 1308 → 1343 | 1 → 0 |

Clear times rise by 0.6–4.3%, for three reasons:

- Hit-stop freezes count as ticks.
- Big units now stay alive until their whole box has left, so elastic transits that wait for an empty sky wait a little longer.
- Seeker locks no longer fire at units still sliding in.

Deaths did not rise: total 1 → 0.

### 3.4 Sector 1 timing gate (determinism, baseline `[9_600, 14_400]`, mastered `≤ 9_600`)

| Seed | baseline before → after | mastered before → after |
|---|---|---|
| 7 | 11,499 → 11,513 | 7,766 → 7,982 |
| 1 | 12,554 → 11,803 | 7,850 → 7,885 |
| 777 | 11,585 → 11,812 | 7,456 → 7,809 |

### 3.5 2P Lv 6 player-fire coverage (render v07Baselines, ceiling `< 48,600` px)

The ceiling still holds everywhere. Two exact pins moved by a few px because live S1 targets inside the 110-tick window changed:

| Row | base before → after | worst before → after |
|---|---|---|
| Fire Shark + Fire Shark | 27,302 → 27,331 | 27,924 → 27,940 |
| Bulwark + Fire Shark | 29,952 → 29,958 | 30,179 → 30,176 |

### 3.6 Re-frozen pins (once)

| Pin | before | after |
|---|---|---|
| `CONTENT_HASH` (`v07Freeze`) | 1_956_325_531 | **65_240_384** |
| `GOLDEN_SECTOR_HASHES` S1…S6 | 0c198e2f 5367650a 9c851409 31ddd679 46e83666 492c1e13 | dc206f5a 785d4c71 ba759b36 993cbc6d 3540a91e e99aac86 |
| `GOLDEN_CLASSIC_STAGE_HASHES` C1…C10 | a4b92ca2 25589f0b 717da9a5 5824c09f 1f8911d5 0ecac601 c8422eda 201f0005 156be4f1 6517a48b | 65daeddd 3b23c1ea f98eaee1 fc7f3d6d 0395afea 33eb9dc6 58c7d18e 04e1e812 9ef77738 c56fe128 |

The replay "fixtures" are generated from those seeds by `generateSectorGoldenReplayJson`; no fixture files are checked in. The e2e `v10-G1-Frozen` spec reads `GOLDEN_SECTOR_HASHES` live. `SIM_SCHEMA_VERSION` stays **6**: the five new `EnemySlot` fields are appended with defaults, and the schema-tail tests cover them.

## 4. Hit-stop notes and renderer guidance

| Trigger | Ticks |
|---|---|
| Heavy kill (`explosionSize: 'large'`) | 2 |
| Boss part break (hardpoint or non-final core) | 4 |
| Bomb detonation | 4 |
| Boss death | 8 |

- Hit-stops are not additive: the longest one wins.
- During a freeze, `stepWorld` decrements the counter, syncs `prevX/prevY` and advances `world.tick`. Nothing else runs: no input edges, timers or shots.
- Because the freeze is in the sim, it is part of every replay and hash. **Settings must not read it.**
- **Reduced-motion guidance for the renderer:** keep showing the frozen frame. The world really is paused, and `prevX/Y` are already synced, so interpolation does not jitter. Soften only the *decoration* that usually accompanies a freeze: shake, white flash and chromatic kick. Do not shorten or skip the freeze itself; the frame budget never changes.
- Tick-stamped windows such as the boss bomb cool-down (`lastBombDamageTick`, 240 t) count frozen ticks, because `world.tick` advances. In practice a 240 t window is ≤ 8 t shorter in live time. Tests that force a hand-off right after a kill or bomb now drain the freeze first.

## 5. Bot model and test adaptations

- **Campaign and S1 bots** (`campaignBots.ts`, `sector1Bots.ts`): danger prediction now uses the pilot's real per-plane clamp (`resolvePlayerBounds`) and the enemy **body** radius. Before this, the seeker campaign died 5× because the bot predicted positions the jet can no longer reach.
- New telemetry: `SectorRunTelemetry.bossHitStopTicks`.
- `toaplanEngine` keeps its engine-contract fixtures art-free (`CONTRACT_ENEMIES` strips `visHalf*`) so authored spawn and cull ticks stay pinned. It adds a new R1 block covering lead-in equivalence, cruiser cull margin and sky-frigate rocket alternation.
- **Hit-stop drains** were added where a test forces the next live tick right after a kill or bomb. The suites affected: refitBuildcraft, sectors2to4, coopContract, engineWave1, campaignClear, v06Balance.
- **Mini-boss banner tests** (`tests/app/gameController.test.ts`) now land on the lead-in dispatch tick through the newly exported `spawnLeadIn`.

## 6. Weakest points, honestly

1. **A circle cannot cover elongated hulls.** Shot r follows the *smaller* dimension, so the cruiser (57×142), destroyer (39×98) and locomotive (29×71) still let shots pass through their drawn bow and stern. A capsule or two-circle shape would fix this but was out of scope.
2. **Boss parts keep their shot radii**, because Core boss offsets were deliberately not touched. Hits on big boss art will still feel thin until the Phase 5 re-freeze.
3. **The flame plane's hull envelope is provisional** (~40×38 estimate) until its v0.8 sprite lands.
4. **Missing muzzle sockets** for the units listed in §1.2.
5. **The S2 seeker boss cell has 11 t of headroom** under the 4,200 ceiling.
6. **Lead-in is capped** at 240 t and at the segment-relative authored tick. An event authored in the first ticks of a segment can still pop in partially; the old 40 px clearance still applies there.
7. **Combat push-outs** (shatter, air-boss) still clamp to the global v0.7 bounds rather than the per-plane envelope. That difference is at most 10 px, and only on those rare paths.
8. **Bots treat lead-in units as threats** even though they are intangible. This is conservative and harmless, but noted.

## 7. Test status

`pnpm check:boundaries && pnpm typecheck && pnpm exec vitest run --maxWorkers=6` passes:

- boundaries: 0 violations
- typecheck: clean
- vitest: **96 files / 2,707 tests passed** (2,707 of 2,707, none skipped), 193.6 s

`node tools/simsize/enemyHitGeometry.mjs --check` reports the table as up to date.

The playwright e2e suite (`tests/e2e`) was not run. It reads `GOLDEN_SECTOR_HASHES` live.

## 8. Files

**Created:**

- `tools/simsize/enemyHitGeometry.mjs` (+ `.d.mts`)
- `src/content/enemyHitGeometry.ts` (generated)
- `src/sim/systems/spawnLeadIn.ts`
- `tests/content/enemyHitGeometry.test.ts`

**Edited:**

- **`src/sim`:** `constants`, `step`, `state/pools`, and `systems/{boss,combat,enemies,movement,timeline,weapons/shared,weapons/flame}`
- **`src/content`:** `enemies`, `types`, `weaponPlanes`, `sectors/sector1-6`, `classic/classicStages{1to5,6to10}`
- **`tests/sim`:** bots, toaplanEngine, pacingInvariants, refitBuildcraft, sectors2to4, coopContract, engineWave1, campaignClear, v06Balance, v07Balance, v07Freeze, determinism goldens
- **`tests/content`:** classic stage mount pins

**Outside the nominal scope:** `tests/render/v07Baselines.test.ts` (2 sim-derived exact pins + comment) and `tests/app/gameController.test.ts` (mini-boss dispatch tick). No render source, pack or `assets/sprites/packs.json` edits.
