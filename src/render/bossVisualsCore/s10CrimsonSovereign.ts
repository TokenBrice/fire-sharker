import type { BossVisualSpec } from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';
import { machineOverlay } from './s7MagmaBehemoth.ts';

const sid = (id: string): SpriteId => id as SpriteId;
const ID = 'boss_s10_crimson_sovereign';
export const S10_DAMAGE = [
  [-83, -17, 6, 1], [22, 32, 6, 1], [-43, -38, 8, 2], [77, 0, 7, 2],
  [0, -47, 8, 3], [-18, 39, 7, 3], [43, -36, 8, 3], [-71, 7, 7, 3],
] as const;
export const S10_PIVOT = [88, -5] as const;
export const S10_BOOMS = [[-48, -52], [48, -52]] as const;
export const S10_SHADOW = [28, 60] as const;
const sockets = [
  ['wing_fl', -58, 18], ['wing_fr', 58, 18], ['wing_rl', -54, -20], ['wing_rr', 54, -20],
  ['pylon_l', -28, 6], ['pylon_r', 28, 6],
] as const;
const parts = sockets.map(([name, offsetX, offsetY], i) => ({
  partId: `${ID}_${name}`, armorGroup: 0, activeFromPhase: i < 4 ? 0 : 1, offsetX, offsetY, aimsAtPlayer: i < 4,
  liveSpriteId: sid(`v8b_s10_${name}`),
  wreckedSpriteId: sid(i < 4 ? `v8b_s10_turret_wreck_${i % 2}` : `v8b_s10_pylon_wreck_${i === 4 ? 'l' : 'r'}`),
}));

// Only the first transition moves the wings. A seek straight into overdrive starts fully swept.
let lastTime = -1;
let jetStart = -Infinity;
let cruising = false;
export const v8S10Overlay = machineOverlay('v8b_s10_', S10_DAMAGE, (s, draw, fade) => {
  const dead = s.wreckAge >= 0;
  const jet = dead || s.phaseIndex >= 1;
  if (s.time < lastTime || !jet) jetStart = -Infinity;
  if (jet && cruising && !dead && s.phaseIndex === 1 && s.time >= lastTime) jetStart = s.time;
  lastTime = s.time;
  cruising = !jet;
  const sweep = !jet ? 0 : dead || s.phaseIndex >= 2 ? 3 : Math.min(3, Math.floor((s.time - jetStart) / 8));
  const entry = Math.min(1, s.entryTicksLeft / 120);
  const distance = dead ? 1 - 0.85 * Math.min(1, s.wreckAge / 136) : 1 + 3 * entry ** 2;
  const dx = S10_SHADOW[0] * distance, dy = S10_SHADOW[1] * distance;
  const split = s.wreckAge >= 82;
  draw(split ? 'wreck_shadow' : 'shadow', dx, dy, 'shadow', 0.92 * fade);
  for (const [x, y] of S10_BOOMS) {
    const side = x < 0 ? -1 : 1;
    const wing = `wing_${x < 0 ? 'l' : 'r'}_${sweep}`;
    const k = (s.tick + (x > 0 ? 2 : 0)) & 3;
    // When the centre breaks up, the two outer wing panels fall away independently.
    const fall = Math.max(0, s.wreckAge - 82);
    const wx = side * (S10_PIVOT[0] + 0.7 * fall), wy = S10_PIVOT[1] + fall * fall * 0.032;
    const opacity = Math.max(0, 1 - fall / 54);
    if (opacity > 0) {
      draw(split ? wing : wing + '_shadow', wx + dx, wy + dy, 'shadow', 0.92 * opacity);
      draw(wing, wx, wy, 'under', opacity);
      if (split) draw(`blaze_${k}`, wx, wy - 8, 'under', opacity);
    }
    if (dead) continue;
    draw(`trail_${(s.tick >> 1) & 3}`, side * 87, -29, 'under', entry ? 0.7 : 0.42);
    draw(`${jet ? 'afterburner' : 'thruster'}_${k}`, x, y, 'under', 0.96);
    draw(jet ? 'heat' : 'corona', x, y - 5, 'under', 0.38 + k * 0.08, true);
    if (s.phaseIndex >= 2) {
      draw(`afterburner_${k}`, x, y - 9, 'under', 0.54, true);
      draw('heat', side * 13, -39, 'over', 0.52, true);
    }
  }
  if (dead) return;
  for (const p of parts) {
    if (p.activeFromPhase > s.phaseIndex) continue;
    if (!s.partAlive(p.partId)) {
      draw(`fire_${(s.tick >> 2) & 3}`, p.offsetX, p.offsetY, 'top');
    } else if (p.activeFromPhase) {
      draw('heat', p.offsetX, p.offsetY, 'top', 0.25 + 0.16 * Math.cos(s.time / 6 + p.offsetX), true);
    }
  }
  const overdrive = s.phaseIndex >= 2;
  draw('heat', 0, 0, 'top', (overdrive ? 0.42 : 0.18) + 0.13 * Math.cos(s.time / (overdrive ? 3 : 8)), true);
});

export const BOSS_S10_VISUAL_SPEC: BossVisualSpec = {
  bossId: ID, sectorId: 'sec_10_apex_overlord' as BossVisualSpec['sectorId'], layer: 'air',
  hullSpriteId: sid('v8b_s10_hull'), hullOffsetX: 0, hullOffsetY: 0, splitHulkSpriteId: sid('v8b_s10_wreck'),
  animatedLayers: [], scarLayers: [{ tierSprites: [sid('v8b_s10_dmg_1'), sid('v8b_s10_dmg_2'), sid('v8b_s10_dmg_3')], offsetX: 0, offsetY: 0 }],
  cores: [{
    corePartId: `${ID}_core`, armorGroup: 0, offsetX: 0, offsetY: 0,
    lockedSpriteId: sid('v8b_s10_core_locked'), baySpriteId: sid('v8b_s10_core_bay'), exposedSpriteId: sid('v8b_s10_core_exposed'),
    shutter: { leftSpriteId: sid('v8b_s10_shutter_l'), rightSpriteId: sid('v8b_s10_shutter_r'), pocketHalfWPx: 16, maxVisibleH2x: 60, retractFactor: 0.84 },
    coreLightRgb: [1, 0.68, 0.24], coreLightRadius2x: 172, coreLightIntensity: 0.6, emitsTelegraph: true,
  }],
  parts, shadowParts: [], trackRuts: [],
  arcSocketOffsets: [[0, 0], ...sockets.map(([, x, y]) => [x, y] as const)],
  chainBlastPoints: [[-90, -16], [90, -16], [-58, 18], [58, 18], [-54, -20], [54, -20], [-48, -46],
    [48, -46], [-28, 6], [28, 6], [0, 52], [0, -34], [0, -58], [0, 0]],
  jetOverdrive: {
    jetPhaseIndex: 1, overdrivePhaseIndex: 2, thrusterTickShift: 0,
    overdriveLightRgb: [1, 0.54, 0.2], overdriveLightIntensity: 0.66, afterburnerOffsets: S10_BOOMS,
  },
  overlay: v8S10Overlay, hulkWhole: true,
};
