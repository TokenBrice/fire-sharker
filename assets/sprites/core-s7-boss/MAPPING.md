# `assets/sprites/core-s7-boss/`: Core Sector 7 Boss — OBSIDIAN OUROBOROS (Nano Banana 3)

**S-7 OBSIDIAN OUROBOROS** (Volcanic Caldera — *Caldera Drill-Wyrm*, Core V2 Overhaul `D-081`): an articulated volcanic drill-wyrm
comprising a `76×84` armored molten drill-head (closed prow + gaping furnace maw + surgical NB3 diff-scar tiers `dmg_1..3` + skull wreck),
16-direction pre-lit `48×44` articulated basalt-and-copper vertebra segments (`seg_armor`, `seg_vent_warn`, `seg_vent_open`, `seg_wreck`)
that preserve NW 45° key lighting as the wyrm coils, a `38×56` volcanic mortar tail stinger (`tail_stinger` + `_wreck`), and volcanic
breach/fire/smoke/soot/fissure VFX.

Built offline and deterministically by `node tools/spritegen/buildCoreS7Boss.ts` (`--check` verifies the committed sheet
and manifest; `--ingest` re-snaps gitignored raw NB3 plates into committed 1× PNGs under `nb3_sources/`). The builder
packs `nb3_sources/` itself, so it needs no separate `apply_nb3_boss.mjs` step.

| Source | Contents |
| --- | --- |
| `tools/spritegen/units/bossS7/ouroboros.ts` | Nano Banana 3 Obsidian Ouroboros ingestor, strict 16-color S7 volcanic palette lock, surgical diff-scar tiers (`dmg_1..3`), 16-dir pre-lit segment sets, `lava_breach_0..3` & 6-frame `fire_4..5` VFX. |
| `assets/sprites/core-s7-boss/nb3_sources/` | 72 committed 1× palette-locked PNG sources (`wyrm_head_*`, `seg_*_d00..d15`, `tail_stinger*`). |
| `tools/spritegen/units/bossS7/{damage,metalwork}.ts` | Code-painted volcanic FX (smoke, soot, fire, scorch, debris, sparks, glows, lamps, heat). |

## Pack-Wide Properties

- **Sheet Size:** `1024×329` (`129` sprites), `pixelScale: 1`, `L2_GroundUnits`.
- **Palette Law:** Combined machine palette `21` unique colors (`<= 32` cap), strictly inside `assets/palettes/units.json` (`crane_oxide`, `foundry_iron`, `crane_gunmetal`, `crane_plate`, `brass_bronze`, `citadel_iron`, `core_amber`, `#0b0d1a`). Every Obsidian Ouroboros sprite uses `<= 16` colors, `0` semi-alpha, `0` forbidden magenta, and `0` 4-connected orphans.
- **Lighting:** Unified NW 45° key light with selective `#0b0d1a` SE shadow outline across all 16 segment directions.

## Obsidian Ouroboros Sprites (articulated plates & VFX)

| Sprite(s) | Size | Role | Notes |
| --- | --- | --- | --- |
| `v8b_s7_wyrm_head_closed`, `v8b_s7_wyrm_head_maw` | `76×84` | Drill-wyrm head | Clamped conical rotary drill prow (`closed`) & splayed gaping furnace maw (`maw`), `silhouette: true`. |
| `v8b_s7_wyrm_head_dmg_1..3` | `76×84` | NB3 diff-scar overlays | Cumulative surgical battle-damage overlays (`283`, `529`, `659` px), `0` orphans, `silhouette: false`. |
| `v8b_s7_wyrm_head_wreck` | `76×84` | Destroyed drill-head hulk | Shattered soot-blackened skull hulk with hollowed interior, `silhouette: true`. |
| `v8b_s7_seg_armor_d00..d15` | `48×44` | Armored vertebra (16-dir) | `dirSets` replaces `v8b_s7_seg_armor` (`d08` south), pre-lit NW shading at all 16 headings. |
| `v8b_s7_seg_vent_warn_d00..d15` | `48×44` | Vent warning vertebra (16-dir) | `dirSets` replaces `v8b_s7_seg_vent_warn`, dorsal louvers cracking with amber glow. |
| `v8b_s7_seg_vent_open_d00..d15` | `48×44` | Open furnace vertebra (16-dir) | `dirSets` replaces `v8b_s7_seg_vent_open`, blazing molten dorsal vent core. |
| `v8b_s7_seg_wreck_d00..d15` | `48×44` | Severed vertebra wreck (16-dir) | `dirSets` replaces `v8b_s7_seg_wreck`, blackened hollow basalt ring. |
| `v8b_s7_tail_stinger`, `v8b_s7_tail_stinger_wreck` | `38×56` | Volcanic mortar tail | Tapered armored stinger nozzle with copper stabilizer fins + charred wreck, `silhouette: true`. |
| `v8b_s7_lava_breach_0..3` | `48×48` | Phase-2 breach eruption VFX | 4-frame expanding molten caldera ring & basalt shard ejecta (`0` orphans). |
| `v8b_s7_fire_0..5`, `smoke_0..5`, `soot_0..5`, `fissure_0..2` | varies | Living-rig FX | 6-frame `fire`, `smoke`, `soot`, `bigsoot` and `ash`, 4-frame `blaze`, 3-frame `fissure`, plus `scorch`, `debris`, `spark`, `ember`, `heat`, `glow_*` and `lamp_*`. |

## Pruned legacy sprites

The Behemoth hull, turret, kiln, core, tread and wreck plates are no longer in the sheet. The rig in
`src/render/bossVisualsCore/s7MagmaBehemoth.ts` draws only the sprites above.
