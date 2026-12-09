// Wave 11 v8 audit probe: the guards the Phase 6 removal dropped, re-expressed on the surviving v0.8 path.
// Run: pnpm exec vitest run --config agents/graphics-review/wave11/v8/evidence/probe/vitest.probe.config.ts
import { describe, expect, it } from 'vitest';
import type { BufferImageSource } from 'pixi.js';
import { ENEMY_BULLET, ENEMY_BULLET_HUE_BAND, PLAYER, V04_PRESENTATION, WEAPON, hexToHsv, rgbToHsv } from '@render/palette';
import { ATLAS_GUTTER_PX, createHybridSpriteAtlas } from '@render/sprites/atlas';
import { CORE_SPRITE_IDS, V8_FX_SPRITE_IDS, bakeCoreAtlasSprites, bakeProceduralSprites, type SpriteId } from '@render/sprites/proceduralBakery';

describe('restored: Toaplan Palette Law token pins (old paletteBakery "reserves H 285–335")', () => {
  it('enemy-bullet tokens sit inside the bullet hue band; weapon/player tokens keep their hue families', () => {
    for (const hex of [ENEMY_BULLET.outerGlow, ENEMY_BULLET.body, ENEMY_BULLET.telegraph]) {
      const { h, s, v } = hexToHsv(hex);
      expect(h).toBeGreaterThanOrEqual(ENEMY_BULLET_HUE_BAND.min);
      expect(h).toBeLessThanOrEqual(ENEMY_BULLET_HUE_BAND.max);
      expect(s).toBeGreaterThan(0.25);
      expect(v).toBeGreaterThan(0.3);
    }
    expect(PLAYER.p1.main).toBe(0xd92b2b);
    expect(PLAYER.p2.main).toBe(0xe89b1c);
    for (const hex of Object.values(WEAPON.seeker)) { const { h } = hexToHsv(hex); expect(h).toBeGreaterThanOrEqual(70); expect(h).toBeLessThanOrEqual(82); }
    for (const hex of [WEAPON.flame.deep, WEAPON.flame.outer, WEAPON.flame.mid, WEAPON.flame.bright, WEAPON.flame.core, WEAPON.flame.ring]) { const { h } = hexToHsv(hex); expect(h).toBeGreaterThanOrEqual(4); expect(h).toBeLessThanOrEqual(52); }
    for (const hex of Object.values(WEAPON.flamer)) { const { h } = hexToHsv(hex); expect(h).toBeGreaterThanOrEqual(4); expect(h).toBeLessThanOrEqual(52); }
    expect(hexToHsv(V04_PRESENTATION.aegisCobalt).h).toBeLessThanOrEqual(225);
    expect(hexToHsv(V04_PRESENTATION.aegisCobaltHi).h).toBeLessThanOrEqual(225);
  });
});

describe('restored: v0.8 ordnance warhead (old "with an ice-white warhead")', () => {
  it('every v8_fx_ordnance_* sprite carries >= 2 bright cool warhead/arming px', () => {
    const ord = [...bakeProceduralSprites().values()].filter((s) => s.id.startsWith('v8_fx_ordnance_'));
    expect(ord.length).toBeGreaterThanOrEqual(3);
    for (const o of ord) {
      let n = 0;
      for (let i = 0; i < o.rgba.length; i += 4) {
        if (o.rgba[i + 3]! === 0) continue;
        const { h, s, v } = rgbToHsv(o.rgba[i]!, o.rgba[i + 1]!, o.rgba[i + 2]!);
        if (v >= 0.8 && (s <= 0.15 || (h >= 170 && h <= 230))) n++;
      }
      expect(n, `${o.id} ice-white warhead px`).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('restored: atlas gutter extrusion + non-overlap on the live Core atlas (old bakeryUnits shelf-pack test)', () => {
  it('every packed frame is inset by ATLAS_GUTTER_PX, padded boxes never overlap, and the gutter copies edge texels', () => {
    const hybrid = createHybridSpriteAtlas(bakeCoreAtlasSprites({ includeNormals: false }), { includeNormals: false });
    try {
      const ids = [...CORE_SPRITE_IDS, ...V8_FX_SPRITE_IDS] as SpriteId[];
      const boxes: { id: string; x0: number; y0: number; x1: number; y1: number; src: unknown }[] = [];
      let checkedEdges = 0;
      for (const id of ids) {
        const tex = hybrid.get(id);
        const f = tex.frame;
        const src = tex.source as BufferImageSource;
        expect(f.x, id).toBeGreaterThanOrEqual(ATLAS_GUTTER_PX);
        expect(f.y, id).toBeGreaterThanOrEqual(ATLAS_GUTTER_PX);
        expect(f.x + f.width + ATLAS_GUTTER_PX, id).toBeLessThanOrEqual(src.width);
        expect(f.y + f.height + ATLAS_GUTTER_PX, id).toBeLessThanOrEqual(src.height);
        boxes.push({ id, x0: f.x - ATLAS_GUTTER_PX, y0: f.y - ATLAS_GUTTER_PX, x1: f.x + f.width + ATLAS_GUTTER_PX, y1: f.y + f.height + ATLAS_GUTTER_PX, src });
        const buf = src.resource as Uint8ClampedArray;
        const W = src.width;
        // all four edges: gutter texel == adjacent edge texel
        for (let x = f.x; x < f.x + f.width; x++) {
          for (const [gy, ey] of [[f.y - 1, f.y], [f.y + f.height, f.y + f.height - 1]] as const) {
            const g = (gy * W + x) * 4, e = (ey * W + x) * 4;
            expect([...buf.slice(g, g + 4)], `${id} y-gutter x=${x}`).toEqual([...buf.slice(e, e + 4)]);
          }
        }
        for (let y = f.y; y < f.y + f.height; y++) {
          for (const [gx, ex] of [[f.x - 1, f.x], [f.x + f.width, f.x + f.width - 1]] as const) {
            const g = (y * W + gx) * 4, e = (y * W + ex) * 4;
            expect([...buf.slice(g, g + 4)], `${id} x-gutter y=${y}`).toEqual([...buf.slice(e, e + 4)]);
          }
        }
        checkedEdges++;
      }
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!, b = boxes[j]!;
        if (a.src !== b.src) continue;
        expect(a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0, `gutter overlap ${a.id} vs ${b.id}`).toBe(false);
      }
      expect(checkedEdges).toBe(ids.length);
    } finally {
      hybrid.destroy();
    }
  });
});
