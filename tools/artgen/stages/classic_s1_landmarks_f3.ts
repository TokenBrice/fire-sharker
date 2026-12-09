#!/usr/bin/env node
// Classic Stage 1 decorative landmark pack, f3 rebuild: `node tools/artgen/stages/classic_s1_landmarks_f3.ts [--preview d]`
// Rewrites assets/sprites/classic_s1-landmarks/{manifest.json,landmarks.png} with NO PixelLab call:
//  - every hard-surface set-piece is re-rendered from its Track L mesh (tools/spritegen/units/s1lm/*.ts) with the k1
//    renderer (`trackL` in classic_s1_landmarks.ts): aircraft_b is a real helipad + helicopter (was a wireframe
//    octagon), the hangar row (now `vault_sheds`) and the fuel bowsers carry muted brick instead of livery red, the
//    transport's wheel chocks are dark rubber (no hazard yellow), and the gun pit is replaced by `crate_berm` (a
//    straight sandbag berm with crates: no turret ring);
//  - the two PixelLab-cleaned organic pieces (palms, wreck) are copied unchanged from the committed sheet, so the
//    script is idempotent and needs no raw cache.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, scaleNearest, writePng } from '../../gfx/png.mjs';
import { LANDMARK_SHADOW_TIERS, recastSilhouetteShadow } from '../landmarkShadow.mjs';
import { trackL } from './classic_s1_landmarks.ts';
import { controlTower } from '../../spritegen/units/s1lm/controlTower.ts';
import { hangarRow } from '../../spritegen/units/s1lm/hangarRow.ts';
import { bowsers } from '../../spritegen/units/s1lm/bowsers.ts';
import { radar } from '../../spritegen/units/s1lm/radar.ts';
import { waterTower } from '../../spritegen/units/s1lm/waterTower.ts';
import { aircraftA } from '../../spritegen/units/s1lm/aircraftA.ts';
import { aircraftB } from '../../spritegen/units/s1lm/aircraftB.ts';
import { crateBerm } from '../../spritegen/units/s1lm/crateBerm.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = join(ROOT, 'assets/sprites/classic_s1-landmarks');

interface Img { width: number; height: number; data: Uint8Array }
interface Sprite { id: string; x: number; y: number; w: number; h: number; rawSource: string }

function crop(sheet: Img, s: Sprite): Img {
  const data = new Uint8Array(s.w * s.h * 4);
  for (let r = 0; r < s.h; r++) data.set(sheet.data.subarray(((s.y + r) * sheet.width + s.x) * 4, ((s.y + r) * sheet.width + s.x + s.w) * 4), r * s.w * 4);
  return { width: s.w, height: s.h, data };
}

function countColours(img: Img): number {
  const s = new Set<number>();
  for (let i = 0; i < img.width * img.height; i++) if (img.data[i * 4 + 3] === 255) s.add((img.data[i * 4]! << 16) | (img.data[i * 4 + 1]! << 8) | img.data[i * 4 + 2]!);
  return s.size;
}

interface Built { type: string; img: Img; source: string; track: 'L' | 'pixellab' }
export function buildLandmarksF3(): Built[] {
  const old = JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8')) as { sprites: Sprite[] };
  const sheet = readPng(join(OUT, 'landmarks.png')) as Img;
  const keep = (type: string, shadowLen: number): Built => {
    const s = old.sprites.find((q) => q.id === `v8p_lm_s1_${type}`);
    if (!s) throw new Error(`classic_s1 pack: ${type} missing from the committed sheet`);
    return { type, img: recastSilhouetteShadow(crop(sheet, s), shadowLen) as Img, source: s.rawSource, track: 'pixellab' };
  };
  const L = (type: string, mesh: Parameters<typeof trackL>[0], file: string): Built => ({ type, img: trackL(mesh) as Img, source: `tools/spritegen/units/s1lm/${file}`, track: 'L' });
  return [
    L('control_tower', controlTower(), 'controlTower.ts'),
    L('vault_sheds', hangarRow(), 'hangarRow.ts'),
    L('bowsers', bowsers(), 'bowsers.ts'),
    L('radar', radar(), 'radar.ts'),
    L('water_tower', waterTower(), 'waterTower.ts'),
    L('aircraft_a', aircraftA(), 'aircraftA.ts'),
    L('aircraft_b', aircraftB(), 'aircraftB.ts'),
    keep('palms', LANDMARK_SHADOW_TIERS.medTall),
    keep('wreck', LANDMARK_SHADOW_TIERS.minimal),
    L('crate_berm', crateBerm(), 'crateBerm.ts'),
  ];
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const built = buildLandmarksF3();
  const PAD = 2;
  let x = PAD, y = PAD, rowH = 0, W = 0;
  const placed = built.map((s) => {
    if (x + s.img.width + PAD > 256) { x = PAD; y += rowH + PAD; rowH = 0; }
    const at = { x, y };
    x += s.img.width + PAD; rowH = Math.max(rowH, s.img.height); W = Math.max(W, x);
    return at;
  });
  const H = y + rowH + PAD;
  const out: Img = { width: W, height: H, data: new Uint8Array(W * H * 4) };
  built.forEach((s, k) => {
    for (let r = 0; r < s.img.height; r++) out.data.set(s.img.data.subarray(r * s.img.width * 4, (r + 1) * s.img.width * 4), ((placed[k]!.y + r) * W + placed[k]!.x) * 4);
  });
  const manifest = {
    version: 1,
    generator: 'tools/artgen/stages/classic_s1_landmarks_f3.ts (Track L s1lm; palms + wreck kept from k1 PixelLab v2 clean; unified #0b0d1a@150 shadows) a5@1',
    image: 'landmarks.png',
    note: 'Decorative Classic Stage 1 set-pieces (tasks k1, f3, a5), top-left anchored, unified 45-degree lower-right hard cast shadow baked in (#0b0d1a, alpha 150). Not destructible: no enemy look-alikes, decorative reds muted to brick. Map anchors v8_landmark_s1_<type> resolve to v8p_lm_s1_<type>.',
    sprites: built.map((s, k) => ({
      id: `v8p_lm_s1_${s.type}`,
      x: placed[k]!.x, y: placed[k]!.y, w: s.img.width, h: s.img.height,
      anchorX: 0, anchorY: 0, layer: 'L0_Terrain', pixelScale: 1, silhouette: false,
      tags: ['landmark', 'decorative', 'classic_s1', s.type, s.track === 'L' ? 'track_l' : 'pixellab'],
      rawSource: s.source,
      colors: countColours(s.img),
    })),
  };
  mkdirSync(OUT, { recursive: true });
  writePng(join(OUT, 'landmarks.png'), out);
  writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.log(manifest.sprites.map((s) => `${s.id} ${s.w}x${s.h} ${s.colors}c`).join('\n'));
  const pv = process.argv.indexOf('--preview');
  if (pv > 0) { mkdirSync(process.argv[pv + 1]!, { recursive: true }); writePng(join(process.argv[pv + 1]!, 'landmarks-4x.png'), scaleNearest(out, 4)); }
}
