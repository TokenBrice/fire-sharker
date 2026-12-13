# `assets/sprites/core-s10-boss/`: Core Sector 10 Final Boss `boss_s10_crimson_sovereign` (NB3 3-Form Transforming Finale)

**S-10 CRIMSON SOVEREIGN** (Apex Overlord, Core V2): 3-Form Transforming Stratosphere Finale — zero Otakebi clone!
Built offline deterministically from committed 1× NB3 plates in `nb3_sources/*.png` + Track L metalwork/VFX via:
```bash
node tools/spritegen/buildCoreS10Boss.ts
node tools/spritegen/buildCoreS10Boss.ts --check
```

Sheet: `1024×796` (`<= 1024×1024`), `138` sprites, `31` machine colors (`<= 32`), `pixelScale: 1`, `0` orphans, `0` forbidden magenta, binary alpha.

## 3-Form Inventory

| Form / Group | Sprite IDs | Dimensions | Notes |
|---|---|---|---|
| **Form 1 (600 px Stratosphere Dreadnought)** | `v8b_s10_dread_bow`, `v8b_s10_dread_mid` (`replaces: v8b_s10_hull`), `v8b_s10_dread_stern`, `v8b_s10_dread_wreck` (`replaces: v8b_s10_wreck`), `v8b_s10_shadow` | `220×200` each (600 px stacked) | Modular NB3 bow/mid/stern flagship plates + livery-preserving diagonal breakup hulk |
| **Form 1 Damage & Hardpoints** | `v8b_s10_dmg_1..3` (`220×200`), `v8b_s10_broadside_turret_d00..d15` (16-dir replacing `v8b_s10_broadside_turret_live`), `v8b_s10_broadside_lance_live`, `v8b_s10_broadside_turret_wreck`, `v8b_s10_broadside_lance_wreck`, `v8b_s10_bridge_tower_live/_wreck` (`68×76`), `v8b_s10_nacelle_pod_live/_wreck` (`44×72`) | `52×52` turrets, `68×76` bridge, `44×72` nacelles | NB3 diff-scar damage tiers + angular octagonal crimson/gunmetal broadside batteries (zero cartoon-glove turrets) |
| **Form 2 (Aegis Core + 6 Prism Satellites)** | `v8b_s10_aegis_core_shell_0..2` (`replaces: v8b_s10_aegis_core_shell`), `v8b_s10_aegis_core_dmg_1..3`, `v8b_s10_aegis_core_wreck`, `v8b_s10_prism_sat_0..3`, `v8b_s10_prism_sat_wreck`, `v8b_s10_piece_shell_0..3`, `v8b_s10_core_locked/bay/exposed`, `v8b_s10_shutter_l/r` | `92×88` core, `28×28` prism sats, `36×36` shell pieces | Multi-tier peeling armored shell + 4-frame faceted crystal funnels + falling carapace debris |
| **Form 3 (Crimson Sovereign Ace Mech)** | `v8b_s10_ace_d00..d07` (8-dir replacing `v8b_s10_ace_live`), `v8b_s10_ace_b0/bm1/bp1`, `v8b_s10_ace_dash`, `v8b_s10_ace_slash_0..2`, `v8b_s10_ace_wreck`, `v8b_s10_piece_crown_0..3` | `44×48` ace, `96×56` slash arc, `44×44` crown | Rival ace mech w/ 8-dir + 3-bank + dash + 120° crescent plasma wing-blade arc + tumbling imperial crown |
| **Living-Rig VFX** | `v8b_s10_smoke_0..5`, `v8b_s10_soot_0..5`, `v8b_s10_bigsoot_0..5`, `v8b_s10_fire_0..5`, `v8b_s10_overdrive_veins_0..2` (`replaces: v8b_s10_overdrive_veins`), `v8b_s10_blaze_0..3`, `v8b_s10_thruster_0..3`, `v8b_s10_afterburner_0..3`, `v8b_s10_trail_0..3`, `v8b_s10_cloud_0..3`, `v8b_s10_scorch_0..1`, `v8b_s10_debris_0..3`, `v8b_s10_spark_0..2`, `v8b_s10_lamp_*`, `v8b_s10_glow_*`, `v8b_s10_heat`, `v8b_s10_corona` | various | Complete stateless 6-frame smoke/soot/fire & overdrive FX kit |
