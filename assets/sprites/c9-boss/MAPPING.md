# `assets/sprites/c9-boss/`: Classic Stage 9 boss `boss_c9_hovercraft_trio` (v0.8 b9, Track L)

Three heavy arctic assault hovercraft of one family, seen from above and gliding north over the glacier (bow up), so
their snow plume trails toward the player. Each has a dark navy hull on a black rubber skirt with a bright steel rim,
twin thrust fans in steel-lipped shrouds at the stern, missile racks, and signal-colour bands that name the craft:
- the **command craft** is red;
- the **port escort** is amber;
- the **starboard escort** is green.

Built by `node tools/spritegen/buildC9Boss.ts`, then `node tools/artgen/bosses/apply_nb3_boss.mjs c9-boss` (mandatory: a
plain build drops the `nb3_sources/` art), from `tools/spritegen/units/bossC9/`:

| Source | Contents |
|---|---|
| `craft.ts` | Command and escort geometry (plus the rejected variant B), sim sockets, fan and turret positions |
| `parts.ts` | Deck guns, escort turrets, fan rotors, core and shutters, gun wrecks |
| `damage.ts` | Damage overlays (holes, scorch, torn skirt) and the crash wrecks |
| `fx.ts` | Shadows, cushion ring, skirt ripple, snow puffs, fire, smoke, crash burst, crash scar, lamps, glows |
| `lib.ts`, `snow.ts` | Shared helpers, and the evidence snowfield built from the `classic_s9` kit |

Pack-wide properties:
- Every sprite uses `pixelScale: 1`, a key light from the top-left, hard cast shadows to the lower-right and a selective `#0b0d1a` outline.
- Rendered with an oblique lift of 0.4, so roofs land on their sim sockets.
- Colour ramps come from `assets/palettes/units.json`: `navy_hull`, `dark_metal`, `naval_steel`, `glass`, `marking_yellow`, `core_amber`, `livery_red`, `scout_amber`, `pickup_emerald`, `cryo_ice`, `livery_ivory`. No new ramps.
- Each craft (hull plus its damage overlays) uses at most 32 colours. Parts use at most 16. All pixels are opaque.

Sim sockets (read-only, `src/content/classic/bosses/c9HovercraftTrio.ts`):
- core (0,6) r16
- deck guns (±22,-30)
- escorts (±72,14) r22. These are live parts that glide on raised-cosine arcs, and each escort sprite is centred on its own part.

The test pins all of these against the sim and the generator.

## Legacy mapping (all 18 `CLASSIC_C9_BOSS_SPRITE_IDS`)

| Legacy sprite | Pack sprite | Notes |
|---|---|---|
| `boss_c9_hull` | `v8b_c9_hull` | 112×146. The command craft. |
| `boss_c9_hull_scar_1..3` | `v8b_c9_dmg_1..3` | Full-size overlays holding only the changed pixels; tiers are cumulative. Tier 1 adds holes, tier 2 tears the skirt, tier 3 adds glowing pits. |
| `boss_c9_wake_0`, `_1` | `v8b_c9_cushion_cmd_0`, `_1` | The air-cushion snow ring. The overlay animates `_0..3`, and the rig drops the legacy wake layers. |
| `boss_c9_escort_l` / `_r` | `v8b_c9_escort_a` / `_g` | 76×100. Amber port and green starboard escort, sharing one silhouette. |
| `boss_c9_gun_l`, `_r` | `v8b_c9_gun_d00..d15` | Twin-needle deck gun in one 16-direction set (`dirSets`: d00 north, clockwise, d08 south). |
| `boss_c9_turret_wreck`, `_1` | `v8b_c9_gun_wreck_0`, `_1` | The dome blown off, a glowing pit and bent barrel stubs. |
| `boss_c9_core_locked` / `_bay` / `_exposed` | `v8b_c9_core_locked` / `_bay` / `_exposed` | Iris leaves over a glowing furnace, then an open turbine intake. Amber, never aqua. |
| `boss_c9_shutter_left`, `_right` | `v8b_c9_shutter_l`, `_r` | Sliding armoured leaves. |
| `boss_c9_hulk_split` | `v8b_c9_wreck` | 130×160 crash wreck: skirt splayed, deck buckled, the port fan shroud torn off and lying beside it. Drawn whole (`hulkWhole`). |

## Overlay-only sprites

These are drawn by `v8C9Overlay` in `src/render/bossVisualsClassic/c9HovercraftTrio.ts`:
- **Hover:**
  - `v8b_c9_shadow_cmd` and `shadow_esc`: clean solid dark-navy silhouettes (no checkerboard stipple) drawn with smooth runtime alpha (`0.38` live, `0.34` wreck), bobbing ±1 px.
  - `cushion_esc_0..3`
  - `ripple_cmd_0..3` and `ripple_esc_0..3`: skirt ripple.
  - `snow_0..5`: blown-snow plume puffs.
- **Machinery:**
  - `fan_0..5` and `efan_0..5`: fan rotors, re-rendered over the hull's own shroud.
  - `fan_dead` and `efan_dead`: stopped, bent fans.
  - `eturret_{a,g}_d00..d15`: escort turret traverse.
  - `lamp_{red,white,amber,green}` and `lamp_off`
- **Damage and deaths:**
  - `edmg_{a,g}_1..3`: escort damage by escort HP.
  - `spin_{a,g}_r00..r15`: 16 hull headings for the spin-out.
  - `ewreck_a` and `ewreck_g`
  - `crash_0..5`
  - `scar_cmd` and `scar_esc`: the scorched, cracked crash scar on the ice.
  - `fire_0..3`, `bigfire_0..3`, `smoke_0..5`, `soot_0..5`, `bigsoot_0..5`, `spark_0..2`
- **Glows (additive):** `glow_amber`, `glow_core`, `glow_red`, `glow_lamp`

## Renderer contract

- **`overlay` hook** (layers `shadow | under | over | top`).
- **b9 additions to `BossOverlayState`** (both optional): `y` (boss y) and `partPose(partId, out)` (a live part's offset and HP).
  - The renderer fills them from its existing per-frame part index.
  - The overlay uses them to put shadows, plume, fans, turrets and damage on the gliding escorts.
  - It remembers where each escort went down, so the wreck stays fixed on the scrolling glacier (1 px per tick).
- **`hulkWhole`** is true behind the flag, so the crash wreck is drawn unsplit and the overlay keeps burning through the hulk pass.
- **Renderer shadows:** the rig sets `shadowParts` to `[]`, because the overlay draws all the shadows.
