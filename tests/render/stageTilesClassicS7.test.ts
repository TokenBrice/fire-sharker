// v0.8 Classic Stage 7 "Metropolis & Canal" stage tiles (task t7): per-stage visual & readability invariants.
// Checks the committed tileset + map for:
//   - <= 48 authored terrain colours and <= 1700 unique tiles (well within 2 MB RAM budget);
//   - Strong macro value structure: shadowed streets as the dark mass, sunlit terraced roofs as the bright mass,
//     and saturated turquoise-teal canal water in the Grand Canal basin (rows 215..287);
//   - Separation of enemy magenta bullets, all five player weapon shot hues, and silver-steel c7-boss hull from
//     the dominant roof & street palette tones.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLASSIC_STAGE_7 } from '@content/classic/classicStages6to10';
import { CLASSIC_TILEMAPS } from '@content/classic/classicTilemaps';
import { ENEMIES } from '@content/enemies';
import type { ScrollSpawnEventDef } from '@content/types';
import { MAP_COLS, SPECIAL_BASE, locatePixel } from '@render/terrain/stageTiles/geometry';

const ROOT = new URL('../../', import.meta.url);
const json = <T>(p: string): T => JSON.parse(readFileSync(new URL(p, ROOT), 'utf8')) as T;
const tileset = json<{ colors: string[]; tiles: string; waterCodes: [number, number]; tileCount: number }>('assets/tiles/classic_s7/tileset.json');
const map = json<{ cells: string; rows: number; landmarks: { id: string; x: number; y: number }[] }>('assets/maps/classic_s7.json');
const palette = json<{ shared: { black: string }; sea: string[]; city: string[]; accents: string[] }>('assets/palettes/classic_s7.json');
const tiles = Uint8Array.from(Buffer.from(tileset.tiles, 'base64'));
const cellsRaw = Uint8Array.from(Buffer.from(map.cells, 'base64'));
const cells = new Uint16Array(cellsRaw.buffer, 0, cellsRaw.length >> 1);
const SEM = CLASSIC_TILEMAPS.classic_s7;
const COL_W = 270 / 20;

const codeAt = (x: number, worldY: number): number => {
  const { row, col, lx, ly } = locatePixel(x, worldY);
  const r = Math.max(0, Math.min(map.rows - 1, row));
  const c = Math.max(0, Math.min(MAP_COLS - 1, col));
  return tiles[cells[r * MAP_COLS + c]! * 256 + ly * 16 + lx]!;
};
const rgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
const value = (h: string): number => Math.max(...rgb(h));
function oklab(h: string): [number, number, number] {
  const [r, g, b] = rgb(h).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
const dE = (a: string, b: string): number => {
  const p = oklab(a), q = oklab(b);
  return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

describe('classic_s7 stage tiles (Metropolis & Canal)', () => {
  it('stays within 48 terrain colours (3 sub-palettes + black) and 1700 deduplicated tiles', () => {
    expect(tileset.colors.length).toBeLessThanOrEqual(48);
    expect(palette.sea.length).toBeLessThanOrEqual(15);
    expect(palette.city.length).toBeLessThanOrEqual(15);
    expect(palette.accents.length).toBeLessThanOrEqual(15);
    expect(tileset.tileCount).toBeLessThanOrEqual(1700);
  });

  it('keeps shadowed streets as the dark mass and sunlit steel-blue/concrete roofs as the bright mass', () => {
    // Sample urban rows (rows 20..200) on a 4 px sub-grid so rooftops, facades, and streets are all sampled fairly
    const streetVs: number[] = [];
    const roofVs: number[] = [];
    for (let y = 20 * 16; y < 200 * 16; y += 4) {
      const r = y >> 4;
      for (let x = 16; x < 254; x += 4) {
        const col = Math.min(19, Math.floor(x / COL_W));
        const k = Number(SEM.tiles[r * SEM.cols + col]) & 0x7f;
        const c = codeAt(x, y);
        if (c >= SPECIAL_BASE || c < 1) continue;
        const v = value(tileset.colors[c - 1]!);
        if (k === 5 || k === 6) streetVs.push(v);
        else if (k === 11) roofVs.push(v);
      }
    }
    const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
    const pct = (a: number[], p: number) => {
      const s = a.slice().sort((x, y) => x - y);
      return s[Math.floor(p * (s.length - 1))]!;
    };
    expect(streetVs.length).toBeGreaterThan(2000);
    expect(roofVs.length).toBeGreaterThan(2000);
    // Streets sit clearly dark (asphalt + cast shadows); sunlit roofs inside city blocks sit cleanly bright above them
    expect(mean(streetVs)).toBeLessThan(0.32);
    expect(pct(roofVs, 0.75)).toBeGreaterThanOrEqual(0.52);
    expect(pct(roofVs, 0.85)).toBeGreaterThanOrEqual(0.65);
    expect(pct(roofVs, 0.75) - pct(streetVs, 0.5)).toBeGreaterThanOrEqual(0.30);
  });

  it('draws turquoise-teal woven water in the Grand Canal basin (rows 215..287) and solid bridge at rows 15..16', () => {
    // Central canal channel (cols 4..9, rows 220..280) must be animated sea codes (>= SPECIAL_BASE)
    for (let r = 220; r <= 280; r += 5) {
      for (const col of [5, 7, 9]) {
        const c = codeAt(Math.floor((col + 0.5) * COL_W), r * 16 + 8);
        expect(c, `canal r${r} c${col}`).toBeGreaterThanOrEqual(SPECIAL_BASE);
      }
    }
    // Bridge deck at rows 15..16 cols 2..5 must be solid land (not sea!)
    for (const r of [15, 16]) {
      for (const col of [2, 3, 4, 5]) {
        const c = codeAt(Math.floor((col + 0.5) * COL_W), r * 16 + 8);
        expect(c, `bridge r${r} c${col}`).toBeLessThan(SPECIAL_BASE);
      }
    }
  });

  it('keeps strong OKLab separation from enemy magenta bullets, all five player weapons, and silver-steel c7-boss', () => {
    const bulletMagenta = '#ff24c8';
    const spreadAqua = '#40f2ff';
    const flameOrange = '#ff7b1c';
    const beamLime = '#68ff84';
    const seekerGold = '#ffd838';
    const vulcanWhite = '#f4faff';
    const bossSilverBright = '#e4edf4';

    // Every single terrain colour must stay well clear of enemy magenta bullets
    for (const hex of tileset.colors) {
      expect(dE(hex, bulletMagenta), `magenta vs ${hex}`).toBeGreaterThanOrEqual(18);
    }
    // Primary city roof bodies (steel-blue SB2, concrete CN2, shadowed street ST1) must separate cleanly
    // from all five player weapons and the pale silver-steel c7-boss bombers!
    const primarySurfaces = [palette.city[1]!, palette.city[6]!, palette.city[11]!]; // ST1, SB2, CN2
    for (const hex of primarySurfaces) {
      expect(dE(hex, spreadAqua), `aqua spread vs ${hex}`).toBeGreaterThanOrEqual(22);
      expect(dE(hex, flameOrange), `orange flame vs ${hex}`).toBeGreaterThanOrEqual(20);
      expect(dE(hex, beamLime), `lime beam vs ${hex}`).toBeGreaterThanOrEqual(22);
      expect(dE(hex, seekerGold), `gold seeker vs ${hex}`).toBeGreaterThanOrEqual(22);
      expect(dE(hex, vulcanWhite), `white vulcan vs ${hex}`).toBeGreaterThanOrEqual(22);
      expect(dE(hex, bossSilverBright), `c7-boss silver vs ${hex}`).toBeGreaterThanOrEqual(22);
    }
  });

  it('places landmarks across the full metropolis including harbour cranes on the canal', () => {
    expect(map.landmarks.length).toBeGreaterThanOrEqual(10);
    expect(map.landmarks.length).toBeLessThanOrEqual(14);
    expect(map.landmarks.some((l) => l.id === 'v8_landmark_harbour_crane')).toBe(true);
    expect(map.landmarks.some((l) => l.id === 'v8_landmark_clock_tower')).toBe(true);
    expect(map.landmarks.some((l) => l.id === 'v8_landmark_domed_hall')).toBe(true);
    expect(map.landmarks.some((l) => l.id === 'v8_landmark_cathedral_spire')).toBe(false);
  });

  it('places every ground-unit spawn and eastward travel path on streets, plazas, quays, or bridges (never tall rooftops)', () => {
    const events: readonly ScrollSpawnEventDef[] = CLASSIC_STAGE_7.segments.flatMap((s) => (s.kind === 'scroll_map' ? s.events : []));
    const groundEvents = events.filter((e) => e.path === 'scroll_ground');
    expect(groundEvents.length).toBeGreaterThanOrEqual(20);

    // Tall sunlit steel-blue skyscraper roofs (SB2..SB4) are forbidden everywhere; high bright concrete roofs (CN3..CN4)
    // are forbidden across urban districts (y < 214*16), while flat concrete quay decks at the Grand Canal (y >= 214*16) use CN3.
    const steelRoofHexes = new Set([palette.city[6]!, palette.city[7]!, palette.city[8]!].map((h) => h.toLowerCase()));
    const concreteRoofHexes = new Set([palette.city[12]!, palette.city[13]!].map((h) => h.toLowerCase()));

    for (const ev of groundEvents) {
      const moveSpeedFx = ENEMIES[ev.enemyId]?.moveSpeedFx ?? 0;
      const drift = Math.round((360 * moveSpeedFx) / 256);
      for (let i = 0; i < ev.count; i++) {
        const x0 = ((ev.xFracBps + i * ev.xStepBps) * 270) / 10_000;
        const y = ev.atScrollPx + 360;
        const isUrban = y < 214 * 16;
        for (let step = 0; step <= drift; step += 6) {
          const x = Math.min(264, x0 + step);
          const c = codeAt(x, y);
          expect(c, `${ev.enemyId}[${i}] +${step}px @ (${x.toFixed(1)},${y}) not water`).toBeLessThan(SPECIAL_BASE);
          const hex = tileset.colors[c - 1]!.toLowerCase();
          expect(steelRoofHexes.has(hex), `${ev.enemyId}[${i}] +${step}px @ (${x.toFixed(1)},${y}) steel roof ${hex}`).toBe(false);
          if (isUrban) {
            expect(concreteRoofHexes.has(hex), `${ev.enemyId}[${i}] +${step}px @ (${x.toFixed(1)},${y}) concrete roof ${hex}`).toBe(false);
          }
        }
      }
    }
  });
});
