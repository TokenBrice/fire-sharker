/**
 * Fire Sharker v0.8 — Phase 1 Pilot 1× FX Bakery (`1 art px = 1 logical px`, `pixelScale: 1`).
 *
 * Code-painted v0.8 1× FX sprites (IMPLEMENTATION_PLAN_V0.8.md §6 steps 1.4–1.5):
 *  1. 1989 Fire Shark Flamer (`wpn_flamer`) at full spec:
 *     - 3 width classes (`med` 11×44, `wide` 12×44, `max` 13×44) × 8 scrolling body frames
 *       (14–20 logical px wide at Lv 4–6, solid scalloped crimson→orange→yellow→white-hot ribbon, zero alpha holes)
 *     - 4-frame boiling tip crowns (`lo` 22×22, `hi` 28×28, `super` 32×32)
 *     - 3-frame aircraft nozzle flares (`t1` 16×14, `t2` 22×18, `t3` 28×22) & 3-frame wingtip ignition bulbs (`14×14`)
 *     - Additive emissive core masks on white-hot/yellow hearts & nozzle cores
 *  2. Native-size multi-stage explosions (never 2×-upscaled, bold flat-shaded overlapping lobes, zero noise/dither):
 *     - Small: `24×24`, 8 frames (`2t/f`)
 *     - Medium: `44×44`, 10 frames (`2.4t/f`)
 *     - Large: `72×72`, 12 frames (`3t/f`)
 *     - Flash frames (`0..1` small, `0..2` med/lg) carry additive bloom emissive masks
 *
 * Pure deterministic typed-array bakery: zero PixiJS/DOM imports.
 */

import type { BakedSprite2x } from './px2x';
import {
  V8_TORCH_GOUT_DIMS,
  V8_TORCH_GOUT_IDS,
  V8_TORCH_BACKDRAFT_IDS,
  V8_TORCH_ORB_IDS,
  V8_TORCH_CINDER_IDS,
  V8_TORCH_AEGIS_IDS,
  V8_TORCH_MUZZLE_T1_IDS,
  V8_TORCH_MUZZLE_T2_IDS,
  V8_TORCH_MUZZLE_T3_IDS,
  V8_TORCH_SCORCH_IDS,
  V8_TORCH_SLAG_IDS,
  V8_TORCH_SLAG_LG_IDS,
  V8_FLAMER_SOLAR_IDS,
  V8_FLAMER_DART_IDS,
  V8_FLAMER_ORBIT_IDS,
  V8_FLAMER_NOVA_FRAG_IDS,
  V8_SPREAD_FUSE_C_IDS,
  V8_SPREAD_FUSE_S_IDS,
  V8_SPREAD_BLADE_IDS,
  V8_SPREAD_BURST_IDS,
} from './v8fx/ids';
import { bake1x } from './v8fx/shared';
import { paintV8FlamerCrown1x, paintX2FlamerSolar1x, bakeFlamerSprites1x } from './v8fx/flamer';
import {
  paintX2TorchGout1x,
  paintX2TorchOrb1x,
  paintX2TorchAegis1x,
  X2_TORCH_EMBER,
  X2_FLAMER_EMBER,
  paintX2EmberDart1x,
  paintX2TorchMuzzle1x,
  paintX2TorchScorch1x,
  paintX2TorchSlag1x,
} from './v8fx/torch';
import { paintX2SpreadFuse1x, paintX2SpreadBlade1x, paintX2SpreadBurst1x, bakeSpreadSprites1x } from './v8fx/spread';
import { bakeV8BeamSeekerSprites1x, bakeRosterV2FxSprites1x } from './v8fx/beamWaspChakram';
import { bakeWorldSprites1x, bakeP1V8FxSprites1x } from './v8fx/explosionsAndWorld';

export * from './v8fx/ids';
export {
  V8_BEAM_SEGMENT_H,
  V8_BEAM_PATTERN_PERIOD,
  V8_BEAM_PATTERN_STEP,
  V8_BEAM_CORE_WIDTHS,
  bakeV8BeamSeekerSprites1x,
} from './v8fx/beamWaspChakram';

/** Bake every x2 sprite (called from `bakeV8FxSprites1x`). */
function bakeX2V8FxSprites1x(out: Map<string, BakedSprite2x>): void {
  for (let c = 0; c < 4; c++) {
    const [gw, gh] = V8_TORCH_GOUT_DIMS[c]!;
    for (let f = 0; f < 6; f++) {
      bake1x(out, V8_TORCH_GOUT_IDS[c]![f]!, gw, gh, 'L4_PlayerFire', (px) => paintX2TorchGout1x(px, f, c, false));
      bake1x(out, V8_TORCH_BACKDRAFT_IDS[c]![f]!, gw, gh, 'L4_PlayerFire', (px) => paintX2TorchGout1x(px, f, c, true));
    }
  }
  for (let f = 0; f < 3; f++) {
    bake1x(out, V8_TORCH_CINDER_IDS[f]!, 5, 9, 'L4_PlayerFire', (px) => paintX2EmberDart1x(px, f, X2_TORCH_EMBER));
    bake1x(out, V8_FLAMER_DART_IDS[f]!, 5, 9, 'L4_PlayerFire', (px) => paintX2EmberDart1x(px, f, X2_FLAMER_EMBER));
    bake1x(out, V8_TORCH_MUZZLE_T1_IDS[f]!, 10, 6, 'L4_PlayerFire', (px) => paintX2TorchMuzzle1x(px, f, 1), 0.5, 1);
    bake1x(out, V8_TORCH_MUZZLE_T2_IDS[f]!, 12, 6, 'L4_PlayerFire', (px) => paintX2TorchMuzzle1x(px, f, 2), 0.5, 1);
    bake1x(out, V8_TORCH_MUZZLE_T3_IDS[f]!, 14, 6, 'L4_PlayerFire', (px) => paintX2TorchMuzzle1x(px, f, 3), 0.5, 1);
    bake1x(out, V8_TORCH_SCORCH_IDS[f]!, 14, 10, 'L1_GroundFX', (px) => paintX2TorchScorch1x(px, f));
    bake1x(out, V8_SPREAD_FUSE_C_IDS[f]!, 7, 14, 'L4_PlayerFire', (px) => paintX2SpreadFuse1x(px, f, false));
    bake1x(out, V8_SPREAD_FUSE_S_IDS[f]!, 5, 10, 'L4_PlayerFire', (px) => paintX2SpreadFuse1x(px, f, true));
  }
  for (let f = 0; f < 4; f++) {
    bake1x(out, V8_TORCH_ORB_IDS[f]!, 13, 13, 'L4_PlayerFire', (px) => paintX2TorchOrb1x(px, f));
    bake1x(out, V8_TORCH_AEGIS_IDS[f]!, 11, 13, 'L4_PlayerFire', (px) => paintX2TorchAegis1x(px, f));
    bake1x(out, V8_TORCH_SLAG_IDS[f]!, 40, 40, 'L5_ExplosionsPickups', (px) => paintX2TorchSlag1x(px, f));
    bake1x(out, V8_TORCH_SLAG_LG_IDS[f]!, 48, 48, 'L5_ExplosionsPickups', (px) => paintX2TorchSlag1x(px, f));
    bake1x(out, V8_FLAMER_SOLAR_IDS[f]!, 52, 52, 'L5_ExplosionsPickups', (px) => paintX2FlamerSolar1x(px, f));
    bake1x(out, V8_FLAMER_ORBIT_IDS[f]!, 12, 12, 'L4_PlayerFire', (px) => paintV8FlamerCrown1x(px, f, 'hi'));
    bake1x(out, V8_FLAMER_NOVA_FRAG_IDS[f]!, 10, 10, 'L4_PlayerFire', (px) => paintV8FlamerCrown1x(px, f, 'lo'));
    bake1x(out, V8_SPREAD_BLADE_IDS[f]!, 9, 9, 'L4_PlayerFire', (px) => paintX2SpreadBlade1x(px, f));
    bake1x(out, V8_SPREAD_BURST_IDS[f]!, 16, 16, 'L5_ExplosionsPickups', (px) => paintX2SpreadBurst1x(px, f));
  }
}

/** Bake all v0.8 1× FX & player spread sprites (flamer, explosions, aftermath, small FX, spread bolts). */
export function bakeV8FxSprites1x(): Map<string, BakedSprite2x> {
  const out = new Map<string, BakedSprite2x>();

  // Preserve atlas insertion order, including the interleaved Torch, Flamer and Spread variants.
  bakeFlamerSprites1x(out);
  bakeX2V8FxSprites1x(out); // x2: torch gouts + overhaul variants
  bakeP1V8FxSprites1x(out); // p1: wing pods, afterburners, steam jets, ordnance, wingman shots
  bakeRosterV2FxSprites1x(out); // Roster v2: Volt Wing-Pods & Kinetic Chakram 1× FX
  bakeWorldSprites1x(out);
  bakeSpreadSprites1x(out);
  bakeV8BeamSeekerSprites1x(out); // x1

  return out;
}
