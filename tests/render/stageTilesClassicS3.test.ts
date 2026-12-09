// v0.8 Classic Stage 3 tile terrain (task w3): stage-specific checks on the committed tileset + map from
// `node tools/tilegen/stage/build.mjs classic_s3` (lagoon sea layers, tools/tilegen/stage/seaLagoon.mjs). The generic
// stage checks (palette, pinning, landmarks, runtime blit, RAM) are the classic_s3 row of tests/render/stageTiles.test.ts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLASSIC_SECTORS } from '@content/classic/index';
import type { ScrollSpawnEventDef } from '@content/types';
import { MAP_COLS, SEA_FRAMES, SEA_FOAM, SEA_ZONE, SPECIAL_BASE, locatePixel } from '@render/terrain/stageTiles/geometry';
import { stageTileKit, type StageMapJson, type StageTilesetJson } from '@render/terrain/stageTiles/registry';

const ROOT = new URL('../../', import.meta.url);
const json = <T>(p: string): T => JSON.parse(readFileSync(new URL(p, ROOT), 'utf8')) as T;
const b64 = (s: string): Uint8Array => Uint8Array.from(Buffer.from(s, 'base64'));
const tileset = json<StageTilesetJson & { waterCodes: [number, number] }>('assets/tiles/classic_s3/tileset.json');
const map = json<StageMapJson>('assets/maps/classic_s3.json');
const palette = json<{ sea: string[] }>('assets/palettes/classic_s3.json');
const tiles = b64(tileset.tiles);
const cells = new Uint16Array(b64(map.cells).buffer);
const codeAt = (x: number, worldY: number): number => {
  const { row, col, lx, ly } = locatePixel(x, worldY);
  return tiles[cells[row * MAP_COLS + col]! * 256 + ly * 16 + lx]!;
};
const Z = (zone: number): number => SPECIAL_BASE + zone;
/** Palette code of a sea role (the sea ramp follows shared black: codes 2..21 in the lagoon role order). */
const ROLES = ['SH', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'L0', 'L1', 'L2', 'L3', 'L4', 'R0', 'R1', 'R2', 'R3', 'B0', 'B1', 'F0', 'F1'];
const role = (r: string): number => 2 + ROLES.indexOf(r);
const STAGE_H = map.rows * 16 - 16;
const SEA_PIECES = new Set(['rock_stacks', 'lighthouse_rock', 'sea_fort_ruin', 'beached_wreck', 'atoll_palms', 'watchtower_cay', 'coral_arch_islet']); // p3: varied sea islets

describe('classic_s3 tile terrain (w3)', () => {
  it('is registered with the animated lagoon sea overlay and its own landmark pack', () => {
    const kit = stageTileKit('classic_s3')!;
    expect(kit).not.toBeNull();
    expect(kit.options.animateSea).toBe(true);
    expect(kit.options.glints).toBe(true);
    expect(kit.options.seaTicksPerFrame).toBe(10);
    expect(kit.options.legacyWaterFilter).toBe(false);
    expect(kit.def.landmarks?.spritePrefix).toBe('v8p_lm_s3_');
    expect(tileset.colors.slice(1, 21)).toEqual(palette.sea.map((c) => c.toLowerCase()));
  });

  it('water does not shimmer: deep weave and lagoon change <= 12% of pixels per frame, reef and sandbar are static', () => {
    const pat = b64(tileset.sea.patterns);
    const S = tileset.sea.size * tileset.sea.size;
    const change = (zone: number): number => {
      let worst = 0;
      for (let v = 0; v < tileset.sea.variants; v++) {
        for (let f = 0; f < SEA_FRAMES; f++) {
          const a = ((zone * tileset.sea.variants + v) * SEA_FRAMES + f) * S, b = ((zone * tileset.sea.variants + v) * SEA_FRAMES + ((f + 1) % SEA_FRAMES)) * S;
          let d = 0;
          for (let i = 0; i < S; i++) if (pat[a + i] !== pat[b + i]) d++;
          worst = Math.max(worst, d / S);
        }
      }
      return worst;
    };
    for (const z of [SEA_ZONE.DEEP, SEA_ZONE.DARK, SEA_ZONE.DEEP_SH]) expect(change(z), `zone ${z}`).toBeLessThanOrEqual(0.05);
    expect(change(SEA_ZONE.SHELF)).toBeLessThanOrEqual(0.12);
    for (const z of [SEA_ZONE.REEF, SEA_ZONE.SHELF_SH]) expect(change(z), `zone ${z}`).toBe(0);
  });

  it('zones hold the lagoon motifs: jade ripple, coral heads, sandbar, darker drop-off shadow; foam under-line is L1', () => {
    const pat = b64(tileset.sea.patterns);
    const S = tileset.sea.size * tileset.sea.size;
    const codesOf = (zone: number): Set<number> => new Set(pat.subarray(zone * tileset.sea.variants * SEA_FRAMES * S, (zone + 1) * tileset.sea.variants * SEA_FRAMES * S));
    expect([...codesOf(SEA_ZONE.SHELF)].sort()).toEqual([role('L1'), role('L2'), role('L3')].sort());
    for (const r of ['R1', 'R2', 'R3']) expect(codesOf(SEA_ZONE.REEF).has(role(r)), r).toBe(true);
    expect(codesOf(SEA_ZONE.SHELF_SH)).toEqual(new Set([role('B0'), role('B1')]));
    for (const c of codesOf(SEA_ZONE.DEEP_SH)) expect(c).toBeLessThanOrEqual(role('D3'));
    // foam reach e = lap + 2 is the dark under-line: L1 on the lagoon (Stage 2 uses its deep D3)
    const lut = tileset.sea.lut;
    expect(lut[(SEA_FOAM - SPECIAL_BASE + 3) * 4 + 0]).toBe(role('L1'));
  });

  it('the long sea stretches are never empty outside the cleared boss corridors, and keep a set-piece every 1.5 screens', () => {
    const plain = new Set([Z(SEA_ZONE.DEEP), Z(SEA_ZONE.DARK), Z(SEA_ZONE.DEEP_SH)]);
    for (let y0 = 0; y0 + 360 <= STAGE_H; y0 += 40) {
      // p3 (#19): skip screens covering the cleared Dreadnought boss corridors (direct-boss wy 410..740 & final 360 px wy 3960..4352)
      if ((y0 >= 240 && y0 <= 720) || y0 >= STAGE_H - 600) continue;
      let n = 0, k = 0;
      for (let y = y0; y < y0 + 360; y += 2) for (let x = 0; x < 270; x += 2) { k++; if (!plain.has(codeAt(x, y))) n++; }
      expect(n / k, `screen at ${y0}`).toBeGreaterThanOrEqual(0.08);
    }
    const ys = map.landmarks.map((l) => l.y).sort((a, b) => a - b);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeLessThanOrEqual(540);
    expect(STAGE_H - ys[ys.length - 1]!).toBeLessThanOrEqual(540);
  });

  it('p3 (#19): clears the boss arena corridors of islands/landmarks and never repeats a sea islet', () => {
    const plain = new Set([Z(SEA_ZONE.DEEP), Z(SEA_ZONE.DARK), Z(SEA_ZONE.DEEP_SH)]);
    for (const [y0, y1] of [[430, 740], [STAGE_H - 360, STAGE_H - 16]] as const) {
      for (const l of map.landmarks) {
        expect(l.y > y0 && l.y - l.h < y1, `${l.id} overlaps boss corridor ${y0}..${y1}`).toBe(false);
      }
      let open = 0, total = 0;
      for (let y = y0; y < y1; y += 4) for (let x = 52; x <= 220; x += 4) { total++; if (plain.has(codeAt(x, y))) open++; }
      expect(open / total, `corridor ${y0}..${y1}`).toBeGreaterThanOrEqual(0.98);
    }
    const seaIds = map.landmarks.map((l) => l.id.slice('v8_landmark_'.length)).filter((t) => SEA_PIECES.has(t));
    expect(new Set(seaIds).size, `repeated sea islet in ${seaIds.join(', ')}`).toBe(seaIds.length);
  });

  it('every sea set-piece sits on a shoal: lagoon, reef or lip codes round its centre', () => {
    const shoal = new Set([Z(SEA_ZONE.SHELF), Z(SEA_ZONE.REEF), Z(SEA_ZONE.SHELF_SH), role('L0'), role('L3'), role('B0')]);
    const sea = map.landmarks.filter((l) => SEA_PIECES.has(l.id.slice('v8_landmark_'.length)));
    expect(sea.length).toBeGreaterThanOrEqual(6);
    for (const l of sea) {
      let n = 0, k = 0;
      for (let y = l.y - l.h; y <= l.y; y += 2) for (let x = l.x; x < l.x + l.w; x += 2) { k++; if (shoal.has(codeAt(x, y))) n++; }
      expect(n / k, l.id).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('no set-piece sits on an enemy spawn (ships included)', () => {
    const events: readonly ScrollSpawnEventDef[] = CLASSIC_SECTORS.classic_s3.segments.flatMap((s) => (s.kind === 'scroll_map' ? s.events : []));
    const ground = events.filter((e) => /gunboat|destroyer|cruiser|convoy|battery|turret|depot|bunker|tank/.test(e.enemyId));
    expect(ground.length).toBeGreaterThan(20);
    for (const e of ground) {
      const x = (e.xFracBps * 270) / 10_000;
      const y = e.atScrollPx + 360;
      for (const l of map.landmarks) {
        const dx = Math.max(l.x - x, 0, x - (l.x + l.w));
        const dy = Math.max(l.y - l.h - y, 0, y - l.y);
        expect(Math.hypot(dx, dy), `${l.id} on ${e.enemyId} at ${Math.round(x)},${y}`).toBeGreaterThan(8);
      }
    }
  });
});
