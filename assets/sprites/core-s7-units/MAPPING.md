# `assets/sprites/core-s7-units/`: Core Sector 7 Volcanic Caldera Bespoke Enemy Pack (Nano Banana 3)

Bespoke 1× logical pixel-art enemy pack for Core Sector 7 ("Volcanic Caldera" — *Tectonic Breach*), generated from
Nano Banana 3 concept plates and deterministically snapped/palette-locked into committed 1× sources under `sources/nb3_*.png`.
Rebuild offline with `node tools/artgen/enemies/build_nb3_core_s7_units.mjs` (`--check` verifies byte-identical output).

## Pack Properties

- **Scale & Alpha:** `pixelScale: 1`, strict binary alpha (`0` semi-alpha pixels), zero baked ground shadows.
- **Palette Law:** Every sprite is locked to curated `<= 16`-color subsets of `assets/palettes/units.json` (max `14/16` colors across all 37 sprites), `0` forbidden magenta, `0` 4-connected orphans.
- **Lighting:** Unified NW 45° top-left key light with selective `#0b0d1a` lower-right shadow outline (`darkEdgeFrac >= 0.40`, `litDelta > 0.14` on live sprites).

## Sprite Inventory (37 Sprites)

| Sprite ID(s) | Size | Layer | Role / Mapping |
| --- | --- | --- | --- |
| `v8u_s7_caldera_phalanx`, `_open`, `_wreck` | `40×34` | `L2_GroundUnits` | Hex-tread basalt mech with curved hammered-brass prow shield (`replaces: enemy_caldera_phalanx`), unfolded molten dorsal heat vents (`_open`), charred wreck (`wreckOf: enemy_caldera_phalanx`). |
| `v8u_s7_slag_burrower`, `_emerge`, `_wreck` | `32×38` | `L2_GroundUnits` | Segmented bronze drill-worm with dorsal crucible hatch (`replaces: enemy_slag_burrower`), basalt-breach emergence frame (`_emerge`), charred wreck (`wreckOf: enemy_slag_burrower`). |
| `v8u_s7_cinder_kamikaze_b0` / `_bm1` / `_bp1`, `_d00..d15`, `_wreck` | `22×26` / `26×26` | `L3_AirUnits` | Needle-nose volcanic dart with ceramic burners: 3-bank frames (`b0/bm1/bp1`), full pre-lit 16-dir set (`dirSets` `replaces: enemy_cinder_kamikaze`, `d08` south), and charred wreck (`wreckOf: enemy_cinder_kamikaze`). |
| `v8u_s7_pyro_cluster_pod_0` / `_1`, `v8u_s7_pyro_bomblet`, `_wreck` | `28×28` / `12×12` | `L3_AirUnits` | Four-lobed copper-slate pressure sphere (2-frame molten pulse, `replaces: enemy_pyro_cluster_pod`), `12×12` spiked ember bomblet (`replaces: enemy_pyro_bomblet`), and charred wreck. |
| `v8u_s7_slag_valve`, `_open`, `_wreck` | `32×32` | `L2_GroundUnits` | Destructible octagonal basalt cooling valve / slag dam prop (`replaces: enemy_slag_valve`), ruptured magma surge vent (`_open`), and blasted crater wreck (`wreckOf: enemy_slag_valve`). |
| `v8u_s7_ignis_drill_head`, `_wreck` | `44×48` | `L2_GroundUnits` | Mid-boss **Obsidian Drill-Crawler ("Ignis Drill")** twin-auger armored drill head (`replaces: enemy_ignis_drill_head`) + charred wreck. |
| `v8u_s7_ignis_drill_seg`, `_wreck` | `36×34` | `L2_GroundUnits` | Mid-boss **Ignis Drill** articulated basalt body segment with dorsal brass pressure valve (`replaces: enemy_ignis_drill_seg`) + charred wreck. |
