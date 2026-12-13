# `assets/sprites/core-s8-boss/`: Core Sector 8 Boss — **TEMPEST MAW** (NB3 + Track L)

**S-8 TEMPEST MAW** (Tempest Trench): an abyssal biomechanical mechanical kraken — ZERO catamaran box — featuring
an armored iron-navy and brass mantle (`128×120`) with a shuttered glowing cyan eye-lens (`eye_closed`/`eye_open`),
4-frame dorsal Tesla crown arcs (`tesla_crown_0..3`), NB3 diff-scar battle damage (`dmg_1..3`), split breakup wreck
& detached chunks, and articulated components for 6 `arc_limb` tentacle arms (16-dir pre-lit links, knuckles, lasher
blades, open/closed mine-grapplers, maelstrom siphons, and sparking severed stumps).

- **Builder:** `node tools/spritegen/buildCoreS8Boss.ts` (`--check` verifies offline determinism)
- **Sheet:** `sheet.png` (`83` sprites, `<= 1024×1024`, `pixelScale: 1`, `0` orphans, `0` semi-alpha, `0` forbidden magenta)
- **SHA-256:** `47da1d6ae4b6cb59c99d94458c12cf36dd248f8ef6ad429e3247992b4b66c900`
- **Dossier:** `assets/ui/bosses/dossier_boss_s8_storm_kraken.png` (`64×40`, S1–S6 radar scope + red L-brackets, `<= 16` colors)

## Pack Sprites

| Sprite(s) | Size | Role |
| --- | --- | --- |
| `v8b_s8_kraken_mantle`, `v8b_s8_shadow` | `128×120` | Armored abyssal biomechanical kraken mantle & sea shadow |
| `v8b_s8_eye_closed`, `v8b_s8_eye_open` | `36×36` | Shuttered armored iris & open glowing electric-cyan eye-lens |
| `v8b_s8_tesla_crown_0..3` | `84×32` | 4-frame crackling Tesla arcs across dorsal brass prongs |
| `v8b_s8_dmg_1..3` | `128×120` | Progressive NB3 diff-scar battle damage overlays |
| `v8b_s8_wreck`, `v8b_s8_piece_mantle_l/r`, `v8b_s8_piece_crown` | `144×136` / chunks | Split kraken mantle wreck + 3 detached breakup chunks |
| `v8b_s8_tentacle_base`, `v8b_s8_tentacle_knuckle`, `v8b_s8_stump_wreck` | `32×32`, `26×26`, `28×28` | Tentacle shoulder sockets, armored knuckles, severed sparking stumps |
| `v8b_s8_tentacle_link_d00..d15` | `24×24` | 16-dir pre-lit NW-shaded articulated tentacle links (`dirSets`) |
| `v8b_s8_claw_lasher`, `_grappler_open/_closed`, `_siphon` | `30×34`, `32×36`, `28×32` | Specialized claws for Lasher, Mine-Grappler, and Maelstrom Siphon arms |
| `v8b_s8_surge_foam_0..3`, `sonar_ring_0..2`, `storm_arc_0..3` | `96×44`, `48×48`, `96×20` | Breach foam, Phase 2 sonar ping rings, storm lightning arcs |
| `v8b_s8_smoke_0..5`, `soot_0..5`, `fire_0..5`, `scorch_*`, `debris_*`, `spark_*`, `glow_*`, `lamp_*` | various | 6-frame battle smoke/soot/fire & living-rig FX |
