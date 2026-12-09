#!/usr/bin/env node
// r2: coverage + contrast check for the Core S4-S6 roster under ?v8art=1.
//   node agents/graphics-review/wave4/r2/coverage.mjs <census dir (hold-fire)> [--md out.md]
// 1. Coverage: every legacy atlas id the renderer draws for each enemy seen on screen (ENEMY_SPRITES id, shutter poses,
//    split turret, husk kind) must resolve through the packs in assets/sprites/packs.json (replaces / wreckOf / dirSets,
//    per-enemy wrecks) - the same rules as src/render/sprites/v8Packs.ts resolveV8Mapping.
// 2. Contrast: for every on-screen occurrence, CIE L* of the drawn v8 sprite's opaque body (south-facing frame) against
//    the median L* of the terrain ring around it in the captured frame (canvas is 2x logical). Reported per enemy id:
//    median |dL*|, and the share of body pixels within 12 L* of the local ground ("blend").
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng } from '../../../../tools/gfx/png.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const dir = process.argv[2];
const mdOut = process.argv.includes('--md') ? process.argv[process.argv.indexOf('--md') + 1] : null;
const census = JSON.parse(readFileSync(join(dir, 'census.json'), 'utf8'));

// Legacy ids per enemy (renderer.ts ENEMY_SPRITES / drawEnemy shutter poses / ENEMY_SPLIT_TURRETS + V8 rig turret;
// livingWorld.ts huskKindForEnemyId). Kept in sync by tests/render/coreBPack.test.ts.
const LEGACY = {
  enemy_dune_skimmer: { main: ['enemy_dune_skimmer'], air: true },
  enemy_mirage_ace: { main: ['enemy_mirage_ace'], air: true },
  enemy_rocket_battery: { main: ['enemy_rocket_battery'], turret: 'enemy_rocket_battery_pod', husk: 'husk_desert_bunker' },
  enemy_desert_shutter_bunker: { main: ['enemy_desert_bunker_closed', 'enemy_desert_bunker_half', 'enemy_desert_bunker_open'], husk: 'husk_desert_bunker' },
  enemy_desert_convoy: { main: ['enemy_desert_convoy'], husk: 'husk_desert_convoy' },
  enemy_cryo_interceptor: { main: ['enemy_cryo_interceptor'], air: true },
  enemy_cryo_mine_drone: { main: ['enemy_cryo_mine_drone'], air: true },
  enemy_glacier_gunship: { main: ['enemy_glacier_gunship'], air: true },
  enemy_turret_grid_node: { main: ['enemy_turret_grid_node'], turret: 'enemy_turret_grid_node_gun', husk: 'husk_turret_grid' },
  enemy_radar_spire: { main: ['enemy_radar_spire'], husk: 'husk_radar_spire' },
  enemy_aegis_ace: { main: ['enemy_aegis_ace'], air: true },
  enemy_citadel_rail_drone: { main: ['enemy_citadel_rail_drone'], air: true },
  enemy_sky_frigate: { main: ['enemy_sky_frigate'], rigTurret: 'v8_sky_frigate_turret', air: true },
  enemy_citadel_flak_turret: { main: ['enemy_citadel_flak_turret'], turret: 'enemy_citadel_flak_turret_gun', husk: 'husk_citadel_flak' },
};

const packs = JSON.parse(readFileSync(join(ROOT, 'assets/sprites/packs.json'), 'utf8')).packs;
const aliases = new Map(), dirSets = new Map(), wrecks = new Map(), sheets = new Map(), owner = new Map();
for (const p of packs) {
  const f = join(ROOT, 'assets/sprites', p, 'manifest.json');
  if (!existsSync(f)) continue;
  const m = JSON.parse(readFileSync(f, 'utf8'));
  const img = readPng(join(ROOT, 'assets/sprites', p, m.image));
  const ids = new Set(m.sprites.map((s) => s.id));
  for (const s of m.sprites) sheets.set(s.id, { img, s, pack: p });
  for (const d of m.dirSets ?? []) {
    let ok = true;
    for (let k = 0; k < d.count; k++) if (!ids.has(`${d.base}_d${String(k).padStart(2, '0')}`)) ok = false;
    if (!ok) continue;
    dirSets.set(d.replaces, d); aliases.set(d.replaces, `${d.base}_d${d.count === 16 ? '08' : '04'}`); owner.set(d.replaces, p);
  }
  for (const s of m.sprites) {
    if (typeof s.replaces === 'string') { aliases.set(s.replaces, s.id); owner.set(s.replaces, p); }
    if (typeof s.wreckOf === 'string') {
      if (s.wreckOf in LEGACY || s.wreckOf.startsWith('enemy_')) { wrecks.set(s.wreckOf, s.id); owner.set(`wreck:${s.wreckOf}`, p); }
      else { aliases.set(s.wreckOf, s.id); owner.set(s.wreckOf, p); }
    }
  }
}

const seen = new Set(census.flatMap((f) => f.enemies.map((e) => e.id)));
const rows = [];
let missing = 0;
for (const [enemy, l] of Object.entries(LEGACY)) {
  const parts = [];
  for (const id of l.main) parts.push([id, aliases.get(id), owner.get(id)]);
  if (l.turret) parts.push([l.turret, aliases.get(l.turret), owner.get(l.turret)]);
  if (l.rigTurret) parts.push([l.rigTurret, sheets.has(`${l.rigTurret.replace('v8_', 'v8l_')}_d08`) || aliases.has(l.rigTurret) ? aliases.get(l.rigTurret) : undefined, owner.get(l.rigTurret)]);
  if (l.husk) parts.push([`${l.husk} (wreck of ${enemy})`, wrecks.get(enemy) ?? aliases.get(l.husk), owner.get(`wreck:${enemy}`) ?? owner.get(l.husk)]);
  for (const p of parts) if (!p[1]) missing++;
  rows.push({ enemy, seen: seen.has(enemy), parts });
}

// ---- contrast ----
const lab = (r, g, b) => {
  const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const Y = 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  return Y > 0.008856 ? 116 * Math.cbrt(Y) - 16 : 903.3 * Y;
};
function bodyL(id) {
  const e = sheets.get(id);
  if (!e) return null;
  const { img, s } = e, out = [];
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const i = ((s.y + y) * img.width + s.x + x) * 4;
    if (img.data[i + 3] > 200) out.push(lab(img.data[i], img.data[i + 1], img.data[i + 2]));
  }
  return { L: out, w: s.w, h: s.h };
}
const frames = new Map();
const contrast = {};
for (const f of census) {
  const path = join(dir, `${f.name}.png`);
  if (!existsSync(path)) continue;
  if (!frames.has(path)) frames.set(path, readPng(path));
  const img = frames.get(path);
  for (const e of f.enemies) {
    const l = LEGACY[e.id];
    if (!l) continue;
    const body = bodyL(aliases.get(l.main[0]));
    if (!body) continue;
    const r0 = Math.max(body.w, body.h) / 2 + 4, r1 = r0 + 10; // logical px ring outside the sprite
    const ring = [];
    for (let dy = -r1; dy <= r1; dy++) for (let dx = -r1; dx <= r1; dx++) {
      const d = Math.hypot(dx, dy);
      if (d < r0 || d > r1) continue;
      const X = Math.round((e.x + dx) * 2), Y = Math.round((e.y + dy) * 2);
      if (X < 0 || Y < 0 || X >= img.width || Y >= img.height) continue;
      const i = (Y * img.width + X) * 4;
      ring.push(lab(img.data[i], img.data[i + 1], img.data[i + 2]));
    }
    if (ring.length < 40) continue;
    ring.sort((a, b) => a - b);
    const g = ring[ring.length >> 1];
    const bodySorted = [...body.L].sort((a, b) => a - b);
    const bm = bodySorted[bodySorted.length >> 1];
    const blend = body.L.filter((v) => Math.abs(v - g) < 12).length / body.L.length;
    (contrast[e.id] ??= []).push({ dL: Math.abs(bm - g), blend, ground: g, body: bm });
  }
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const ctab = Object.entries(contrast).map(([id, v]) => ({ id, n: v.length, dL: med(v.map((q) => q.dL)), blend: med(v.map((q) => q.blend)), ground: med(v.map((q) => q.ground)), body: med(v.map((q) => q.body)) }))
  .sort((a, b) => b.blend - a.blend);

let md = '| Enemy id | Seen in census | Legacy id -> v8 sprite (pack) |\n|---|---|---|\n';
for (const r of rows) md += `| \`${r.enemy}\` | ${r.seen ? 'yes' : '**no**'} | ${r.parts.map(([a, b, p]) => `\`${a}\` -> ${b ? `\`${b}\` (${p})` : '**MISSING**'}`).join('<br>')} |\n`;
md += `\nMissing legacy ids: ${missing}\n\n| Enemy id | samples | body L* | ground L* | median dL* | blend (body px within 12 L*) |\n|---|---|---|---|---|---|\n`;
for (const c of ctab) md += `| \`${c.id}\` | ${c.n} | ${c.body.toFixed(0)} | ${c.ground.toFixed(0)} | ${c.dL.toFixed(1)} | ${(c.blend * 100).toFixed(0)}% |\n`;
console.log(md);
if (mdOut) writeFileSync(mdOut, md);
process.exitCode = missing ? 1 : 0;
