// Art-bible suite for the Classic stage terrain kits and decorative landmark packs (S1, S3, S5, S6, S8, S9, S10). The
// STAGES rows hold the shared contract; the describes below hold what only one stage answers to. This suite pins the
// palettes and kit sources; tests/render/stageTiles.test.ts is the only owner of tileset, map and landmark hashes.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLASSIC_STAGE_10 } from '@content/classic/classicStages6to10';
import { CLASSIC_TILEMAPS } from '@content/classic/classicTilemaps';
import { HIGH_CONTRAST_MATRIX } from '@render/filters';
import { applyColorMatrix, COLOR_BLIND_MATRICES, COLOR_BLIND_MODES, type ColorBlindMode, CVD_SIMULATION, ENEMY_BULLET } from '@render/palette';
import { locatePixel, MAP_COLS, SEA_FRAMES, SEA_ZONE, SEA_ZONES } from '@render/terrain/stageTiles/geometry';
import { decodePng } from '../../tools/gfx/png.mjs';
import { ALLOWED, bandLeaks, type Entry, hex, hsv, type Lab, labDist, linear, loadPack, oklab, rgbOf, ROOT, sha } from './support/artBible';

const read = (path: string): Buffer => readFileSync(resolve(ROOT, path));
const json = <T>(path: string): T => JSON.parse(read(path).toString('utf8')) as T;
const b64 = (s: string): Uint8Array => Uint8Array.from(Buffer.from(s, 'base64'));
const flat = (v: unknown): string[] => (typeof v === 'string' ? [v] : Object.values(v as object).flatMap(flat));

/** Palette and kit source hashes; the runtime tilesets, maps and landmark sheets are pinned in stageTiles.test.ts. */
const KIT_PINS: Readonly<Record<string, string>> = {
  'assets/palettes/classic_s1.json': '4a3cfc980295fbb9c829f6a840c8dd6076e587cc00c7c4d27e26a25a07d882b4',
  'assets/tiles/classic_s1/kit.png': 'b8191bd09bf0bf14ff34d6adeb0a48a96410a372239ce92fe34a40fbed83a1c4',
  'assets/tiles/classic_s1/kit.json': 'a4a7bf1f0e393401fe3e7eeda99d47a2d1fbcf5817d62079b3ee5f9678029f58',
  'assets/palettes/classic_s3.json': '9c8efe43dc3a20c846f9f310b8f2e4c45616675555bb2953e7a0ce1402992301',
  'assets/tiles/classic_s3/kit.png': '02b8b3698baf5cd77406c96ca9c64165deb5bbe4552a68e09ed3674ae5c11cc3',
  'assets/tiles/classic_s3/kit.json': '06484812b9934de79839a3b22213ada1c89867891699bb8821e9a034500e4461',
  'assets/tiles/classic_s3/water.png': '02dad84d1fab027c9a1d95221b1b335363ad47a694e36d9a187bc8dbfaa80f1a',
  'assets/tiles/classic_s3/water.json': 'd3ab6bc3af80e9702b72a6b26538e93cfc3ba6a7b4a9453b0452b4828643270d',
  'assets/palettes/classic_s5.json': '75316ac9159bfaa21365517f75541241ebc0ab9464e9d3d2952e9ce85cfa29ee',
  'assets/tiles/classic_s5/kit.png': 'dd68ae6a77d854210c9e25b618687172a4f92f38ef6c6b4152da529ca28d9fda',
  'assets/tiles/classic_s5/kit.json': 'fbd703af373f37eb2a94059918cc9cd343edaa4b04ba1e1942e621aca549f1e7',
  'assets/palettes/classic_s6.json': 'd3a2ddc97413e656f885bd376e149cb5154ea3a25a06b14188b578d293efc798',
  'assets/tiles/classic_s6/kit.png': '6abbb852df990aa97988dd10612de8a0e430239cfff0442aaf93f662f44ebca1',
  'assets/tiles/classic_s6/kit.json': 'c67adbeef1ce501a179c7e825acff3ef93127805e867e82345fe30ffbc05e75a',
  'assets/tiles/classic_s6/dunes.png': 'a7884f976f973a2adf8dac9ef244a3fb3c44f1d29b7acc802c84c17183f8a8c6',
  'assets/tiles/classic_s6/dunes.json': '5cfcbd1662598c28dc509159f766a4abc1a9d9cd5def0fb5fa7894cc80a9c14d',
  'assets/palettes/classic_s8.json': '9c9170d60e4dc5840d0fe99c529e06a6d576115d7586af5fb252e5d7d69f2452',
  'assets/tiles/classic_s8/kit.png': '62b5eaa228da143d87473c892c8fa53686c75ffa747c5daaa42d3d001c63f3d3',
  'assets/tiles/classic_s8/kit.json': 'ab1ac7b4458622544216c5a7c072cbc5a41fd5581acd230bd51769580e878a35',
  'assets/palettes/classic_s9.json': '2e1c2ef4b8c3d2f02259df0e588e6fd431edbc792989231d4f6a6a5332e751d1',
  'assets/tiles/classic_s9/kit.png': '249264b1be67eb953714a3211db85bc44a524137b9bba1e20a9b9ac0316cfbf6',
  'assets/tiles/classic_s9/kit.json': 'cb20fc40d0b2769f584dd4a00e32dfe3ea230ac37d30df42cbcf2695397f6834',
  'assets/palettes/classic_s10.json': 'c3a699d216e2d305cc530ccd3a9c03526606e2b66efeca5015d8467b5c60ef6d',
  'assets/tiles/classic_s10/kit.png': '388cc6b43fe9c5d454bd59f0297fc0418bd393a6623cdc466f69006c77fdda66',
  'assets/tiles/classic_s10/kit.json': '174300096304a20eceb03e03e3f83b133c245108f4fb61a2bad121aa23d22a03',
};

it.each(Object.entries(KIT_PINS))('%s matches its pinned hash', (path, pin) => expect(sha(read(path))).toBe(pin));

// ── Stage table ─────────────────────────────────────────────────────────────────────────────────────────────────────

interface Tile {
  index: number; id: string; x: number; y: number; w: number; h: number; material: string; variant: number; kind: string;
  transitionPair: string | null; maskBits: number | null; corners: Record<string, string> | null; rawSource?: string;
  role?: string; frame?: number; ground?: string;
  macro?: { block: string; row: number; col: number }; block?: { id: string; cols: number; rows: number };
}
interface Kit { image: string; tileCount: number; imageSha256: string; tiles: Tile[] }

interface StageRow {
  readonly dir: string;
  readonly stage: string;
  /** Terrain sub-palettes, dark to light; with the shared black they hold at most 48 colours. */
  readonly subs: readonly string[];
  /** Further palette groups the terrain kit may paint with. */
  readonly kitExtra?: readonly string[];
  /** Complete 16-mask Wang corner sets of the kit. Stages without them ship their kit through the tileset only. */
  readonly wang?: readonly string[];
  /** Pixels a kit tile may leave translucent; default: none, every tile is opaque. */
  readonly clear?: (t: Tile, colour: string, alpha: number) => boolean;
  /** Terrain colours keep OKLab dE >= 12 from enemy bullets in every vision mode (plan §3.3 test 7). */
  readonly bulletSafe?: boolean;
  /** Every landmark (without the `v8p_lm_<sN>_` prefix), or the least number of them. */
  readonly landmarks: readonly string[] | number;
}

const STAGES: readonly StageRow[] = [
  {
    dir: 'classic_s1-landmarks',
    stage: 'classic_s1',
    subs: ['desert', 'rock', 'hardstand'],
    wang: ['sand_rock', 'rock_highrock', 'sand_basalt', 'sand_cracked_earth', 'sand_gully', 'sand_scrub', 'sand_dirt', 'sand_tarmac', 'sand_concrete', 'tarmac_concrete'],
    landmarks: ['control_tower', 'vault_sheds', 'bowsers', 'radar', 'water_tower', 'aircraft_a', 'aircraft_b', 'palms', 'wreck', 'crate_berm'],
  },
  {
    dir: 'classic_s3-landmarks',
    stage: 'classic_s3',
    subs: ['sea', 'vegetation', 'ground'],
    wang: ['lagoon_sand', 'sand_jungle', 'sand_rock'],
    bulletSafe: true,
    landmarks: 8,
  },
  {
    dir: 'classic_s5-landmarks',
    stage: 'classic_s5',
    subs: ['sea', 'olive', 'earth', 'base'],
    wang: ['grass_olive', 'grass_limestone', 'grass_redearth', 'grass_scrub', 'sea_limestone'],
    bulletSafe: true,
    landmarks: ['camo_dump', 'farmhouse', 'helipad', 'hospital_tents', 'hq_villa', 'motor_pool', 'obs_tower', 'water_tank'],
  },
  {
    dir: 'classic_s6-landmarks',
    stage: 'classic_s6',
    subs: ['sand', 'ground', 'oasis'],
    kitExtra: ['structures'],
    wang: ['sand_hardpan', 'sand_reg', 'wadi_sand', 'sand_grass', 'pool_grass'],
    // Overlays: alpha 0 keeps the ground, 128 marks a cast shadow (palette.castShadow remaps the pixel under it).
    clear: (t, colour, a) => t.kind === 'overlay' && (a === 0 || (a === 128 && colour === SHADOW)),
    landmarks: ['hoodoos', 'obelisk', 'palm_grove', 'radar_bastion', 'rock_arch', 'supply_dump', 'temple_ruin', 'tents', 'watchtower', 'well', 'wreck'],
  },
  { dir: 'classic_s8-landmarks', stage: 'classic_s8', subs: ['sea', 'ground'], bulletSafe: true, landmarks: 8 },
  {
    dir: 'classic_s9-landmarks',
    stage: 'classic_s9',
    subs: ['water', 'ice', 'ground'],
    kitExtra: ['snowfx', 'structures'],
    wang: ['ice_snow', 'snow_rock', 'water_snow', 'concrete_snow'],
    // Overlay pipes bake their own shadow tint; floes and overlays leave the ground open.
    clear: (t, colour, a) => (a === 0 && (t.kind === 'decal' || t.ground === 'overlay')) || (t.ground === 'overlay' && colour === '#0b4378' && a === 178),
    landmarks: ['silo_a', 'silo_b', 'pump_station', 'derrick', 'mast', 'supply_huts', 'snowcat_wreck', 'nunatak'],
  },
  { dir: 'classic_s10-landmarks', stage: 'classic_s10', subs: ['sea', 'masonry', 'iron'], bulletSafe: true, landmarks: 8 },
];

/** The one landmark cast shadow: #0b0d1a at alpha 150. */
const SHADOW = '#0b0d1a';
const MASKS = [...Array(16).keys()];
const vOf = (c: string): number => hsv(...rgbOf(c))[2];

function loadStage(stage: string) {
  const row = STAGES.find((s) => s.stage === stage)!;
  const pal = json<Record<string, unknown>>(`assets/palettes/${stage}.json`);
  const colours = (...groups: readonly string[]) => groups.flatMap((g) => flat(pal[g])).map((c) => c.toLowerCase());
  const sub = (name: string) => colours(name);
  const terrain = [SHADOW, ...colours(...row.subs)];
  /** Terrain plus everything the kit and the landmarks may add to it. */
  const all = new Set([...terrain, ...colours(...(row.kitExtra ?? []), ...('structures' in pal ? ['structures'] : []))]);
  return { pal, colours, sub, terrain, all };
}
function loadSheet(dir: string, image: string) {
  const img = decodePng(read(`${dir}/${image}`));
  /** [colour, alpha] at a sheet pixel. */
  const at = (x: number, y: number): readonly [string, number] => {
    const i = (y * img.width + x) * 4;
    return [hex(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!), img.data[i + 3]!];
  };
  return { width: img.width, height: img.height, at };
}
function loadKit(stage: string) {
  const dir = `assets/tiles/${stage}`;
  const kit = json<Kit>(`${dir}/kit.json`);
  const sheet = loadSheet(dir, kit.image);
  const at = (t: Tile, x: number, y: number) => sheet.at(t.x + x, t.y + y);
  const count = (test: (t: Tile) => boolean) => kit.tiles.filter(test).length;
  return { kit, sheet, at, count };
}
function* tilePixels(t: Tile): Generator<readonly [number, number]> {
  for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) yield [x, y];
}

/** One pass over a landmark: body colours, shadow tints and where the shadow lies relative to the body. */
function landmarkAudit(dir: string, e: Entry) {
  const { px } = loadPack(dir);
  const cols = new Set<string>(), tints = new Set<string>();
  let body = 0, bx = 0, by = 0, shadow = 0, sx = 0, sy = 0, lowerRight = 0, edge = 0, dark = 0;
  for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
    const [r, g, b, a] = px(e, x, y);
    if (a === 0) continue;
    const c = hex(r, g, b);
    if (a < 255) {
      tints.add(`${c}@${a}`);
      shadow++; sx += x; sy += y;
      if (x > e.w / 2 || y > e.h / 2) lowerRight++;
      continue;
    }
    cols.add(c);
    body++; bx += x; by += y;
    if ([[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => px(e, x + dx!, y + dy!)[3] < 255)) { edge++; if (vOf(c) < 0.22) dark++; }
  }
  return {
    cols, tints, body, shadow, lowerRightFrac: lowerRight / shadow, darkEdgeFrac: dark / edge,
    /** Shadow centroid minus body centroid. */
    offset: [sx / shadow - bx / body, sy / shadow - by / body] as const,
  };
}

type Path = 'raw' | ColorBlindMode | 'high_contrast';
/** What a viewer of `path` perceives: dichromats through the Machado simulation; `filtered` = the display filter the game
 *  applies to terrain layers in that mode (bullets are never filtered). Same method as bulletContrast.test.ts. */
function perceive([r, g, b]: Lab, path: Path, filtered = false): Lab {
  if (filtered && path !== 'raw') [r, g, b] = applyColorMatrix(path === 'high_contrast' ? HIGH_CONTRAST_MATRIX : COLOR_BLIND_MATRICES[path], r, g, b);
  const v: Lab = [linear(r), linear(g), linear(b)];
  if (path === 'raw' || path === 'high_contrast') return oklab(v);
  const m = CVD_SIMULATION[path];
  const row = (i: number) => Math.min(1, Math.max(0, m[i]! * v[0] + m[i + 1]! * v[1] + m[i + 2]! * v[2]));
  return oklab([row(0), row(3), row(6)]);
}

describe.each(STAGES)('$stage palette and landmarks', (row) => {
  const { stage, dir } = row;
  const { pal, terrain, all } = loadStage(stage);
  const pack = loadPack(dir);
  const { manifest, sheet } = pack;

  it('palette: <= 48 terrain colours with the shared black, nothing in the bullet band under any audit path', () => {
    expect(pal.stage).toBe(stage);
    expect(flat(pal.shared).map((c) => c.toLowerCase())).toEqual([SHADOW]);
    expect(new Set(terrain).size).toBeLessThanOrEqual(48);
    expect(bandLeaks(all)).toEqual([]);
  });

  it('landmark pack: listed, schema v1, decorative L0 set-pieces at pixelScale 1', () => {
    expect(json<{ packs: string[] }>('assets/sprites/packs.json').packs).toContain(dir);
    expect(manifest.version).toBe(1);
    const prefix = `v8p_lm_${stage.replace('classic_', '')}_`;
    for (const e of manifest.sprites) {
      expect(e.id.startsWith(prefix), e.id).toBe(true);
      expect(e, e.id).toMatchObject({ anchorX: 0, anchorY: 0, layer: 'L0_Terrain', pixelScale: 1, silhouette: false });
      expect(e.tags, e.id).toEqual(expect.arrayContaining(['landmark', 'decorative', stage]));
      expect(e.x + e.w <= sheet.width && e.y + e.h <= sheet.height, e.id).toBe(true);
    }
    if (typeof row.landmarks === 'number') expect(manifest.sprites.length).toBeGreaterThanOrEqual(row.landmarks);
    else expect(manifest.sprites.map((e) => e.id).sort()).toEqual(row.landmarks.map((t) => prefix + t).sort());
  });

  it('landmarks: <= 16 palette colours, one baked #0b0d1a @ 150 shadow, no bullet band', () => {
    // Stage 1 and 6 set-pieces may also use the unit ramps.
    const allowed = new Set([...all, ...(stage === 'classic_s1' || stage === 'classic_s6' ? ALLOWED : [])]);
    for (const e of manifest.sprites) {
      const st = landmarkAudit(dir, e);
      expect(st.cols.size, `${e.id} colours`).toBeLessThanOrEqual(16);
      expect([...st.cols].filter((c) => !allowed.has(c)), `${e.id} off-palette`).toEqual([]);
      expect(bandLeaks(st.cols), `${e.id} bullet band`).toEqual([]);
      expect([...st.tints], `${e.id} shadow`).toEqual([`${SHADOW}@150`]);
      expect(st.shadow, `${e.id} shadow px`).toBeGreaterThan(20);
    }
  });
});

describe.each(STAGES.filter((s) => s.bulletSafe))('$stage bullet separation', ({ stage }) => {
  const { terrain } = loadStage(stage);

  it.each(['raw', ...COLOR_BLIND_MODES, 'high_contrast'] as const)('enemy bullets differ from every terrain colour by OKLab dE >= 12 (%s)', (path) => {
    for (const bullet of [ENEMY_BULLET.body, ENEMY_BULLET.outerGlow]) {
      const seen = perceive([bullet >> 16, (bullet >> 8) & 255, bullet & 255], path);
      for (const c of terrain) expect(labDist(seen, perceive(rgbOf(c), path, true)), c).toBeGreaterThanOrEqual(12);
    }
  });
});

describe.each(STAGES.filter((s) => s.wang))('$stage terrain kit', (row) => {
  const { stage } = row;
  const { colours, terrain } = loadStage(stage);
  const { kit, sheet, at } = loadKit(stage);

  it('index: v1, 16 px tiles on the sheet grid at pixelScale 1, unique ids', () => {
    expect(kit).toMatchObject({ version: 1, stage, palette: `assets/palettes/${stage}.json`, image: 'kit.png', tileSize: 16, pixelScale: 1 });
    expect(kit.tileCount).toBe(kit.tiles.length);
    expect(new Set(kit.tiles.map((t) => t.id)).size).toBe(kit.tiles.length);
    kit.tiles.forEach((t, i) => {
      expect(t.index).toBe(i);
      expect([t.x, t.y, t.w, t.h].map((v) => v % 16), t.id).toEqual([0, 0, 0, 0]);
      if (t.kind !== 'decal') expect([t.w, t.h], t.id).toEqual([16, 16]); // Stage 9 ice floes span several cells
      expect(t.x + t.w <= sheet.width && t.y + t.h <= sheet.height, t.id).toBe(true);
    });
  });

  it('every pixel is an opaque palette colour, or translucent where the kit allows it', () => {
    const allowed = new Set([...terrain, ...colours(...(row.kitExtra ?? []))]);
    const bad: string[] = [];
    for (const t of kit.tiles) for (const [x, y] of tilePixels(t)) {
      const [c, a] = at(t, x, y);
      if (a === 255 ? !allowed.has(c) : !row.clear?.(t, c, a)) bad.push(`${t.id}@${x},${y} ${c}@${a}`);
    }
    expect(bad).toEqual([]);
  });

  it('Wang corner sets are complete and their corners match maskBits', () => {
    for (const pair of row.wang!) {
      const set = kit.tiles.filter((t) => t.kind === 'transition' && t.transitionPair === pair);
      expect(set.map((t) => t.maskBits).sort((a, b) => a! - b!), pair).toEqual(MASKS);
      for (const t of set) {
        const corner = (bit: number) => (t.maskBits! & bit ? 'upper' : 'lower');
        expect(t.corners, t.id).toEqual({ NW: corner(1), NE: corner(2), SW: corner(4), SE: corner(8) });
      }
    }
  });
});

/** Coded sea patterns change at most 12% of their pixels per frame step; `still` zones never move. */
function expectCalmSea(stage: string, still: readonly number[]): void {
  const { sea } = json<{ sea: { size: number; variants: number; patterns: string } }>(`assets/tiles/${stage}/tileset.json`);
  const pat = b64(sea.patterns), n = sea.size * sea.size;
  expect(pat.length).toBe(SEA_ZONES * sea.variants * SEA_FRAMES * n);
  for (let z = 0; z < SEA_ZONES; z++) for (let v = 0; v < sea.variants; v++) for (let f = 0; f < SEA_FRAMES; f++) {
    const base = (z * sea.variants + v) * SEA_FRAMES;
    let diff = 0;
    for (let i = 0; i < n; i++) if (pat[(base + f) * n + i] !== pat[(base + ((f + 1) % SEA_FRAMES)) * n + i]) diff++;
    expect(diff / n, `z${z} v${v} f${f}`).toBeLessThanOrEqual(still.includes(z) ? 0 : 0.12);
  }
}

// ── Stage 1: desert airbase ─────────────────────────────────────────────────────────────────────────────────────────

describe('classic_s1 desert airbase', () => {
  const { pal, sub, terrain } = loadStage('classic_s1');
  const [desert, rock, hard] = [sub('desert'), sub('rock'), sub('hardstand')];
  const { kit, at, count } = loadKit('classic_s1');

  it('palette: ordered sub-palettes of <= 15, no duplicates, materials >= 0.2 V apart, sand bright and calm', () => {
    expect(pal.order).toEqual(['desert', 'rock', 'hardstand']);
    for (const s of [desert, rock, hard]) expect(s.length).toBeLessThanOrEqual(15);
    expect(new Set(terrain).size).toBe(terrain.length);
    const sand = vOf(desert[3]!), tarmac = vOf(hard[2]!), concrete = vOf(hard[5]!);
    expect(sand).toBeGreaterThanOrEqual(0.7);
    expect(sand).toBeLessThanOrEqual(0.88);
    const others = { dirt: vOf(desert[6]!), clay: vOf(desert[9]!), rock: vOf(rock[3]!), scrub: vOf(rock[7]!), tarmac, concrete };
    for (const [m, v] of Object.entries(others)) expect(sand - v, `sand vs ${m}`).toBeGreaterThanOrEqual(0.2 - 1e-9);
    expect(Math.abs(concrete - tarmac)).toBeGreaterThanOrEqual(0.2);
    // Ramps step where adjacent tones meet.
    for (const [a, b] of [[desert[2], desert[3]], [rock[2], rock[3]], [rock[3], rock[4]], [hard[1], hard[2]], [hard[4], hard[5]], [hard[5], hard[6]]]) {
      expect(Math.abs(vOf(a!) - vOf(b!))).toBeGreaterThanOrEqual(0.08);
    }
  });

  it('kit: every base material, PixelLab organic transitions, runway / taxiway / apron markings', () => {
    const bases = (m: string) => count((t) => t.kind === 'base' && t.material === m);
    expect(bases('sand')).toBe(4);
    for (const m of ['rock', 'cracked_earth', 'scrub', 'dirt', 'tarmac', 'concrete']) expect(bases(m), m).toBeGreaterThanOrEqual(1);
    for (const p of ['sand_rock', 'rock_highrock', 'sand_basalt', 'sand_cracked_earth', 'sand_gully', 'sand_scrub', 'sand_dirt']) {
      for (const t of kit.tiles.filter((e) => e.transitionPair === p)) expect(t.rawSource, t.id).toMatch(/^(k1_ts_|p2_s1_ts_)/);
    }
    const ids = kit.tiles.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining([
      'rwy_centre_dash', 'rwy_edge_w', 'rwy_edge_e', 'rwy_threshold', 'rwy_chevron', 'twy_centre_v', 'twy_hold_short', 'apron_stand', 'kerb_n', 'rwy_crater_nw',
    ]));
  });

  it('sand is a calm mass: >= 85% base tone, only ripple tones', () => {
    for (const t of kit.tiles.filter((e) => e.material === 'sand')) {
      const px = [...tilePixels(t)].map(([x, y]) => at(t, x, y)[0]);
      for (const c of px) expect(desert.slice(2, 5), t.id).toContain(c);
      expect(px.filter((c) => c === desert[3]).length / 256, t.id).toBeGreaterThanOrEqual(0.85);
    }
  });

  it('cliffs cast their shadow to the lower right: sand below rock is darker than sand above it', () => {
    const shaded = (id: string) => {
      const t = kit.tiles.find((e) => e.id === id)!;
      return [...tilePixels(t)].filter(([x, y]) => desert.slice(0, 2).includes(at(t, x, y)[0])).length;
    };
    const north = shaded('wang_sand_rock_m03'), south = shaded('wang_sand_rock_m12'); // rock in the north / south half
    expect(north).toBeGreaterThanOrEqual(48); // >= 3 rows of hard shadow below the cliff
    expect(south).toBeLessThan(north / 4);
  });

  it('landmark shadows sit lower-right of the body, and no body wears a full black ring', () => {
    for (const e of loadPack('classic_s1-landmarks').manifest.sprites) {
      const st = landmarkAudit('classic_s1-landmarks', e);
      expect(Math.min(...st.offset), `${e.id} shadow offset`).toBeGreaterThan(0.5);
      expect(st.darkEdgeFrac, e.id).toBeLessThan(0.9);
    }
  });
});

// ── Stage 3: tropical archipelago ───────────────────────────────────────────────────────────────────────────────────

describe('classic_s3 archipelago', () => {
  const { sub } = loadStage('classic_s3');
  const { kit, at, count } = loadKit('classic_s3');
  const macro = new Map(kit.tiles.filter((t) => t.kind === 'macro').map((t) => [`${t.macro!.row}${t.macro!.col}`, t]));

  it('deep water is saturated', () => {
    for (const c of sub('sea').slice(0, 5)) expect(hsv(...rgbOf(c))[1], c).toBeGreaterThanOrEqual(0.65);
  });

  it('kit: sand, wet sand, jungle, rock, coral, pier and gun platform, and a 3x3 jungle macro block', () => {
    for (const [m, min] of Object.entries({ sand: 3, wet_sand: 1, jungle: 4, rock: 1, coral: 1, pier_planks: 2, gun_platform: 3 })) {
      expect(count((t) => t.material === m && t.kind !== 'transition'), m).toBeGreaterThanOrEqual(min);
    }
    expect(count((t) => t.kind === 'macro')).toBe(9);
    expect([...macro.keys()].sort()).toEqual(['00', '01', '02', '10', '11', '12', '20', '21', '22']);
  });

  it('the jungle macro block is seamless: wrapped edges differ no more than its interior', () => {
    const luma = (x: number, y: number) => {
      const [wx, wy] = [x % 48, y % 48];
      const [r, g, b] = rgbOf(at(macro.get(`${wy >> 4}${wx >> 4}`)!, wx % 16, wy % 16)[0]);
      return 0.3 * r + 0.59 * g + 0.11 * b;
    };
    const MACRO = [...Array(48).keys()];
    /** Mean neighbour difference across the column and row boundary after `c`. */
    const seam = (c: number) => MACRO.reduce((s, k) => s + Math.abs(luma(c, k) - luma(c + 1, k)) + Math.abs(luma(k, c) - luma(k, c + 1)), 0) / 96;
    const inner = MACRO.slice(0, 47).reduce((s, c) => s + seam(c), 0) / 47;
    expect(seam(47)).toBeLessThanOrEqual(inner * 1.5);
  });

  interface Block { id: string; zone: string; variant: number; frame: number; x: number; y: number }
  const water = json<{ pattern: number; variants: number; frames: number; zones: string[]; blocks: Block[] }>('assets/tiles/classic_s3/water.json');
  const sheet = loadSheet('assets/tiles/classic_s3', 'water.png');
  const block = (z: string, v: number, f: number) => water.blocks.find((b) => b.zone === z && b.variant === v && b.frame === f)!;
  const wpx = (b: Block, x: number, y: number) => sheet.at(b.x + x, b.y + y)[0];

  it('water sheet: zones x variants x frames blocks of 48 px on the sea palette', () => {
    expect(water.pattern).toBe(48);
    expect(water.blocks).toHaveLength(water.zones.length * water.variants * water.frames);
    const sea = new Set(sub('sea'));
    for (const b of water.blocks) for (let y = 0; y < 48; y += 3) for (let x = 0; x < 48; x += 3) expect(sea.has(wpx(b, x, y)), `${b.id}@${x},${y}`).toBe(true);
  });

  it('water moves without shimmer: <= 12% of pixels per frame step; reef and sandbar are static', () => {
    for (const z of water.zones) for (let v = 0; v < water.variants; v++) for (let f = 0; f < water.frames; f++) {
      const a = block(z, v, f), b = block(z, v, (f + 1) % water.frames);
      let diff = 0;
      for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) if (wpx(a, x, y) !== wpx(b, x, y)) diff++;
      expect(diff / 2304, `${z} v${v} f${f}`).toBeLessThanOrEqual(z === 'reef' || z === 'bar' ? 0 : 0.12);
    }
  });

  it('water variants are interchangeable: identical block borders per zone and frame', () => {
    for (const z of ['deep', 'lagoon']) for (let f = 0; f < water.frames; f++) for (let v = 1; v < water.variants; v++) {
      const a = block(z, 0, f), b = block(z, v, f);
      for (let k = 0; k < 48; k++) for (const [x, y] of [[0, k], [47, k], [k, 0], [k, 47]] as const) expect(wpx(b, x, y), `${z} v${v} f${f} (${x},${y})`).toBe(wpx(a, x, y));
    }
  });
});

// ── Stage 5: olive military complex ─────────────────────────────────────────────────────────────────────────────────

describe('classic_s5 olive complex', () => {
  const { sub, terrain, colours } = loadStage('classic_s5');
  const { count } = loadKit('classic_s5');

  it('palette: 45 terrain colours and saturated deep moat water', () => {
    expect(terrain).toHaveLength(45);
    for (const c of sub('sea').slice(0, 5)) expect(hsv(...rgbOf(c))[1], c).toBeGreaterThanOrEqual(0.65);
  });

  it('kit: every organic material, and the 3x3 olive orchard macro block', () => {
    for (const [m, min] of Object.entries({ drygrass: 4, olive: 9, limestone: 4, redearth: 3, scrub: 3 })) {
      expect(count((t) => t.material === m && t.kind !== 'transition'), m).toBeGreaterThanOrEqual(min);
    }
    expect(count((t) => t.kind === 'macro' && t.macro?.block === 'olive_orchard')).toBe(9);
  });

  it('hospital tents are olive canvas without brick red', () => {
    const { cols } = landmarkAudit('classic_s5-landmarks', loadPack('classic_s5-landmarks').byId.get('v8p_lm_s5_hospital_tents')!);
    expect(cols.has(sub('olive')[2]!)).toBe(true);
    const brick = (json<{ structures: { brick_red: string[] } }>('assets/palettes/classic_s5.json')).structures.brick_red.map((c) => c.toLowerCase());
    expect(colours('structures')).toEqual(expect.arrayContaining(brick));
    expect(brick.filter((c) => cols.has(c))).toEqual([]);
  });
});

// ── Stage 6: dunes maze ─────────────────────────────────────────────────────────────────────────────────────────────

describe('classic_s6 dunes maze', () => {
  const { pal, sub, colours, terrain } = loadStage('classic_s6');
  const painted = [...terrain, ...colours('structures')];
  const castShadow = pal.castShadow as Record<string, string>;
  const { kit, sheet, at, count } = loadKit('classic_s6');

  it('palette: 48 unique authored colours at most, sub-palettes of <= 15, bright dune body', () => {
    expect(new Set(painted).size).toBe(painted.length);
    expect(painted.length).toBeLessThanOrEqual(48);
    for (const s of ['sand', 'ground', 'oasis']) expect(sub(s).length, s).toBeLessThanOrEqual(15);
    for (const c of sub('sand').slice(3, 6)) {
      expect(vOf(c), c).toBeGreaterThanOrEqual(0.72);
      expect(vOf(c), c).toBeLessThanOrEqual(0.9);
    }
  });

  it('cast-shadow remaps stay inside the palette and never brighten', () => {
    for (const [from, to] of Object.entries(castShadow)) {
      expect(painted).toContain(from.toLowerCase());
      expect(painted).toContain(to.toLowerCase());
      expect(vOf(to), `${from} -> ${to}`).toBeLessThanOrEqual(vOf(from));
    }
  });

  it('kit sheet is a dense 16-column grid', () => {
    expect([sheet.width, sheet.height]).toEqual([256, Math.ceil(kit.tileCount / 16) * 16]);
    kit.tiles.forEach((t, i) => expect([t.x, t.y], t.id).toEqual([(i % 16) * 16, (i >> 4) * 16]));
  });

  it('kit has the full vocabulary: bases, ridge pieces, both wall styles, courts, shadow strips, drifts', () => {
    const bases = (m: string) => count((t) => t.kind === 'base' && t.material === m);
    for (const m of ['hardpan', 'reg', 'wadi', 'grass', 'pool']) expect(bases(m), m).toBeGreaterThan(0);
    expect(bases('sand')).toBe(4);
    expect(count((t) => t.material === 'ridge_crest')).toBeGreaterThanOrEqual(4);
    expect(count((t) => t.material === 'slip_face')).toBeGreaterThanOrEqual(1);
    expect(count((t) => t.material === 'sand_drift')).toBeGreaterThanOrEqual(4);
    const masks = (test: (t: Tile) => boolean) => kit.tiles.filter(test).map((t) => t.maskBits).sort((a, b) => a! - b!);
    for (const kind of ['wall', 'overlay']) {
      for (const style of ['rampart', 'trench']) {
        const of = (role: string) => (t: Tile) => t.kind === kind && t.material === style && t.role === role;
        expect(masks(of('wang')), `${kind} ${style}`).toEqual(MASKS);
        for (const d of ['n', 's', 'e', 'w']) expect(count(of(`end_${d}`)), `${kind} ${style} end_${d}`).toBe(2);
        for (const axis of ['h', 'v']) expect(count(of(`gate_${axis}`)), `${kind} ${style} gate_${axis}`).toBe(4);
      }
      expect(masks((t) => t.kind === kind && t.role === 'court'), `${kind} court`).toEqual(MASKS.slice(1));
    }
    expect(new Set(kit.tiles.filter((t) => t.kind === 'shadow').map((t) => t.variant))).toEqual(new Set([6, 8, 10]));
  });

  it('raised ramparts cast a hard lower-right shadow onto the sand', () => {
    const colourAt = (id: string) => at(kit.tiles.find((t) => t.id === id)!, 10, 10)[0];
    expect(castShadow[colourAt('sand_v0')]).toBe(colourAt('wall_rampart_m01'));
  });

  it('no tile is more than 10% checkerboard dither', () => {
    for (const t of kit.tiles) {
      const p = (x: number, y: number) => at(t, x, y).join();
      let n = 0;
      for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) {
        const c = p(x, y), q = p(x - 1, y);
        if (q === c || p(x + 1, y) !== q || p(x, y - 1) !== q || p(x, y + 1) !== q) continue;
        if (p(x - 1, y - 1) === c && p(x + 1, y + 1) === c && p(x - 1, y + 1) === c && p(x + 1, y - 1) === c) n++;
      }
      expect(n / 256, t.id).toBeLessThanOrEqual(0.1);
    }
  });

  it('dune stamps are large forms (60-140 px) drawn only in the dune sand ramp', () => {
    const { stamps } = json<{ stamps: { id: string; x: number; y: number; w: number; h: number }[] }>('assets/tiles/classic_s6/dunes.json');
    const dunes = loadSheet('assets/tiles/classic_s6', 'dunes.png');
    const ramp = sub('sand').slice(0, 8);
    expect(stamps.length).toBeGreaterThanOrEqual(6);
    for (const s of stamps) {
      expect(Math.max(s.w, s.h), s.id).toBeGreaterThanOrEqual(60);
      expect(Math.max(s.w, s.h), s.id).toBeLessThanOrEqual(140);
      expect(s.x + s.w <= dunes.width && s.y + s.h <= dunes.height, s.id).toBe(true);
      let opaque = 0;
      for (let y = s.y; y < s.y + s.h; y++) for (let x = s.x; x < s.x + s.w; x++) {
        const [c, a] = dunes.at(x, y);
        if (a === 0) continue;
        if (a !== 255 || !ramp.includes(c)) expect.fail(`${s.id}@${x},${y} expected opaque sand, got ${c}@${a}`);
        opaque++;
      }
      expect(opaque, s.id).toBeGreaterThan(400);
    }
  });

  it('landmarks are solid set-pieces with a lower-right shadow, and the manifest records the sheet digest', () => {
    const { manifest, pngRaw } = loadPack('classic_s6-landmarks');
    expect(manifest.imageSha256).toBe(sha(pngRaw));
    for (const e of manifest.sprites) {
      const st = landmarkAudit('classic_s6-landmarks', e);
      expect(st.body, e.id).toBeGreaterThan(300);
      expect(st.shadow, e.id).toBeGreaterThan(60);
      expect(st.lowerRightFrac, e.id).toBeGreaterThan(0.6);
    }
  });
});

// ── Stage 8: reef armada ────────────────────────────────────────────────────────────────────────────────────────────

describe('classic_s8 reef armada', () => {
  it('deep weave is midnight cobalt: saturated, and bluer than Stage 3', () => {
    for (const c of loadStage('classic_s8').sub('sea').slice(0, 5)) {
      const [h, s] = hsv(...rgbOf(c));
      expect(s, c).toBeGreaterThanOrEqual(0.85);
      expect(h, c).toBeGreaterThanOrEqual(212);
    }
  });

  it('sea animates without shimmer; reef and sandbar zones are static', () => expectCalmSea('classic_s8', [SEA_ZONE.REEF, SEA_ZONE.SHELF_SH]));

  it('config and tileset sources use the classic_s8 kit, never classic_s3', () => {
    const config = read('tools/tilegen/stage/configs/classic_s8.mjs').toString('utf8');
    expect(config).toContain('assets/tiles/classic_s8/kit.json');
    expect(config).not.toContain('assets/tiles/classic_s3');
    expect(json<{ sources: string[] }>('assets/tiles/classic_s8/tileset.json').sources.join(' ')).not.toContain('classic_s3');
  });

  it('the landmark manifest records the digest of the committed sheet', () => {
    const { manifest, pngRaw } = loadPack('classic_s8-landmarks');
    expect(manifest.imageSha256).toBe(sha(pngRaw));
  });
});

// ── Stage 9: glacier pipe ───────────────────────────────────────────────────────────────────────────────────────────

describe('classic_s9 glacier pipe', () => {
  const { sub } = loadStage('classic_s9');
  const { kit, count } = loadKit('classic_s9');

  it('palette: sub-palettes of <= 15; snow is a calm cool grey-white, ice shadows stay blue', () => {
    for (const s of ['water', 'ice', 'ground']) expect(sub(s).length, s).toBeLessThanOrEqual(15);
    const snow = sub('ice').slice(0, 6), ice = sub('ice').slice(6);
    for (const c of snow.slice(4)) {
      expect(vOf(c), c).toBeGreaterThanOrEqual(0.78);
      expect(vOf(c), c).toBeLessThanOrEqual(0.86);
    }
    expect(vOf(sub('snowfx')[0]!), 'drift crest').toBeLessThanOrEqual(0.9);
    for (const c of snow) expect(hsv(...rgbOf(c))[1], c).toBeLessThan(0.55);
    for (const c of [...snow.slice(0, 3), ...ice]) {
      const [h] = hsv(...rgbOf(c));
      expect(h > 185 && !(h >= 280 && h <= 340), `${c} hue ${h}`).toBe(true);
    }
  });

  it('kit: organic bases, complete multi-tile blocks, 4-frame fjord weave and its dark zone', () => {
    const bases = (m: string) => count((t) => t.kind === 'base' && t.material === m);
    const blocks = (id: string) => count((t) => t.block?.id.startsWith(id) === true);
    for (const [m, min] of Object.entries({ snow: 4, bare_ice: 3, rock: 1 })) expect(bases(m), m).toBeGreaterThanOrEqual(min);
    for (const id of ['sastrugi', 'crevasse']) expect(blocks(id), id).toBeGreaterThanOrEqual(9);
    expect(count((t) => t.material === 'ice_floe')).toBeGreaterThanOrEqual(4);
    for (const { id, block, frame = 0 } of kit.tiles) {
      if (block) expect(count((t) => t.block?.id === block.id && (t.frame ?? 0) === frame), id).toBe(block.cols * block.rows);
    }
    for (let f = 0; f < 4; f++) expect(count((t) => t.block?.id === 'fjord_weave' && t.frame === f), `weave ${f}`).toBe(9);
    expect(count((t) => t.block?.id === 'fjord_weave_dark')).toBe(9);
  });

  it('kit: coded pipelines on snow, concrete and as overlay, and walkways', () => {
    const pipes = [
      'h', 'v', 'elbow_ne', 'elbow_nw', 'elbow_se', 'elbow_sw', 'tee_nes', 'tee_nws', 'tee_new', 'tee_sew', 'cross',
      'cap_n', 'cap_e', 'cap_s', 'cap_w', 'h_trestle', 'v_trestle', 'h_valve', 'v_valve',
    ].flatMap((n) => ['snow', 'concrete', 'overlay'].map((g) => `pipe_${n}_${g}`));
    const walkways = ['h', 'v', 'cross'].flatMap((n) => ['snow', 'concrete'].map((g) => `walkway_${n}_${g}`));
    expect(kit.tiles.map((t) => t.id)).toEqual(expect.arrayContaining([...pipes, ...walkways]));
  });

  it('kit and landmark indexes record the digests of their sheets', () => {
    const { manifest, pngRaw } = loadPack('classic_s9-landmarks');
    expect(manifest.imageSha256).toBe(sha(pngRaw));
    expect(kit.imageSha256).toBe(sha(read('assets/tiles/classic_s9/kit.png')));
  });

  it('landmarks: <= 15 body colours, a shadow over 5% of the body and lower-right of it', () => {
    for (const e of loadPack('classic_s9-landmarks').manifest.sprites) {
      const st = landmarkAudit('classic_s9-landmarks', e);
      expect(st.cols.size, e.id).toBeLessThanOrEqual(15); // 16 with the shadow tint
      expect(st.shadow / st.body, e.id).toBeGreaterThan(0.05);
      expect(Math.min(...st.offset), `${e.id} shadow offset`).toBeGreaterThan(0);
    }
  });
});

// ── Stage 10: citadel stronghold ────────────────────────────────────────────────────────────────────────────────────

describe('classic_s10 citadel stronghold', () => {
  it('moat water is a dark oily green-black (V <= 0.25, hue 145-190)', () => {
    for (const c of loadStage('classic_s10').sub('sea').slice(1, 5)) {
      const [h, , v] = hsv(...rgbOf(c));
      expect(v, c).toBeLessThanOrEqual(0.25);
      expect(h, c).toBeGreaterThanOrEqual(145);
      expect(h, c).toBeLessThanOrEqual(190);
    }
  });

  it('sea animates without shimmer', () => expectCalmSea('classic_s10', []));

  it('the visual map agrees with the semantic map on water at every ground and sea spawn', () => {
    const ts = json<{ tiles: string; waterCodes: [number, number]; seaSpecial: [number, number] }>('assets/tiles/classic_s10/tileset.json');
    const tiles = b64(ts.tiles), cells = new Uint16Array(b64(json<{ cells: string }>('assets/maps/classic_s10.json').cells).buffer);
    const isWater = (x: number, wy: number) => {
      const { row, col, lx, ly } = locatePixel(x, wy);
      const code = tiles[cells[row * MAP_COLS + col]! * 256 + ly * 16 + lx]!;
      return [ts.waterCodes, ts.seaSpecial].some(([lo, hi]) => code >= lo && code <= hi);
    };
    const sem = CLASSIC_TILEMAPS.classic_s10;
    const spawns = CLASSIC_STAGE_10.segments.flatMap((s) => (s.kind === 'scroll_map' ? s.events : []))
      .filter((e) => /tank|turret|bunker|hangar|depot|landship|crawler|convoy|gunboat/.test(e.enemyId));
    expect(spawns.length).toBeGreaterThan(20);
    for (const e of spawns) {
      const x = (e.xFracBps * 270) / 10_000, wy = e.atScrollPx + 360;
      if (wy >= sem.rows * 16) continue;
      const col = Math.min(19, Math.floor(x / (270 / 20)));
      const water = (Number(sem.tiles[Math.floor(wy / 16) * sem.cols + col]) & 0x7f) <= 1;
      expect(isWater(x, wy), `${e.enemyId} @ (${x.toFixed(1)}, ${wy})`).toBe(water);
    }
  });
});
