# `assets/sprites/core-s9-boss/`: Core Sector 9 Boss — **THE GATEKEEPER** (`boss_s9_aegis_monolith`, NB3 + Track L)

**S-9 THE GATEKEEPER** (Iron Bastion — Arena-Spanning Modular Rail Bastion): a full-width tactical fortress boss spanning `x 40–230 px`, built from Nano Banana 3 (`nb3`) hero plates locked into `nb3_sources/` + Track L VFX. Replaces the legacy twin-core clone with modular sliding blast-wall slabs, side-trench railgun carriages, heavy iron portcullis armor leaves, and a recessed obsidian-and-gold armored reactor keep with an extending 3-stage piston core.

Built offline-deterministically by `node tools/spritegen/buildCoreS9Boss.ts` (`--check` verifies byte-identical `sheet.png`, `manifest.json`, and `dossier_boss_s9_aegis_monolith.png`).

## Pack-Wide Art-Bible Guarantees
- `pixelScale: 1`, layer `L2_GroundUnits`, sheet `512×288` (`<= 1024×1024`).
- Strictly locked to `assets/palettes/units.json`: `26` whole-machine colors (cap `32`), `<= 19` on vault/wreck/scars (cap `24`), `<= 14` on modular parts (cap `16`).
- Binary alpha (`0` semi-alpha), `0` 4-connected & 8-connected orphans, `0` forbidden magenta.
- Consistent 45° NW key light, selective `#0b0d1a` lower-right outline, cumulative diff-scars (`dmg_1=366 px`, `dmg_2=1079 px`, `dmg_3=2821 px >= 450 px`), and diagonal-split vault wreck retaining `70.1%` obsidian-and-gold livery (`>= 35%`).
- Companion `64×40` tactical dossier (`assets/ui/bosses/dossier_boss_s9_aegis_monolith.png`) on exact S1–S6 radar-scope frame (`16` colors, `0` orphans, `766` boss px strictly inside `[7..56] × [5..34]`).

## Pack Sprites (76 Sprites)

| Sprite(s) | Size | Role |
| --- | --- | --- |
| `v8b_s9_blast_wall_slab` (`_dmg`, `_shadow`) | `76×36` | Movable solid gunmetal blast-wall barricade slab with yellow-black hazard chevrons & hydraulic rail clamps |
| `v8b_s9_spotlight_live`, `v8b_s9_spotlight_wreck` | `18×18` | Embedded parabolic spotlight emitter lens & shattered housing mounted on blast-wall slabs |
| `v8b_s9_rail_carriage` (`_dmg_1..2`, `_wreck`, `_shadow`) | `40×58` | Trench-riding armored twin-railgun siege carriage with cyan capacitor coils & brass cowlings |
| `v8b_s9_portcullis_leaf_closed` (`replaces: v8b_s9_portcullis_leaf`), `_open`, `_wreck` | `48×32` | Heavy forged-iron portcullis armor leaves with brass cross-straps & retracted grate archway |
| `v8b_s9_reactor_vault` (`replaces: v8b_s9_hull`), `v8b_s9_shadow` | `96×92` | Recessed obsidian-and-gold armored reactor keep with corner hydraulic locks & dual conduits |
| `v8b_s9_piston_core_0..2` | `36×36` | 3-stage extending reactor piston core (closed iris -> half-extended -> blazing radiant core) |
| `v8b_s9_dmg_1..3` | `96×92` | Cumulative transparent diff-scar overlays (craters, petalled breaches, kinetic streaks, tier-3 fissures) |
| `v8b_s9_wreck`, `v8b_s9_piece_bastion_l`, `_bastion_r`, `_portcullis` | `116×108` / chunks | Diagonal-split breached vault hulk + 3 detached leaning breakup chunks |
| `v8b_s9_rail_spark_0..3`, `v8b_s9_lamp_*`, `v8b_s9_smoke_0..5`, `v8b_s9_soot_0..5`, `v8b_s9_bigsoot_0..5`, `v8b_s9_fire_0..5`, `v8b_s9_blaze_0..3`, `v8b_s9_scorch_0..1`, `v8b_s9_debris_0..3`, `v8b_s9_spark_0..2`, `v8b_s9_heat`, `v8b_s9_corona`, `v8b_s9_glow_*` | VFX | Complete living-rig boss VFX suite (6-frame fire/smoke/soot/bigsoot, rail sparks, lamps, glows) |
