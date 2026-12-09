# x2 — Overhaul sprite audit (wpn_flame, wpn_flamer, wpn_spread) under `?v8art=1`

Scope: every sprite id the v0.7 overhaul paths draw for these three weapons. That covers the 27 `wu_*` cards of these weapons plus the FUSE / ANCHOR / ORBIT primitives.
`wpn_beam` and `wpn_seeker` are out of scope; another agent owns them.

Routing lives in `src/render/v8OverhaulFx.ts` (pure) and is wired into `playerShotSpriteId` / `appendMuzzleSamples` (vfx.ts) and `x2DrawV8Anchors` (renderer.ts).
With the flag on, none of the rows below falls back to a legacy id.

Status legend:
- **NEW**: new x2 sprite.
- **v8**: already had v0.8 art before x2.
- **vec**: vector Graphics only; there is no sprite to replace.
- **swap**: legacy FX replaced by an existing v8 FX.

## wpn_flame (HG-9 Torch Bulwark)

| Path / card | Legacy id (flag off) | v8 id (flag on) | Status |
|---|---|---|---|
| Base plume Lv1–6 | `shot_flame_lv1..6`, `shot_flame_lv3..6_alt` | `v8_shot_torch_gout_c{0..3}_{0..5}` (class from radius, frame from travel/age) | NEW |
| Base plume growth and tip swap | `shot_flame_tip*` plus scale growth | retired; the gout frames grow and cool instead | NEW |
| Napalm Carpet (napalm_1) | base plume | gout | NEW |
| Anchored Slag (napalm_2): FUSE→ANCHOR primary | base plume | gout (routed by payload, not shown as an orb) | NEW |
| Anchored Slag: planted anchor | vector disc and pulse ring | `v8_fx_torch_slag_{0..3}` / `v8_fx_torch_slag_lg_{0..3}` (L5, ≤0.4α); pulse ring removed | NEW |
| Wildfire Furnace (napalm_3) `wildfire_arc` | vector arc | unchanged | vec |
| Ordnance Cutter (backdraft_1) | `shot_flame_backdraft_lv1..6` | `v8_shot_torch_bd_c{0..3}_{0..5}` | NEW |
| Cinder Burst (backdraft_2): shrapnel | `shot_flamer_spark` | `v8_shot_torch_cinder_{0..2}` (rotated along velocity) | NEW |
| `cinder_burst` proc | sparks | sparks (warm) | v8 palette |
| Thermal Aegis Ring (backdraft_3): ORBIT | `shot_flamer_spark` / `shot_flame_lv1` | `v8_shot_torch_aegis_{0..3}` | NEW |
| Jet Lance (lance_1) | `shot_flame_lance` | `v8_shot_torch_lance_{0..2}` (rotated) | NEW |
| Plasma Bolt (lance_2): FUSE/SHARDS orb | base plume | `v8_shot_torch_orb_{0..3}` | NEW |
| `plasma_burst` proc | power ring and sparks | plus `V8_EXP_SM` frames | swap |
| Sunspear (lance_3) | lance | lance | NEW |
| Muzzle | `fx_muzzle_flame_t1..3` | `v8_fx_muzzle_torch_t{1..3}_{0..2}` | NEW |
| Hit corona | `fx_flame_sear_*` | `V8_HIT_FLASH_IDS` | swap |
| Range-end embers | legacy cool embers | warm embers plus `v8_fx_torch_scorch_{0..2}` decals (solid ground only, throttled to 1 per 30 ticks per pilot) | NEW |
| `slag_anchor` proc (refresh) | power ring and 6 sparks | 2 sparks | swap |
| Fuse pips, anchor pulse ring | vector | fuse pips unchanged | vec |

## wpn_flamer

| Path / card | Legacy id | v8 id | Status |
|---|---|---|---|
| Ribbons (thin, med, wide, max), super crown, muzzles, bulbs | `shot_flamer_*` | `V8_FLAMER_*` | v8 |
| Hydra Sweep (hydra_1): shrapnel darts | `shot_flamer_spark` | `v8_shot_flamer_dart_{0..2}` | NEW |
| Scorch Trail (hydra_2) | ribbons | ribbons | v8 |
| Fire-Ring Whirls (hydra_3): ORBIT | `shot_flamer_crown_lo_0/1` | `v8_shot_flamer_orbit_{0..3}` | NEW |
| Crown Nova (nova_1) `crown_nova` | vector sparks | unchanged | vec |
| Supernova Crown (nova_2): FUSE orb | `shot_flamer_crown_super` | `V8_FLAMER_CROWN_SUPER_IDS` | v8 |
| Supernova children (`genDepth>0`) | ribbon ids | `v8_shot_flamer_novafrag_{0..3}` | NEW |
| `supernova_split` proc | power ring | plus `V8_EXP_SM` frames | swap |
| Solar Flare Anchor (nova_3): planted | vector disc and ring | `v8_fx_flamer_solar_{0..3}` (L5, ≤0.4α) | NEW |
| `solar_flare` proc | ring and sparks | 2 sparks | swap |
| Dragon Core, Lance, Breath | max ribbons | `V8_FLAMER_MAX_IDS` | v8 |
| Orbit track | vector | unchanged | vec |

## wpn_spread

| Path / card | Legacy id | v8 id | Status |
|---|---|---|---|
| Base pellets (center, side, crescent) | `shot_spread_*` | `V8_SPREAD_*` | v8 |
| Flak Burst / Airburst Fuse / Cluster Barrage: live FUSE pellet | center or side pellet | `v8_shot_spread_fuse_c_{0..2}` / `_s_{0..2}` | NEW |
| Flak shards | `shot_spread_flak` | `V8_SPREAD_FLAK_IDS` | v8 |
| `flak_burst` | AoE ring and 6 sparks | `v8_fx_spread_burst_{0..3}` and 2 sparks | NEW |
| Point-Blank Buckshot `buckshot_blast` | vector | unchanged | vec |
| Overpressure Core / Breach Cannon | `shot_spread_hot` | `V8_SPREAD_HOT_IDS` | v8 |
| Wall-Bank Fan / Wide Sweep | pellets | pellets | v8 |
| Blade Escort (ricochet_3): ORBIT | `shot_spread_flak` | `v8_shot_spread_blade_{0..3}` | NEW |
| `overhaul_splash` | sparks | sparks | vec |
| Proximity rings, fuse pips | vector | unchanged | vec |

## Out of scope / untouched

`napalm_scorch_0/1` and `fx_napalm_barrage_plume` belong to the bomb module.

## Tests

`tests/render/v8TorchFx.test.ts` checks:
- Every route above.
- That beam/seeker return `null` from the x2 router.
- That no new id is missing from `V8_FX_SPRITE_ID_SET`.
- That the flag-off legacy ids are unchanged.
