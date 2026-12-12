import { AIR_ACCENT, type BiomeId } from './biomes';
import type { RenderAccessibilitySettings } from './filters';
import { PLAYFIELD_H as H, PLAYFIELD_W as W } from './palette';
import type { CoreSpriteId } from './sprites/proceduralBakery';

/** Centre and size in logical pixels. Reuse the resident atlas and the renderer's sprite pool. */
export type AirStamp = (id: CoreSpriteId, x: number, y: number, w: number, h: number, alpha: number, tint?: number) => void;

type AirSettings = Pick<RenderAccessibilitySettings, 'reducedFlash' | 'screenShake' | 'colorBlindMode'>;

// Uneven banks cross opposite shoulders of the reef. The leading fringe and
// heavier body use different dither masks. At full strength the overlap is
// 1 - (1 - .18 * 84/255) * (1 - .18 * 120/255) < .14, even at the darkest point.
function squall(stamp: AirStamp, drift: number, settings: AirSettings): void {
  // A deep shadow on pale foam or rust approaches the bullet body under these matrices.
  const light = settings.colorBlindMode === 'deuteranopia' || settings.colorBlindMode === 'tritanopia';
  for (let i = 0; i < 3; i++) {
    const y = (drift + 186 + i * 200) % (H + 240) - 120;
    const x = (i === 0 ? 45 : i === 1 ? 222 : 130) + (y - H / 2) * 0.18;
    stamp('cloud_shadow_0', x, y, 256, 192, light ? 0.045 : 0.18, 0x1018ff);
    if (!light && i !== 2) stamp('cloud_wisp_0', x + (i ? -44 : 48), y + 19, 256, 192, 0.18, 0x020820);
  }
}

/** A frame is a function of the current pose, including during pause, seek and terrain-only redraw. */
export function drawRegionalAir(
  stamp: AirStamp, biome: BiomeId, tick: number, scroll: number,
  settings: AirSettings, shaderClouds: boolean, bossActive: boolean,
): void {
  const still = settings.screenShake === 'off';
  const quiet = settings.reducedFlash || settings.screenShake === 'reduced';
  const accent = AIR_ACCENT[biome];

  if (biome === 'classic_reef_armada') {
    // Keep moving slowly over open water even when the camera holds on the fleet.
    squall(stamp, still ? 0 : (scroll * 0.16 + tick * 0.11) * (quiet ? 0.5 : 1), settings);
    return;
  }
  if (still) return;
  if (quiet) {
    tick *= 0.5;
    scroll *= 0.5;
  }

  if (accent === 'ember') {
    // Updrafts peel ash off the outer slag trenches. Keep the rail bed clear.
    const foundry = biome === 'iron_rail';
    const count = quiet ? 4 : foundry ? 10 : 6;
    for (let i = 0; i < count; i++) {
      const rise = (tick * (0.55 + (i % 3) * 0.23) + i * 113) % (H + 80);
      const curl = Math.sin(rise * 0.046 + i);
      const edge = 22 + (i * 17) % (foundry ? 38 : 76) + curl * 12;
      const x = i & 1 ? W - edge : edge;
      const y = H + 40 - rise;
      stamp('fx_l2c_ember', x, y, 4, 6, quiet ? 0.1 : 0.18);
      if (foundry && !quiet) {
        stamp('fx_l2c_ember', x + curl * 8, y - 9, 6, 4, 0.18, 0x241f1b);
        stamp('fx_l2c_ember', x - curl * 5, y - 13, 3, 3, 0.16, 0xbd9978);
        if (i % 3 === 0) stamp('cloud_wisp_0', x + curl * 10, y - 18, 60, 42, 0.17, 0x241f1b);
      }
    }
  } else if (accent === 'snow') {
    // The Cryo-Carrier owns directional cues during combat. Leave only falling snow there.
    const polar = biome === 'arctic_citadel';
    const wind = polar && bossActive ? 0 : polar ? 1 : -1;
    for (let i = 0; i < (quiet ? 4 : 8); i++) {
      const head = (i * 97 + tick * (wind ? 1.25 + (i % 3) * 0.34 : 0)) % (W + 96) - 48;
      const x = wind < 0 ? W - head : head;
      const y = (i * 151 + tick * 0.42 + scroll * 0.86) % (H + 32) - 16;
      stamp('fx_l2c_snow_mote', x, y, 6, 6, quiet ? 0.1 : 0.16);
      if (wind && !quiet) {
        const strength = Math.min(1, Math.abs(x - W / 2) / 96);
        stamp('fx_l2c_mach_cirrus', x - wind * 15, y, 34, 4, 0.14 * strength, 0x295582);
        stamp('fx_l2c_mach_cirrus', x - wind * 16, y - 2, 44, 6, 0.18 * strength);
        stamp('fx_l2c_mach_cirrus', x - wind * 6, y + 4, 18, 3, 0.16 * strength);
      }
    }
  } else if (accent === 'spray') {
    // Low, broken whitecaps on the sunlit archipelago. The fleet has a longer wake.
    const fleet = biome === 'ocean_fleet';
    const sun = biome === 'classic_archipelago' ? 0xffff76 : 0xffffff;
    for (let i = 0; i < (quiet ? 2 : 4); i++) {
      const x = 26 + (i * 61) + Math.sin(tick * 0.024 + i * 2.1) * 17;
      const y = (scroll * 1.3 + tick * 0.28 + i * 111) % (H + 32) - 16;
      stamp('fx_l2c_sea_spray', x, y, fleet ? 30 : 18, 6, 0.14, sun);
      if (!quiet) stamp('fx_l2c_sea_spray', x + 10, y - 4, 10, 3, 0.12, sun);
    }
  } else if (accent === 'dust') {
    for (let i = 0; i < (quiet ? 2 : 4); i++) {
      const x = (tick * 1.4 + i * 96) % (W + 96) - 48;
      const y = (scroll * 1.2 + tick * 0.22 + i * 138) % (H + 32) - 16;
      stamp('fx_l2c_dust_streak', x, y, 64, 9, 0.18);
      if (!quiet) stamp('fx_l2c_dust_streak', x - 26, y + 6, 32, 4, 0.14);
    }
  } else if (accent === 'cirrus') {
    if (!shaderClouds && !settings.reducedFlash) {
      for (let i = 0; i < 2; i++) {
        const y = (scroll * 1.5 + tick * 0.31 + i * 230) % (H + 200) - 100;
        stamp('cloud_shadow_0', 50 + i * 150, y, 224, 168, 0.18);
      }
    }
    for (let i = 0; i < (quiet ? 2 : 4); i++) {
      const y = (scroll * 3.6 + tick * 0.55 + i * 112) % (H + 96) - 48;
      stamp('fx_l2c_mach_cirrus', 34 + i * 68, y, 36, 10, 0.18);
    }
  } else {
    const city = biome === 'classic_metropolis';
    for (let i = 0; i < 2; i++) {
      const y = (scroll * 1.35 + tick * 0.24 + i * 208) % (H + 96) - 48;
      stamp('cloud_wisp_0', i ? 221 : 40, y, 128, city ? 36 : 96, city ? 0.11 : 0.15);
    }
  }
}
