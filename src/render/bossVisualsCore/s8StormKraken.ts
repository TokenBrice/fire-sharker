import type { BossVisualSpec } from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';
import { machineOverlay } from './s7MagmaBehemoth.ts';

const sid = (id: string): SpriteId => id as SpriteId;
const ID = 'boss_s8_storm_kraken';
export const S8_DAMAGE = [
  [-79, 6, 5, 1], [50, -50, 6, 1], [-46, -43, 6, 2], [75, 23, 7, 2],
  [-59, 46, 7, 3], [8, -34, 8, 3], [72, -29, 7, 3],
] as const;
export const S8_BEACONS = [[-94, -44], [94, -44], [-53, 54], [53, 54]] as const;
export const S8_RADAR = [0, -46] as const;

const sockets = [
  ['turret_fl', -44, 24], ['turret_fr', 44, 24], ['turret_rl', -48, -18], ['turret_rr', 48, -18],
  ['catapult_l', -22, -24], ['catapult_r', 22, -24],
] as const;
const parts = sockets.map(([name, offsetX, offsetY], i) => ({
  partId: `${ID}_${name}`, armorGroup: 0, offsetX, offsetY, aimsAtPlayer: i < 4,
  liveSpriteId: sid(`v8b_s8_${name.replace('catapult', 'cat')}`),
  wreckedSpriteId: sid(`v8b_s8_${i < 4 ? 'turret' : 'cat'}_wreck_${i % 2}`),
}));

export const v8S8Overlay = machineOverlay('v8b_s8_', S8_DAMAGE, (s, draw, fade) => {
  if (s.wreckAge < 82) draw('shadow', 5, 6, 'shadow', 0.64 * fade);
  for (const side of [-1, 1]) {
    const churn = (s.tick >> 2) + (side > 0 ? 2 : 0);
    draw(`wake_${churn & 3}`, side * 53, 67, 'under', 0.9 * fade);
    draw(`wake_${(churn + 1) & 3}`, side * 66, -53, 'under', 0.54 * fade);
  }
  if (s.wreckAge >= 0) return;
  for (const [x, y] of S8_BEACONS) {
    if ((s.tick + (x < 0 ? 18 : 0)) % 36 < 11) {
      draw('beacon', x, y, 'over');
      draw('corona', x, y, 'over', 0.44, true);
    }
  }
  draw(`radar_${(s.tick >> 2) & 15}`, ...S8_RADAR, 'over');
  for (const p of parts) {
    if (!s.partAlive(p.partId)) draw(`fire_${(s.tick >> 2) & 3}`, p.offsetX, p.offsetY, 'top');
    else if (!p.aimsAtPlayer && s.partShutterOpen?.(p.partId) !== false) {
      const u = (s.tick + (p.offsetX < 0 ? 12 : 0)) % 24;
      draw('beacon', p.offsetX, p.offsetY + 8 - u * 0.75, 'top', 1 - u / 32, true);
    }
  }
  draw('corona', 0, 4, 'top', 0.2 + 0.1 * Math.cos(s.time / 6), true);
});

export const BOSS_S8_VISUAL_SPEC: BossVisualSpec = {
  bossId: ID, sectorId: 'sec_8_tempest_trench' as BossVisualSpec['sectorId'], layer: 'ground',
  hullSpriteId: sid('v8b_s8_hull'), hullOffsetX: 0, hullOffsetY: 0, splitHulkSpriteId: sid('v8b_s8_wreck'),
  animatedLayers: [], scarLayers: [{ tierSprites: [sid('v8b_s8_dmg_1'), sid('v8b_s8_dmg_2'), sid('v8b_s8_dmg_3')], offsetX: 0, offsetY: 0 }],
  cores: [{
    corePartId: `${ID}_core`, armorGroup: 0, offsetX: 0, offsetY: 4,
    lockedSpriteId: sid('v8b_s8_core_locked'), baySpriteId: sid('v8b_s8_core_bay'), exposedSpriteId: sid('v8b_s8_core_exposed'),
    shutter: { leftSpriteId: sid('v8b_s8_shutter_l'), rightSpriteId: sid('v8b_s8_shutter_r'), pocketHalfWPx: 14, maxVisibleH2x: 52, retractFactor: 0.82 },
    coreLightRgb: [0.46, 0.90, 1], coreLightRadius2x: 142, coreLightIntensity: 0.58, emitsTelegraph: true,
  }],
  parts, shadowParts: [], trackRuts: [],
  arcSocketOffsets: [[0, 4], ...sockets.map(([, x, y]) => [x, y] as const)],
  chainBlastPoints: [[-82, -42], [-70, 25], [-54, 52], [-48, -18], [-44, 24], [-22, -24], [0, -46],
    [22, -24], [44, 24], [48, -18], [54, 52], [70, 25], [82, -42], [0, 4]],
  overlay: v8S8Overlay, hulkWhole: true,
};
