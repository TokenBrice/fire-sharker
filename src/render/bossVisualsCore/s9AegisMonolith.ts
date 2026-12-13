import type { BossVisualSpec } from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';
import { machineOverlay } from './s7MagmaBehemoth.ts';

const sid = (id: string): SpriteId => id as SpriteId;
const ID = 'boss_s9_aegis_monolith';
export const S9_DAMAGE = [
  [-46, -50, 5, 1], [72, 32, 6, 1], [42, -43, 6, 2], [-34, 47, 7, 2],
  [-69, -22, 7, 3], [38, 43, 8, 3], [1, 18, 6, 3],
] as const;
const sockets = [['pod_l', -54, 14], ['pod_r', 54, 14], ['turret_rl', -44, -22], ['turret_rr', 44, -22]] as const;
const parts = sockets.map(([name, offsetX, offsetY], i) => ({
  partId: `${ID}_${name}`, armorGroup: i % 2, offsetX, offsetY, aimsAtPlayer: true,
  liveSpriteId: sid(`v8b_s9_${name}`), wreckedSpriteId: sid(`v8b_s9_${i < 2 ? 'pod' : 'turret'}_wreck_${i % 2}`),
}));
const cores: BossVisualSpec['cores'] = ([-34, 34] as const).map((offsetX, armorGroup) => ({
  corePartId: `${ID}_core_${armorGroup ? 'r' : 'l'}`, armorGroup, offsetX, offsetY: 0,
  lockedSpriteId: sid('v8b_s9_core_locked'), baySpriteId: sid('v8b_s9_core_bay'), exposedSpriteId: sid('v8b_s9_core_exposed'),
  shutter: { leftSpriteId: sid('v8b_s9_shutter_l'), rightSpriteId: sid('v8b_s9_shutter_r'), pocketHalfWPx: 11, maxVisibleH2x: 40, retractFactor: 0.84 },
  coreLightRgb: armorGroup ? [0.46, 0.92, 1] : [1, 0.72, 0.28],
  coreLightRadius2x: 112, coreLightIntensity: 0.56, emitsTelegraph: true,
}));

export const v8S9Overlay = machineOverlay('v8b_s9_', S9_DAMAGE, (s, draw, fade) => {
  if (s.wreckAge < 82) draw('shadow', 13, 17, 'shadow', 0.95 * fade);
  if (s.wreckAge >= 0) return;
  const coupled = cores.every(c => s.partAlive(c.corePartId));
  const pulse = 0.5 + 0.5 * Math.sin(s.time / 6);
  if (coupled) {
    draw(`arc_${(s.tick >> 2) & 3}`, 0, 0, 'over', 0.62 + 0.36 * pulse, true);
    const x = (s.tick * 2) % 68 - 34;
    draw('heat', x, 0, 'over', 0.46, true);
    draw('corona', -x, 0, 'over', 0.56, true);
  }
  for (const c of cores) {
    if (s.partAlive(c.corePartId)) {
      draw(c.armorGroup ? 'corona' : 'heat', c.offsetX, 0, 'top', (coupled ? 0.18 : 0.36) + pulse * 0.2, true);
    } else draw(`blaze_${(s.tick >> 2) & 3}`, c.offsetX, 0, 'top');
  }
  for (const p of parts) {
    if (!s.partAlive(p.partId)) {
      draw(`fire_${(s.tick >> 2) & 3}`, p.offsetX, p.offsetY, 'top');
    } else if (p.offsetY > 0) {
      const pose = s.partInfo?.(p.partId);
      const dx = pose?.dx ?? p.offsetX;
      const dy = pose?.dy ?? p.offsetY;
      const k = (s.tick + p.armorGroup * 7) % 18;
      if (k < 8 || Math.abs(dx - p.offsetX) > 2) {
        draw(`spark_${(k >> 1) & 3}`, dx + Math.sign(dx) * 12, dy + 6, 'over', 0.86, true);
      }
    }
  }
});

export const BOSS_S9_VISUAL_SPEC: BossVisualSpec = {
  bossId: ID, sectorId: 'sec_9_iron_bastion' as BossVisualSpec['sectorId'], layer: 'ground',
  hullSpriteId: sid('v8b_s9_hull'), hullOffsetX: 0, hullOffsetY: 0, splitHulkSpriteId: sid('v8b_s9_wreck'),
  animatedLayers: [], scarLayers: [{ tierSprites: [sid('v8b_s9_dmg_1'), sid('v8b_s9_dmg_2'), sid('v8b_s9_dmg_3')], offsetX: 0, offsetY: 0 }],
  cores, parts, shadowParts: [], trackRuts: [],
  arcSocketOffsets: [[-34, 0], [34, 0], ...sockets.map(([, x, y]) => [x, y] as const)],
  chainBlastPoints: [[-82, 14], [-68, -24], [-52, 24], [-44, -48], [-34, 0], [-30, 44], [-10, -8],
    [10, 8], [30, 44], [34, 0], [44, -48], [52, 24], [68, -24], [82, 14]],
  overlay: v8S9Overlay, hulkWhole: true,
};
