# `c-small` Sprite Pack Mapping (`assets/sprites/c-small/`) — Classic small air units (u4, Track S)

Hand-authored, palette-indexed 1× logical-pixel grids (`tools/pixelmask/c-small/*.pm`), compiled by
`node tools/pixelmask/compile-c-small.mjs`. Every entry has `pixelScale: 1`, an id prefixed `v8s_`, layer
`L3_AirUnits`, `silhouette: true` (air shadow + hit flash), and colours taken only from `assets/palettes/units.json`.
Loaded only with `?v8art=1` (listed in `assets/sprites/packs.json`).

## Authoring method

Each unit has flat-material **authoring masks** (`<base>_m00` nose up, `_m01` 22.5° CW, `_m02` 45° CW; tagged `mask`,
never packed). The masks were drafted from a planform description (`tools/pixelmask/c-small/drafts/<base>.mjs`,
rasterized with `tools/pixelmask/draft-masks.mjs`, 8×8 supersampled) and hand-corrected in their `overrides:` blocks.
The mine drone mask is hand-drawn. All 16 direction frames (including d00/d01/d02) re-light a mask with
`relight: aircraftTopLeft` (fixed top-left key light, selective `#0b0d1a` outline on the shadow side), so every heading is
lit the same way. Hand `patch:` polish sits on top of the relit frame where needed (carrier `d06` cowl).

| Frame | Source mask | Transform | | Frame | Source mask | Transform |
|---|---|---|---|---|---|---|
| d00 | m00 | none | | d08 | m00 | rot180 |
| d01 | m01 | none | | d09 | m01 | rot180 |
| d02 | m02 | none | | d10 | m02 | rot180 |
| d03 | m01 | antitranspose | | d11 | m01 | transpose |
| d04 | m00 | rot90cw | | d12 | m00 | rot270cw |
| d05 | m01 | rot90cw | | d13 | m01 | rot270cw |
| d06 | m02 | rot90cw | | d14 | m02 | rot270cw |
| d07 | m01 | flipY | | d15 | m01 | flipX |

Direction convention: same as `s2-small` (`d00` = nose up, clockwise in 22.5° steps, `d08` = heading down toward the
player). The loader's `v8DirIndex(16, rotation)` maps the legacy `faceVelocity` rotation onto it, and the legacy id
resolves to `d08` when the enemy is stationary.

## Roster

| Legacy `EnemyId` | Legacy atlas id (bakery) | `c-small` ids | Canvas / anchor | Wiring | Design |
|---|---|---|---|---|---|
| `enemy_carrier_ace` | `enemy_carrier_ace` (`bakery/enemiesS2S4.ts`) | `v8s_carrier_ace_d00..d15` | 28×28 / (14,14) | top-level `dirSets` (`replaces: enemy_carrier_ace`) | Navy carrier fighter (`ace_navy`): big radial cowl with yellow nose ring, inverted-gull "M" wing with a yellow band just inside the leading edge, yellow-tipped tailplane. |
| `enemy_aegis_ace` | `enemy_aegis_ace` (`bakery/enemiesS5S6.ts`) | `v8s_aegis_ace_d00..d15` | 28×28 / (14,14) | `dirSets` (`replaces: enemy_aegis_ace`) | Heater-shield flying wing flying point-first: obsidian field (`aegis_obsidian`), brass rim band, forward brass chevron and spine (`brass_bronze`), horned flat trailing edge. |
| `enemy_cryo_interceptor` | `enemy_cryo_interceptor` (`bakery/enemiesS5S6.ts`) | `v8s_cryo_interceptor_d00..d15` | 28×28 / (14,14) | `dirSets` (`replaces: enemy_cryo_interceptor`) | Forward-swept-wing arctic jet: ice-white (`cryo_ice`) with dark (`dark_metal`) anti-glare nose, wingtips, mid-span bands, tailplane tips and twin fins. |
| `enemy_foundry_interceptor` | `enemy_foundry_interceptor` (`bakery/enemiesS2S4.ts`) | `v8s_foundry_interceptor_d00..d15` | 28×28 / (14,14) | `dirSets` (`replaces: enemy_foundry_interceptor`) | Heavy twin-engine industrial fighter: rust wing, fuselage and H-tail (`rust`), steel engine cowls fore and exhaust fairings aft, steel nose and fins, yellow hazard tips. |
| `enemy_cryo_mine_drone` | `enemy_cryo_mine_drone` (`bakery/enemiesS5S6.ts`) | `v8s_cryo_mine_drone_0..3` | 20×20 / (10,10) | `_0` has `replaces: enemy_cryo_mine_drone`; the loop is driven by `V8_UNIT_RIGS.enemy_cryo_mine_drone.pulse` | Frost-white spiked mine (`cryo_ice` sphere, `crane_gunmetal` spikes) with a steel-ringed amber lamp (`core_amber`) pulsing dim → warm → flare → warm. |

Renderer notes:
- The four fighters are in `ROTATING_ENEMIES` (`renderer.ts`), so `placeDir` picks the pre-lit frame and draws it with
  `rotation = 0`. Their airborne shadow and hit flash use the frame's silhouette.
- The mine drone is not in `ROTATING_ENEMIES` (it never turns), so it gets a 4-frame pulse instead of direction frames.
  `V8_UNIT_RIGS.enemy_cryo_mine_drone = { pulse: { base: 'v8s_cryo_mine_drone_', count: 4, shift: 3 } }` and a 4-line hook
  in `drawEnemy` step `(tick >> 3) + uid` mod 4 (8 ticks per frame, staggered per drone). Without the hook the static
  frame `_0` still replaces the legacy sprite.
- **No wrecks:** none of these five has a legacy wreck. Air kills never spawn a husk (`livingWorld.ts` only spawns
  husks for ground kills), so the pack has no `wreckOf` entries.

## New palette ramps (`assets/palettes/units.json`, appended)

`ace_navy` (carrier), `aegis_obsidian` (aegis field), `cryo_ice` (4-step ice white). All other ramps used already existed
(`marking_yellow`, `glass`, `steel`, `brass_bronze`, `dark_metal`, `rust`, `crane_gunmetal`, `core_amber`). No pixel is
in the enemy-bullet band (hue 280–340 at S > 0.55, V > 0.55).

## q2 in-game pass (agents/graphics-review/wave3/q2/NOTES.md)

Judged in game with `?v8art=1` and against the new-style terrain palettes. Three new ramps (appended to
`assets/palettes/units.json`) replace the original body ramps; the masks are unchanged:
- carrier ace `ace_navy` → `ace_cobalt`: navy was blue-on-blue on the Stage 3/7/8 dark sea weave.
- aegis ace `aegis_obsidian` → `aegis_slate`: the obsidian field sank into the dark Stage 10 citadel ground.
- cryo interceptor `cryo_ice` → `cryo_frost` (one value step darker body, same white highlights): ice white vanished
  on the Stage 9 snow and ice; the mid-value body now reads on snow, ice and the dark fjord water. The mine drone keeps
  `cryo_ice` (its dark spikes and amber lamp carry it on snow).

## f1 pass (wave 4, review agents/graphics-review/wave3/n1/REVIEW.md; evidence agents/graphics-review/wave4/f1/)

Ids, canvases, anchors and frame counts unchanged. No new ramps.
- Cryo interceptor: dark dorsal spine (dark_metal) from canopy to tail and arctic-orange wing roots (`livery_orange`)
  added to the draft (`drafts/v8s_cryo_interceptor.mjs`, masks redrafted); chunkier tailplane tips. Reads on Stage 9 snow.
- Cryo mine drone: body recoloured to dark `crane_gunmetal` with steel spikes and frost tips; a cyan-white
  (`glass[3]`) specular crescent patch on every pulse frame. Was a frost-white sphere that vanished on snow.
- Carrier ace: pale accents for the dark sea: a `livery_ivory` canopy frame and wing roundels; the spinner and rear
  frame moved from steel to ivory to stay within 16 colours (the body lift itself was q2's `ace_cobalt`).
- Aegis ace: twin thruster notches (slate well + brass lip) in the trailing edge.
- Foundry interceptor: 1-px `#0b0d1a` crease where each forward cowl meets the wing on the 45° frames
  (post-relight patches in `_d02/_d06/_d10/_d14`).

## Rebuild

```sh
node tools/pixelmask/draft-masks.mjs tools/pixelmask/c-small/drafts/<base>.mjs   # only to redraft a mask grid
node tools/pixelmask/compile-c-small.mjs                                       # sheet.png + manifest.json + lint
node tools/pixelmask/render-c-small-sheets.mjs                                 # critique sheets -> agents/graphics-review/rollout/u4
```
Then update the `c-small` hashes in `tests/render/artBible.test.ts`.
