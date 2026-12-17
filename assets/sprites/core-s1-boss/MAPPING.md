# `assets/sprites/core-s1-boss/`: Core Sector 1 boss `boss_s1_colossus` (v0.8 wave 4 k1, Track L)

A land battleship seen from above. A wide armoured hull rides on four separate track units and carries four
corner turrets around a raised core housing. It is painted dark gunmetal and red-oxide, with hazard striping and
lit bevels, so it does not read as olive against the green Emerald Foothills valley. It differs from the Classic
Stage 1 siege tank (one turret) and the Stage 2 gantry (crane). Built by `node tools/spritegen/buildCoreS1Boss.ts`
from `tools/spritegen/units/bossS1/`:

| Source | Contents |
|---|---|
| `hull.ts` | Track arms, lower hull, hazard dozer ram, red-oxide superstructure, side casemates, citadel, barbettes, core housing, stern engine block with stacks, starboard bridge and mast, port AA platform; sockets and rig constants. Also holds design B, used only for the studies. |
| `parts.ts` | Front turrets (triple guns and rocket box), rear turrets (twin heavy guns), turret wrecks, core housing (locked / bay / exposed), shutter leaves, AA mount, loose turret for the wreck |
| `detail.ts` | Riveted plate seams on the oxide decks and a light stipple on the gunmetal |
| `damage.ts` | Cumulative scar overlays and the broken wreck: split along a crack, bow slewed, tracks thrown or snapped, cab and stacks gone |
| `fx.ts` | Exhaust, smoke, soot, dust, fire, sparks, debris, scorch, lamps, glows |
| `lib.ts`, `ground.ts`, `studies.ts` | Materials (reusing the Classic boss geometry kit), the evidence backdrop, and the A/B silhouette studies |

Pack-wide properties:
- `pixelScale: 1`, key light top-left, hard cast shadows to the lower-right, selective `#0b0d1a` outline.
- Ramps from `assets/palettes/units.json`, with no new ramps: `crane_gunmetal`, `crane_plate`, `crane_oxide`,
  `dark_metal`, `marking_yellow`, `core_amber`, `livery_ivory`, `livery_red`. The FX also use `steel`,
  `desert_tan` and `concrete`.
- Hull, wreck and scar overlays use at most 32 colours, and the union of all machine sprites stays within 32. Every
  other sprite uses at most 16.
- Oblique lift: 0.45 screen px per model px of height, so the turret and core roofs land on their sim sockets.

Sim sockets (read-only, `src/content/bosses.ts`):
- core at (0,0);
- turrets fl (−24,14), fr (23,14), rl (−24,−16), rr (23,−16).

The visual extends well beyond the collision parts: the hull is 224×200 and the track units sit at (±92, 54/−40).
The test pins every socket against the sim definition.

## Legacy mapping (every `boss_s1_*` id)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_s1_hull` | `v8b_s1_hull` | 224×200. Everything except the tracks, turrets and core. |
| `boss_s1_hull_scar_1..3` | `v8b_s1_dmg_1..3` | Full-size overlays that hold only the changed pixels. The tiers are cumulative: shell holes, then scorched plate, then glowing pits. |
| `boss_s1_treads_0..3` | `v8b_s1_track_0..3` | 32×76 track units. The grousers shift 1 px per frame. The rig places one track at each of the four track positions as an animated layer under the hull. |
| `boss_s1_turret_fl` / `_fr` / `_rl` / `_rr` | `v8b_s1_t{fl,fr,rl,rr}_d00..d15` | `dirSets`, 16 directions each (d08 is south). Each turret traverses toward the player, and the renderer adds recoil. The front pair have triple guns and a rocket box. The rear pair have twin heavy guns: a cupola on rl, a rangefinder on rr. |
| `boss_s1_turret_wreck`, `_1` | `v8b_s1_turret_wreck_0`, `_1` | Burst gunhouses with bent barrels. |
| `boss_s1_core_locked` / `_bay` / `_exposed` | `v8b_s1_core_locked` / `_bay` / `_exposed` | The raised housing with a hazard collar. It shows four armoured petals with amber seams while sealed, then opens on an amber pit, then a white-hot reactor. |
| `boss_s1_shutter_left`, `_right` | `v8b_s1_shutter_l`, `_r` | Shutter leaves, 14×26, sliding apart over the core (`pocketHalfWPx` 12). |
| `boss_s1_hulk_split` | `v8b_s1_wreck` | 232×212. Split along a burning crack, bow slewed nose-down, front-port track thrown, rear-starboard belt snapped, cab, stacks and housing roof gone, every plate scorched. Drawn whole (`hulkWhole`). |

## Overlay-only sprites (`v8S1Overlay`, `src/render/bossVisualsCore/s1Colossus.ts`)

- **Ground shadow:** `v8b_s1_shadow`, the footprint of the hull and tracks drawn at (9,11). During the entrance it
  leads the hull by up to 34 px, so the shadow arrives first.
- **Dust:** `v8b_s1_dust_0..5` puffs at the south end of each track. They are heavier on entry and in a charge.
  `v8b_s1_bigdust_0..5` rings the hull when it dies, and `v8b_s1_scorch_0..1` marks the ground under the hulk.
- **Machinery:**
  - `v8b_s1_exhaust_*`, `soot_*` and `bigsoot_*` from the two stacks; bigsoot in a charge or from tier 2.
  - `v8b_s1_aa_d00..d15`, the port AA mount, which sweeps slowly and jams at tier 3.
- **Damage:**
  - fire and soot at the damage spots by tier;
  - destroyed turrets burn (fl, rr) or smoke (fr, rl);
  - `spark_*` and `debris_*` through the defeat sequence.
- **Lamps:**
  - red on the mast, amber blinkers on the bow;
  - headlights during the entrance;
  - alarm beacons once all four turrets are down.
- **Glows (additive):** `v8b_s1_glow_red|amber|lamp|core|head`. The core glows amber while any turret stands.

## W2A Boss Rig v2 parts (`pl_sources/`, `v8S1Overlay`)

Native 1× PixelLab (`/generate-image-v2`) sprites, curated by `tools/artgen/pixellab_w2a_boss_s1_s3.mjs`
(lane W2A). The committed 1× sources live in `pl_sources/<id>.png`: binary alpha, snapped to this pack's existing
machine palette, at most 16 colours, selective SE outline and zero orphans. The builder loads them deterministically
(`PL_PARTS`), and `apply_nb3_boss.mjs` then re-composites the untouched `nb3_sources/` overlays. Rebuild with
`node tools/artgen/pixellab_w2a_boss_s1_s3.mjs --build` and verify with `--check`. The overlay draws every part
unscaled (only rotation is allowed); no fractional `scaleX` / `scaleY` remains on these rig pieces.

| Sprite | Size, anchor | Use |
|---|---|---|
| `v8b_s1_plow_brass` | 48×26, (24,11) | FL brass dozer plow (blade faces south), mounted `PLOW_DY` = 14 px below the live rail offset of `turret_fl` so the blade clears the turret barrels; `over`, under the turret; flashes with the part. Replaces the scaled glow / lamp plow emulation. |
| `v8b_s1_plow_brass_wreck` | 48×26, (24,11) | FL plow wreck at `lastPartOffset` + `PLOW_DY` once the part is down (the turret wreck draws on top). |
| `v8b_s1_plow_ram` | 40×32, (20,13) | FR spiked steel ram plow (spearhead faces south), same rule with `PLOW_DY` = 30 px below `turret_fr`. |
| `v8b_s1_plow_ram_wreck` | 40×32, (20,13) | FR ram wreck at `lastPartOffset` + `PLOW_DY`. |
| `v8b_s1_tender` | 64×44, (32,22) | Body-1 ammo tender hull: art faces east (Angle1024 0), rotated to the body heading at `bodyPose(1)`, `under` with a `shadow` silhouette. Replaces the two 0.6×0.48 `track_*` frames. |
| `v8b_s1_tender_wreck` | 64×44, (32,22) | The tender (thrown track, burnt deck) once both tender parts (`turret_rl`, `turret_rr`) are down in Phase 2+. |

## Renderer contract

`BOSS_S1_VISUAL_SPEC` in `src/render/bossVisuals.ts` is `withCoreS1V8(legacy)`. With the flag off, every getter
returns the legacy data unchanged; in-game captures with the flag off are byte-identical to the build before this
pack.

With `?v8art=1`:
- The turrets aim (`aimsAtPlayer: true`).
- The rig has no hull-bound shadow pieces: the overlay draws the shadow.
- Track ruts are drawn at ±92.
- The lunge exhaust comes from the stacks.
- The hulk is drawn whole.
- The core light is amber.
