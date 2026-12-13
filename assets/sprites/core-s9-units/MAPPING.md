# `assets/sprites/core-s9-units/`: Core Sector 9 Iron Bastion Bespoke Unit & Mid-Boss Pack

Bespoke Nano Banana 3 (`nb3`) + Track L pixel-art sprite pack for **Core Sector 9 ("Iron Bastion" — Fortress Infiltration)**, built deterministically by `node tools/artgen/enemies/build_nb3_core_s9_units.mjs` from committed 1× sources under `sources/nb3_*.png`.

## Pack-Wide Art-Bible Guarantees
- `pixelScale: 1`, `<= 16` unique colors per sprite strictly locked to `assets/palettes/units.json` (measured max `15`).
- Binary alpha (`0` semi-alpha pixels), `0` 4-connected & 8-connected orphans, `0` forbidden magenta, zero baked drop shadows.
- Consistent 45° NW top-left key light with selective `#0b0d1a` lower-right outline.
- Every `_wreck` sprite is strictly darker than its live counterpart with blasted internal craters and extinguished emissives.
- Offline deterministic rebuild verified via `node tools/artgen/enemies/build_nb3_core_s9_units.mjs --check`.

## Sprite Inventory (35 Sprites, `512×128`)

| Sprite ID | Size | Layer | Role & Notes |
| --- | --- | --- | --- |
| `v8u_s9_rail_mortar_wagon` (+ `_wreck`) | `30×54` | `L2_GroundUnits` | Multi-bogie ironclad rail mortar car coupled to rear hazard-striped ammo tender |
| `v8u_s9_mirror_escort` (+ `_reflect`, `_vent`, `_wreck`) | `28×26` | `L3_AirUnits` | Faceted chevron wing-mirror interceptor with chrome reflector stance & glowing amber vent punish window |
| `v8u_s9_bastille_drone` (+ `_unlocked`, `_wreck`) | `38×20` | `L3_AirUnits` | Broad slab-armored flying shield-wall with yellow wing-clamps & parted core reveal |
| `v8u_s9_rail_hound` (+ `_hop`, `_wreck`) | `24×30` | `L2_GroundUnits` | Low 6-wheel armored rail skimmer with amber prow visor & lateral hop-jet thruster flares |
| `v8u_s9_searchlight_tower` (+ `_wreck`) | `28×32` | `L2_GroundUnits` | Interactive octagonal fortress searchlight turret with ice-cyan Fresnel lens & brass trunnions |
| `v8u_s9_conduit_relay` (+ `_wreck`) | `24×28` | `L2_GroundUnits` | Interactive armored power relay node with diagonal copper insulators & glowing cyan-amber core |
| `v8u_s9_aegis_projector_0..3` (+ `_wreck`) | `32×28` | `L2_GroundUnits` | 4-frame spinning 3-vane copper shield-emitter dish locked inside identical octagonal base (`_0` replaces `v8u_s9_aegis_projector`) |
| `v8u_s9_blast_door_l` / `_r` (+ `_wreck`) | `64×28` | `L2_GroundUnits` | Riveted X-braced armored sliding blast-door slabs with interlocking teeth & yellow-black hazard chevrons |
| `v8u_s9_ironwake_loco` (+ `_wreck`) | `40×56` | `L2_GroundUnits` | Mid-Boss "Ironwake" 5-car convoy lead armored siege locomotive with hazard plow & cyan cupola |
| `v8u_s9_ironwake_armor` (+ `_wreck`) | `34×44` | `L2_GroundUnits` | Mid-Boss "Ironwake" heavy sloped armored convoy car |
| `v8u_s9_ironwake_flak` (+ `_wreck`) | `34×44` | `L2_GroundUnits` | Mid-Boss "Ironwake" twin-turret rotary flak railcar |
| `v8u_s9_ironwake_cannon` (+ `_wreck`) | `34×48` | `L2_GroundUnits` | Mid-Boss "Ironwake" heavy dual-rail siege cannon railcar |
| `v8u_s9_coupler` (+ `_wreck`) | `14×14` | `L2_GroundUnits` | Mid-Boss "Ironwake" destructible forged iron railway knuckle coupler |
