// Decorative landmark placement from a stage's landmark pack (manifest v1, sprites `<spritePrefix><type>`, opaque body
// = alpha 255, baked shadow = lower alpha). One set-piece per `window` px of stage height at most, placed by score
// (near the window centre, near the field centre, types not repeated), on the materials its rule allows and clear of
// the stage's ground spawns. Map anchors are `v8_landmark_<type>` (the runtime adds the kit's sprite prefix).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng } from '../../gfx/png.mjs';
import { ORIGIN_X, ORIGIN_Y, TILE } from '../../../src/render/terrain/stageTiles/geometry.ts';
import { FIELD_W, SEM_COLS } from './lattice.mjs';

const COL_W = FIELD_W / SEM_COLS;

/** Ground/sea/rail spawns `(ground|sea|rail)(rowPx(R), 'id', ...colX(C))` of one stage's event list in a content source file. */
export function readGroundSpawns(root, { file, from, to }) {
  const src = readFileSync(join(root, file), 'utf8');
  const s = src.slice(src.indexOf(from), src.indexOf(to));
  const out = [...s.matchAll(/(?:ground|sea|rail)(?:Column)?\(rowPx\((\d+)\), '([a-z_]+)',(?: \d+, [\d_]+,)? colX\((\d+)\)/g)]
    .map((m) => ({ id: m[2], x: (Number(m[3]) + 0.5) * COL_W, y: Number(m[1]) * 16 + 8 }));
  // w6: the Stage 6-10 kit form `k.ground(R(r), 'id', C(c))` / `k.hangar(R(r), C(c))` (stages 1-5 never match it)
  for (const m of s.matchAll(/\.(?:ground|hold)\(R\((\d+)\), '([a-z_]+)', C\((\d+)\)/g)) out.push({ id: m[2], x: (Number(m[3]) + 0.5) * COL_W, y: Number(m[1]) * 16 + 8 });
  for (const m of s.matchAll(/\.(hangar|fuelDepot|bombDepot|landship|desertConvoy)\(R\((\d+)\), C\((\d+)\)/g)) out.push({ id: m[1], x: (Number(m[3]) + 0.5) * COL_W, y: Number(m[2]) * 16 + 8 });
  return out;
}

// Moving a sprite by whole tiles translates its nearest vertices without changing which
// pixels share each vertex. Cache counts per phase so water ratios still count pixels.
function vertexWeights(s, image, phaseX, phaseY) {
  const cells = new Map();
  const stride = Math.ceil(s.w / TILE) + 1;
  for (let y = 0; y < s.h; y++) {
    const dj = Math.round((phaseY - y - ORIGIN_Y) / TILE);
    for (let x = 0; x < s.w; x++) {
      if (image.data[((s.y + y) * image.width + s.x + x) * 4 + 3] < 255) continue;
      const di = Math.round((phaseX + x - ORIGIN_X) / TILE);
      const key = dj * stride + di;
      let cell = cells.get(key);
      if (!cell) {
        cell = { di, dj, count: 0, bottom: false };
        cells.set(key, cell);
      }
      cell.count++;
      if (y >= s.h - 4) cell.bottom = true;
    }
  }
  return [...cells.values()];
}

/**
 * `cfg` (a config's `landmarks`): { pack (dir with manifest.json), spritePrefix, rules: { <type>: { on: [material ids],
 * landRows?: 'bottom' | 'centre', sea?: true (all on open water), seaClear?: px } }, spawns: { file, from, to },
 * window = 360, start = 40, clear = [22, 26], xScore?(centreX, type, windowY) (default 0.1 x distance to the field centre) }.
 * `waterMaterial`: the open-water material id. Returns { landmarks, pack, packImg }.
 */
export function placeLandmarks(root, cfg, mats, stageH, waterMaterial) {
  const PACK = join(root, cfg.pack, 'manifest.json');
  const pack = existsSync(PACK) ? JSON.parse(readFileSync(PACK, 'utf8')) : { image: null, sprites: [] };
  const packImg = pack.image ? readPng(join(root, cfg.pack, pack.image)) : null;
  const prefix = cfg.spritePrefix;
  const RULES = cfg.rules;
  const matAtPx = (x, y) => mats.get(Math.round((x - ORIGIN_X) / TILE), Math.round((y - ORIGIN_Y) / TILE));
  const spawns = Array.isArray(cfg.spawns) ? cfg.spawns : cfg.spawns ? readGroundSpawns(root, cfg.spawns) : []; // w9: or an explicit [{ id, x, y }] list
  const [clearX, clearY] = cfg.clear ?? [22, 26];
  const lmTypes = pack.sprites.filter((s) => s.id.startsWith(prefix)).map((s) => ({ ...s, type: s.id.slice(prefix.length), phases: [] })).filter((s) => RULES[s.type]);
  const m0 = (s, x0, yTop) => matAtPx(x0 + Math.floor(s.w / 2), yTop - Math.floor(s.h / 2));
  function fits(s, x0, yTop, nearby) {
    const rule = RULES[s.type];
    if (rule.y && (yTop < rule.y[0] || yTop > rule.y[1])) return false; // w1: optional worldY band of the sprite top
    // p3: optional boss-corridor / keep-clear bands (unused by existing stages)
    if (cfg.avoidBands) {
      const yBot = yTop - s.h;
      for (const b of cfg.avoidBands) {
        const bx0 = b.x0 ?? 0, bx1 = b.x1 ?? FIELD_W;
        if (x0 < bx1 && x0 + s.w > bx0 && yTop > b.y0 && yBot < b.y1) return false;
      }
    }
    for (const sp of nearby) if (Math.abs(sp.x - (x0 + s.w / 2)) < s.w / 2 + clearX) return false;

    const i = Math.floor(x0 / TILE), j = Math.floor(yTop / TILE);
    const phaseX = x0 - i * TILE, phaseY = yTop - j * TILE;
    const cells = s.phases[phaseY * TILE + phaseX] ??= vertexWeights(s, packImg, phaseX, phaseY);
    let body = 0, water = 0;
    for (const cell of cells) {
      const m = mats.get(i + cell.di, j + cell.dj);
      if (!rule.on.includes(m)) return false;
      body += cell.count;
      if (m === waterMaterial) {
        if (rule.landRows === 'bottom' && cell.bottom) return false;
        water += cell.count;
      }
    }
    const land = body - water;
    if (rule.landRows === 'bottom' && water < body * 0.5) return false;
    if (rule.landRows === 'centre' && (m0(s, x0, yTop) === waterMaterial || water < body * 0.08)) return false;
    if (rule.sea) { // a sea piece: every body pixel on open water, at least `seaClear` px from any land vertex
      if (land) return false;
      const c = rule.seaClear ?? 0;
      for (const [dx, dy] of [[-c, c], [s.w + c, c], [-c, -s.h - c], [s.w + c, -s.h - c], [s.w / 2, c], [s.w / 2, -s.h - c], [-c, -s.h / 2], [s.w + c, -s.h / 2]]) if (matAtPx(x0 + dx, yTop + dy) !== waterMaterial) return false;
    } else if (!rule.landRows && water) return false;
    return rule.sea ? body > 0 : land > 0;
  }
  const landmarks = [];
  const used = new Map();
  const WINDOW = cfg.window ?? 360;
  for (let w0 = cfg.start ?? 40; w0 + 120 < stageH; w0 += WINDOW) {
    const centreY = w0 + WINDOW / 2;
    let best = null;
    for (const s of lmTypes) {
      for (let yTop = w0 + s.h; yTop < Math.min(stageH - 8, w0 + WINDOW); yTop += 2) {
        const nearby = spawns.filter((sp) => Math.abs(sp.y - (yTop - s.h / 2)) < s.h / 2 + clearY);
        for (let x0 = 2; x0 + s.w <= FIELD_W - 2; x0 += 2) {
          const score = Math.abs(yTop - s.h / 2 - centreY) * 0.6 + (cfg.xScore ? cfg.xScore(x0 + s.w / 2, s.type, w0) : 0.1 * Math.abs(x0 + s.w / 2 - FIELD_W / 2)) + 160 * (used.get(s.type) ?? 0);
          if (best && score >= best.score) continue;
          if (!fits(s, x0, yTop, nearby)) continue;
          best = { s, x: x0, y: yTop, score };
        }
      }
    }
    if (!best) continue;
    used.set(best.s.type, (used.get(best.s.type) ?? 0) + 1);
    landmarks.push({ id: `v8_landmark_${best.s.type}`, x: best.x, y: best.y, w: best.s.w, h: best.s.h });
  }
  return { landmarks, pack, packImg };
}
