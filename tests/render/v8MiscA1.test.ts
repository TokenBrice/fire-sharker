// Fire Sharker v0.8 (task a1) — unit tests for elite banners (#1), warm-ivory hit-flash (#7),
// dev-only legacy sprite lookup audit (#16), gold medal rim/glint (#17), and rig fixes.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Graphics, Sprite, Texture } from 'pixi.js';
import { ArcadeBannerSystem, miniBossBannerSubtitle, v8FloatingBanner } from '@render/arcadeBanners';
import { drawV8FloatBanner } from '@render/v8FloatBanner';
import {
  resolveHitFlashStyle,
  V8_HIT_FLASH_PEAK_ALPHA,
  V8_HIT_FLASH_REDUCED_PEAK_ALPHA,
  V8_HIT_FLASH_TINT,
} from '@render/v8HitFlash';
import { isV8NativeSpriteId, LEGACY_AUDIT_LAYERS } from '@render/v8LegacyAudit';
import { isInForbiddenBulletBand } from '@render/palette';
import { V8_UNIT_RIGS } from '@render/sprites/v8Packs';
import { createHybridSpriteAtlas, type AtlasBakedInput } from '@render/sprites/atlas';
import type { SimEvent } from '@sim/state/events';
import { decodePng } from '../../tools/gfx/png.mjs';

const ROOT = resolve(__dirname, '../..');

function dummyBaked(id: string, layer: AtlasBakedInput['layer']): AtlasBakedInput {
  return {
    id,
    width: 4,
    height: 4,
    pixelScale: 1,
    anchorX: 0.5,
    anchorY: 0.5,
    layer,
    rgba: new Uint8ClampedArray(4 * 4 * 4).fill(255),
  };
}

describe('v0.8 a1 — #1 Elite / mini-boss banner names, deduplication & vertical spacing', () => {
  it('maps raw enemy_* ids to arcade callsigns and never exposes ENEMY_ prefixes', () => {
    expect(miniBossBannerSubtitle('enemy_classic_heavy_tank', 'classic_s1')).toBe('HEAVY SUPER-TANK');
    expect(miniBossBannerSubtitle('enemy_sky_frigate', 'classic_s10')).toBe('CITADEL ESCORT FRIGATE');
    expect(miniBossBannerSubtitle('enemy_heavy_gunship', 'sec_4_scorched_dune')).toBe('DUNE FORTRESS GUNSHIP');
    expect(miniBossBannerSubtitle('enemy_destroyer', 'classic_s8')).toBe('ARMADA COMMAND DESTROYER');
    expect(miniBossBannerSubtitle('enemy_rail_locomotive', 'sec_3_foundry_rail')).toBe('ARMORED SIEGE LOCOMOTIVE');
    expect(miniBossBannerSubtitle('enemy_glacier_gunship', 'classic_s9')).toBe('PERMAFROST INTERCEPTOR');
    expect(miniBossBannerSubtitle('enemy_custom_walker')).toBe('CUSTOM WALKER');
    expect(miniBossBannerSubtitle('')).toBe('ARMORED COMMANDER');
  });

  it('ingestEvent maps enemy id to display name and deduplicates repeated active miniboss triggers', () => {
    const sys = new ArcadeBannerSystem();
    const ev = { type: 'miniboss_warning', kind: 'enemy_classic_heavy_tank', tick: 100, value: 0, xFx: 0, yFx: 0 } as unknown as SimEvent;
    sys.ingestEvent(ev);
    const v0 = sys.getLayerBanner('L5_ExplosionsPickups', false, false)!;
    expect(v0.kind).toBe('miniboss');
    expect(v0.subtitle).toBe('HEAVY SUPER-TANK');
    expect(v0.subtitle).not.toContain('ENEMY');
    expect(v0.yBottom - v0.yTop).toBeGreaterThanOrEqual(36);

    for (let i = 0; i < 10; i++) sys.step();
    const ageBefore = sys.getLayerBanner('L5_ExplosionsPickups', false, false)!.ageTicks;
    expect(ageBefore).toBe(10);
    // Duplicate trigger for the same active elite must not reset ageTicks or double-fire.
    sys.ingestEvent(ev);
    expect(sys.getLayerBanner('L5_ExplosionsPickups', false, false)!.ageTicks).toBe(10);
  });

  it('drawV8FloatBanner separates caution headline, hazard tape, and subtitle with zero vertical overlap', () => {
    const sys = new ArcadeBannerSystem();
    sys.triggerMiniBoss('enemy_classic_heavy_tank', 'classic_s1');
    for (let i = 0; i < 15; i++) sys.step();
    const view = v8FloatingBanner(sys.getLayerBanner('L5_ExplosionsPickups', false, false)!);

    const rects: { y: number; h: number }[] = [];
    const g = {
      rect(_x: number, y: number, _w: number, h: number) {
        rects.push({ y, h });
        return this;
      },
      fill() {
        return this;
      },
    } as unknown as Graphics;

    const placed: { text: string; y: number; h: number }[] = [];
    const texMap = new Map<object, string>();
    const pool = {
      next(t: Texture) {
        const entry = { text: texMap.get(t) ?? '', y: 0, h: 20 };
        placed.push(entry);
        return {
          height: 20,
          width: 200,
          alpha: 1,
          anchor: { set() {} },
          position: {
            set(_x: number, y: number) {
              entry.y = y;
            },
          },
        } as unknown as Sprite;
      },
    };
    const tex = (text: string) => {
      const tok = { text };
      texMap.set(tok, text);
      return tok as unknown as Texture;
    };

    drawV8FloatBanner(view, g, pool, tex);
    const head = placed.find((p) => p.text === 'CAUTION // ELITE UNIT')!;
    const sub = placed.find((p) => p.text === 'HEAVY SUPER-TANK')!;
    expect(head).toBeDefined();
    expect(sub).toBeDefined();

    const headBottom = head.y + head.h / 2;
    const subTop = sub.y - sub.h / 2;
    // Separate the compact dark snow-contrast backing plate (taller than the 3x2 px hazard tape) from the tape rects.
    const backing = rects.filter((r) => r.h >= 24);
    const tapeRects = rects.filter((r) => r.h < 24);
    expect(backing.length).toBe(1);
    expect(backing[0]!.y).toBeLessThanOrEqual(head.y - head.h / 2);
    expect(backing[0]!.y + backing[0]!.h).toBeGreaterThanOrEqual(sub.y + sub.h / 2);

    const tapeTop = Math.min(...tapeRects.map((r) => r.y));
    const tapeBottom = Math.max(...tapeRects.map((r) => r.y + r.h));

    expect(tapeTop).toBeGreaterThanOrEqual(headBottom);
    expect(subTop).toBeGreaterThan(tapeBottom);
  });
});

describe('v0.8 a1 — #7 Warm-ivory hit-flash tint (reducedFlash aware)', () => {
  it('caps hit-flash to ~36% warm-ivory tint outside the bullet band and keeps reducedFlash gentler', () => {
    expect(
      isInForbiddenBulletBand(
        (V8_HIT_FLASH_TINT >>> 16) & 255,
        (V8_HIT_FLASH_TINT >>> 8) & 255,
        V8_HIT_FLASH_TINT & 255,
      ),
    ).toBe(false);
    expect(V8_HIT_FLASH_PEAK_ALPHA).toBeGreaterThanOrEqual(0.30);
    expect(V8_HIT_FLASH_PEAK_ALPHA).toBeLessThanOrEqual(0.42);
    expect(V8_HIT_FLASH_REDUCED_PEAK_ALPHA).toBeGreaterThanOrEqual(0.16);
    expect(V8_HIT_FLASH_REDUCED_PEAK_ALPHA).toBeLessThan(V8_HIT_FLASH_PEAK_ALPHA);
    const normalPeak = resolveHitFlashStyle(0.9, true, false);
    const reducedPeak = resolveHitFlashStyle(0.4, true, true);
    expect(normalPeak.tint).toBe(V8_HIT_FLASH_TINT);
    expect(normalPeak.alpha).toBeCloseTo(V8_HIT_FLASH_PEAK_ALPHA, 5);
    expect(reducedPeak.tint).toBe(V8_HIT_FLASH_TINT);
    expect(reducedPeak.alpha).toBeCloseTo(V8_HIT_FLASH_REDUCED_PEAK_ALPHA, 5);
    expect(reducedPeak.alpha).toBeLessThan(normalPeak.alpha);
  });
});

describe('v0.8 a1 — #16 Dev-only legacy sprite lookup audit helper', () => {
  it('classifies v8 pack / v8_* ids as native and tracks only unaliased L1-L6 legacy lookups when enabled', () => {
    const packIds = new Set(['custom_pack_sprite']);
    expect(isV8NativeSpriteId('v8s_infantry_squad_0', packIds)).toBe(true);
    expect(isV8NativeSpriteId('v8_fx_exp_md_0', packIds)).toBe(true);
    expect(isV8NativeSpriteId('custom_pack_sprite', packIds)).toBe(true);
    expect(isV8NativeSpriteId('ordnance_missile', packIds)).toBe(false);
    expect(LEGACY_AUDIT_LAYERS.has('L0_Terrain')).toBe(false);
    expect(LEGACY_AUDIT_LAYERS.has('L8_InWorldHUD')).toBe(false);

    const core = new Map<string, AtlasBakedInput>([
      ['ordnance_missile', dummyBaked('ordnance_missile', 'L5_ExplosionsPickups')],
      ['enemy_boss_drone', dummyBaked('enemy_boss_drone', 'L3_AirUnits')],
      ['v8s_boss_drone_0', dummyBaked('v8s_boss_drone_0', 'L3_AirUnits')],
      ['hud_pip', dummyBaked('hud_pip', 'L8_InWorldHUD')],
    ]);
    const atlas = createHybridSpriteAtlas(core, { includeNormals: false });
    atlas.setV8SpriteIds(new Set(['v8s_boss_drone_0']));
    atlas.setAliases(new Map([['enemy_boss_drone', 'v8s_boss_drone_0']]));

    // Disabled by default: zero lookups recorded.
    atlas.entry('ordnance_missile' as never);
    expect(atlas.getLegacyLookups()).toEqual({});

    // Enabled: records unaliased L1-L6 legacy id only.
    atlas.setLegacyLookupTracking(true);
    atlas.entry('ordnance_missile' as never);
    atlas.entry('ordnance_missile' as never);
    atlas.entry('enemy_boss_drone' as never); // aliased -> v8s_boss_drone_0
    atlas.entry('v8s_boss_drone_0' as never); // native v8
    atlas.entry('hud_pip' as never); // L8 -> ignored
    expect(atlas.getLegacyLookups()).toEqual({
      ordnance_missile: { count: 2, layer: 'L5_ExplosionsPickups' },
    });

    atlas.resetLegacyLookups();
    expect(atlas.getLegacyLookups()).toEqual({});
    atlas.destroy();
  });
});

describe('v0.8 a1 — #17 Gold medal dark rim & cool-white glint + rig shadow fix', () => {
  it('all 6 s2-small medal frames include crisp #0b0d1a outline and cool-white glint pixels', () => {
    const manifest = JSON.parse(readFileSync(resolve(ROOT, 'assets/sprites/s2-small/manifest.json'), 'utf8')) as {
      image: string;
      sprites: { id: string; x: number; y: number; w: number; h: number }[];
    };
    const img = decodePng(readFileSync(resolve(ROOT, 'assets/sprites/s2-small', manifest.image)));
    const hex = (r: number, g: number, b: number) => `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
    for (let f = 0; f < 6; f++) {
      const e = manifest.sprites.find((s) => s.id === `v8s_pickup_medal_${f}`)!;
      expect(e).toBeDefined();
      let darkRimPx = 0;
      let coolGlintPx = 0;
      for (let y = 0; y < e.h; y++) {
        for (let x = 0; x < e.w; x++) {
          const i = ((e.y + y) * img.width + e.x + x) * 4;
          if (img.data[i + 3] === 0) continue;
          const c = hex(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!);
          if (c === '#0b0d1a') darkRimPx++;
          if (c === '#d8f4ff' || c === '#eaf2fa') coolGlintPx++;
        }
      }
      expect(darkRimPx, `${e.id} dark rim pixels`).toBeGreaterThanOrEqual(24);
      expect(coolGlintPx, `${e.id} cool-white glint pixels`).toBeGreaterThanOrEqual(8);
    }
  });

  it('enemy_supply_convoy_truck carries a matched lower-right ground contact shadow rig', () => {
    expect(V8_UNIT_RIGS.enemy_supply_convoy_truck?.shadow).toEqual([4, 5]);
  });
});
