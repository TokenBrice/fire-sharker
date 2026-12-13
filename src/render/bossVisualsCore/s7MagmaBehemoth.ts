import type { BossOverlayLayer, BossOverlaySprite, BossOverlayState, BossVisualSpec } from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';

const sid = (id: string): SpriteId => id as SpriteId;
const ID = 'boss_s7_magma_behemoth';

// Shared by the four late Core rigs. Keep the hot path pooled, as the renderer consumes all
// layers of this list synchronously. Each rig owns its pool and its own local sprite namespace.
type Emit = (name: string, x: number, y: number, layer: BossOverlayLayer, alpha?: number, additive?: boolean) => void;
type Damage = readonly (readonly [x: number, y: number, radius: number, tier: number])[];

export function machineOverlay(
  prefix: string, damage: Damage,
  machinery: (state: Readonly<BossOverlayState>, draw: Emit, fade: number) => void,
): NonNullable<BossVisualSpec['overlay']> {
  const pool: BossOverlaySprite[] = [];
  let list: BossOverlaySprite[];
  let count = 0;
  const draw: Emit = (name, x, y, layer, alpha = 1, additive = false) => {
    const id = sid(prefix + name);
    const sprite = pool[count] ??= { id, x, y, layer, alpha, additive, tint: 0xffffff };
    count++;
    sprite.id = id;
    sprite.x = Math.round(x);
    sprite.y = Math.round(y);
    sprite.layer = layer;
    sprite.alpha = alpha;
    sprite.additive = additive;
    list.push(sprite);
  };
  return (s, out) => {
    list = out;
    count = 0;
    const dead = s.wreckAge >= 0;
    const fade = Math.min(1, Math.max(0, (155 - s.wreckAge) / 30));
    if (!fade) return;
    machinery(s, draw, fade);
    // Wounds are baked into the matching cumulative scar and the split hulk.
    for (let i = 0; i < damage.length; i++) {
      const [x, y, radius, tier] = damage[i]!;
      if (dead ? s.wreckAge < i * 4 : s.scarTier < tier) continue;
      const burning = dead || tier > 1;
      const k = (Math.floor(s.time / 3) + i) & 3;
      if (burning) {
        draw('heat', x, y - 5, 'over', fade * (0.28 + k * 0.05), true);
        draw(`${radius > 6 || dead ? 'blaze' : 'fire'}_${k}`, x, y, 'over', fade);
      }
      for (let j = 0; j < (dead ? 3 : 2); j++) {
        const age = (s.time + i * 13 + j * (dead ? 12 : 18)) % 36;
        const drift = age * 0.16 + Math.sin((age + i * 4) / 5);
        draw(`smoke_${Math.floor(age / 9)}`, x + drift, y - (burning ? 9 : 2) - age * (dead ? 1 : 0.66),
          'over', (1 - age / 36) * (burning ? 0.9 : 0.52) * fade);
      }
    }
  };
}

export const S7_DAMAGE = [
  [-22, -42, 5, 1], [65, 32, 5, 1], [-49, 4, 6, 2], [27, -41, 7, 2],
  [5, 49, 8, 3], [-68, -31, 7, 3], [59, -5, 6, 3],
] as const;
export const S7_TRACKS = [[-86, -41], [86, -41], [-86, 41], [86, 41]] as const;
export const S7_GRATES = [[-21, -51], [21, -51], [-12, 42], [12, 42]] as const;
const parts = (['turret_fl', 'turret_fr', 'kiln_l', 'kiln_r'] as const).map((name, i) => ({
  partId: `${ID}_${name}`, armorGroup: 0, aimsAtPlayer: i < 2,
  offsetX: (i < 2 ? 34 : 44) * (i % 2 ? 1 : -1), offsetY: i < 2 ? 22 : -14,
  liveSpriteId: sid(`v8b_s7_${name}`), wreckedSpriteId: sid(`v8b_s7_turret_wreck_${i % 2}`),
}));

export const v8S7Overlay = machineOverlay('v8b_s7_', S7_DAMAGE, (s, draw, fade) => {
  if (s.wreckAge < 82) draw('shadow', 10, 12, 'shadow', 0.92 * fade);
  if (s.wreckAge >= 0) return;
  for (const [x, y] of S7_GRATES) {
    draw('heat', x, y, 'over', 0.34 + 0.16 * Math.sin(s.time / 9 + x), true);
    const age = (s.time + x + 42) % 32;
    draw('ember', x + Math.sin(age / 4) * 4, y - age * 0.65, 'over', 1 - age / 32, true);
  }
  for (const p of parts) {
    const { partId, offsetX: x, offsetY: y } = p;
    if (!s.partAlive(partId)) {
      draw(`fire_${(s.tick >> 2) & 3}`, x, y, 'top');
    } else if (s.partShutterOpen?.(partId) === false) {
      draw('cover', x, y, 'top');
    } else if (!p.aimsAtPlayer) {
      draw('heat', x, y, 'top', 0.38 + 0.2 * Math.sin(s.time / 6 + x), true);
    }
  }
  draw('heat', 0, 0, 'top', 0.19 + 0.09 * Math.sin(s.time / 7), true);
});

export const BOSS_S7_VISUAL_SPEC: BossVisualSpec = {
  bossId: ID, sectorId: 'sec_7_volcanic_caldera' as BossVisualSpec['sectorId'], layer: 'ground',
  hullSpriteId: sid('v8b_s7_hull'), hullOffsetX: 0, hullOffsetY: 0, splitHulkSpriteId: sid('v8b_s7_wreck'),
  animatedLayers: S7_TRACKS.map(([offsetX, offsetY]) => ({
    offsetX, offsetY, mirrorX: false, placement: 'under_hull', tickShift: 2,
    frames: [0, 1, 2, 3].map(k => sid(`v8b_s7_tread_${k}`)),
  })),
  scarLayers: [{ tierSprites: [sid('v8b_s7_dmg_1'), sid('v8b_s7_dmg_2'), sid('v8b_s7_dmg_3')], offsetX: 0, offsetY: 0 }],
  cores: [{
    corePartId: `${ID}_core`, armorGroup: 0, offsetX: 0, offsetY: 0,
    lockedSpriteId: sid('v8b_s7_core_locked'), baySpriteId: sid('v8b_s7_core_bay'), exposedSpriteId: sid('v8b_s7_core_exposed'),
    shutter: { leftSpriteId: sid('v8b_s7_shutter_l'), rightSpriteId: sid('v8b_s7_shutter_r'), pocketHalfWPx: 15, maxVisibleH2x: 56, retractFactor: 0.84 },
    coreLightRgb: [1, 0.56, 0.16], coreLightRadius2x: 148, coreLightIntensity: 0.58, emitsTelegraph: true,
  }],
  parts, shadowParts: [], overlayDrawsShutteredParts: true,
  trackRuts: [-86, 86].map(offsetX => ({ offsetX, startOffsetY: 63, widthPx: 23, maxLengthPx: 52 })),
  arcSocketOffsets: [[0, 0], [-34, 22], [34, 22], [-44, -14], [44, -14]],
  chainBlastPoints: [[-84, -42], [-82, 36], [-54, -16], [-38, 24], [-24, -50], [-14, 46], [0, -26],
    [10, 44], [24, -52], [34, 22], [48, -16], [82, 40], [86, -38], [0, 0]],
  overlay: v8S7Overlay, hulkWhole: true,
};
