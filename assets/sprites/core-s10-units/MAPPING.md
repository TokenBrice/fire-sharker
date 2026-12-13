# `assets/sprites/core-s10-units/`: Core Sector 10 Bespoke Enemy & Mid-Boss Pack (NB3)

Built offline deterministically from committed 1× Nano Banana 3 plates in `sources/nb3_*.png` via:
```bash
node tools/artgen/enemies/build_nb3_core_s10_units.mjs
node tools/artgen/enemies/build_nb3_core_s10_units.mjs --check
```

Pack-wide art-bible properties:
- `pixelScale: 1`, strictly locked to `assets/palettes/units.json`, `<= 16` colors per sprite.
- Binary alpha (`semiAlphaPixels: 0`), `0` 4-connected orphans, `0` forbidden magenta, zero baked shadows.
- NW 45° key light, selective `#0b0d1a` shadow-side outline, darker charred `_wreck` counterparts.

| Sprite ID | Size | Layer | Colors | Opaque px | Role |
|---|---:|---|---:|---:|---|
| `v8u_s10_royal_guard_b0` | 32×30 | L3_AirUnits | 15 | 320 | s10, air, royal_guard, bank |
| `v8u_s10_royal_guard_bm1` | 32×30 | L3_AirUnits | 13 | 277 | s10, air, royal_guard, bank |
| `v8u_s10_royal_guard_bp1` | 32×30 | L3_AirUnits | 13 | 277 | s10, air, royal_guard, bank |
| `v8u_s10_royal_guard_dash` | 32×30 | L3_AirUnits | 13 | 308 | s10, air, royal_guard, dash |
| `v8u_s10_royal_guard_wreck` | 32×30 | L3_AirUnits | 8 | 320 | s10, air, royal_guard, wreck (`wreckOf: enemy_sovereign_royal_guard`) |
| `v8u_s10_prism_relay_0` | 26×26 | L3_AirUnits | 12 | 398 | s10, air, prism_relay |
| `v8u_s10_prism_relay_1` | 26×26 | L3_AirUnits | 12 | 418 | s10, air, prism_relay |
| `v8u_s10_prism_relay_2` | 26×26 | L3_AirUnits | 12 | 398 | s10, air, prism_relay |
| `v8u_s10_prism_relay_3` | 26×26 | L3_AirUnits | 12 | 418 | s10, air, prism_relay |
| `v8u_s10_prism_relay_wreck` | 26×26 | L3_AirUnits | 8 | 398 | s10, air, prism_relay, wreck (`wreckOf: enemy_sovereign_prism_relay`) |
| `v8u_s10_catapult_silo_closed` | 42×36 | L2_GroundUnits | 12 | 1158 | s10, ground, catapult_silo, closed |
| `v8u_s10_catapult_silo_open` | 42×36 | L2_GroundUnits | 15 | 1158 | s10, ground, catapult_silo, open |
| `v8u_s10_catapult_silo_wreck` | 42×36 | L2_GroundUnits | 9 | 1158 | s10, ground, catapult_silo, wreck (`wreckOf: enemy_sovereign_catapult_silo`) |
| `v8u_s10_aegis_warden` | 46×40 | L3_AirUnits | 15 | 1010 | s10, air, aegis_warden |
| `v8u_s10_aegis_warden_wreck` | 46×40 | L3_AirUnits | 9 | 1010 | s10, air, aegis_warden, wreck (`wreckOf: enemy_sovereign_aegis_warden`) |
| `v8u_s10_warden_shield` | 18×24 | L3_AirUnits | 13 | 294 | s10, air, warden_shield |
| `v8u_s10_warden_shield_wreck` | 18×24 | L3_AirUnits | 8 | 294 | s10, air, warden_shield, wreck (`wreckOf: enemy_sovereign_warden_shield`) |
| `v8u_s10_triarchy_ace_b0` | 36×34 | L3_AirUnits | 12 | 496 | s10, air, midboss, triarchy_ace, bank |
| `v8u_s10_triarchy_ace_bm1` | 36×34 | L3_AirUnits | 12 | 431 | s10, air, midboss, triarchy_ace, bank |
| `v8u_s10_triarchy_ace_bp1` | 36×34 | L3_AirUnits | 14 | 431 | s10, air, midboss, triarchy_ace, bank |
| `v8u_s10_triarchy_ace_binder_crest` | 36×34 | L3_AirUnits | 5 | 282 | s10, air, midboss, triarchy_ace, fx |
| `v8u_s10_triarchy_ace_wreck` | 36×34 | L3_AirUnits | 11 | 496 | s10, air, midboss, triarchy_ace, wreck (`wreckOf: enemy_triarchy_ace`) |
| `v8u_s10_deck_supercannon_closed` | 52×42 | L2_GroundUnits | 12 | 1248 | s10, ground, deck_supercannon, closed |
| `v8u_s10_deck_supercannon_open` | 52×42 | L2_GroundUnits | 12 | 1286 | s10, ground, deck_supercannon, open |
| `v8u_s10_deck_supercannon_wreck` | 52×42 | L2_GroundUnits | 9 | 1248 | s10, ground, deck_supercannon, wreck (`wreckOf: enemy_deck_supercannon`) |
