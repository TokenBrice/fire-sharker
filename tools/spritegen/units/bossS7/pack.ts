// Common Track L pack writer for Core 7–10. Read socket positions straight from the
// headless visual specs. No sim tables or browser modules are loaded by the builders.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BossVisualSpec } from '../../../../src/render/bossVisuals.ts';
import { rampAt, setPx } from '../bossS6/lib.ts';
import { packSheet, type BuildItem } from '../../buildCoreS1Boss.ts';
import { render, silhouette, type Frame, type RenderSpec } from '../../render.ts';
import { breakUp, finish, fire, glow, scars, smoke, type Damage } from './damage.ts';
import { battery, bearing, brokenSocket, direction, gunSpec, leaf, reactor, sides, spec, type Battery, type Decal, type Livery, type Mesh, type Side } from './metalwork.ts';

export interface Machine {
  stage: number;
  rig: BossVisualSpec;
  colors: Livery;
  damage: Damage;
  hull: Mesh;
  decals: Decal[];
  width: number;
  height: number;
  mountZ: number;
  coreZ: number;
  fracture: number;
  batteries: readonly (readonly [base: string, gun: Battery])[];
  fixedPart?: (s: Side) => Mesh;
  extras: (add: Add, deck: Frame) => void;
}

type Add = (name: string, f: Frame, tag: string, ax?: number, ay?: number, dir?: number) => void;

export function buildPack(machine: Machine) {
  const { stage, rig, colors, damage, hull, width, height, fracture, mountZ, coreZ } = machine;
  const prefix = `v8b_s${stage}_`;
  const items: BuildItem[] = [];
  const dirSets: { base: string; count: 16; replaces: string }[] = [];
  const add: Add = (name, f, tag, anchorX = f.w >> 1, anchorY = f.h >> 1, dir) => {
    // On the cold machines, merge the two rarest ember steps into their trim.
    if ((stage === 8 || stage === 9) && tag !== 'fx') {
      for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
        const c = rampAt(f, x, y);
        if (c?.[0] === 'core_amber' && (c[1] === 1 || c[1] === 4)) setPx(f, x, y, colors.trim, c[1]);
      }
    }
    items.push({
      id: prefix + name, frame: finish(f), anchorX, anchorY,
      layer: rig.layer === 'air' ? 'L3_AirUnits' : 'L2_GroundUnits',
      tags: ['boss', `boss_s${stage}`, tag, ...(dir === undefined ? [] : ['direction'])],
      // Live components need hit flashes. The renderer automatically shadows a
      // whole ground hulk, while the air rig draws its own descending shadow.
      silhouette: ['hull', 'shadow', 'wing', 'turret', 'core', 'kiln', 'cat', 'pylon'].includes(tag)
        || (tag === 'hulk' && rig.layer === 'ground'),
      ...(dir === undefined ? {} : { extra: { dir, dirs: 16 } }),
    });
  };
  const part = (name: string, mesh: Mesh, tag: string, size: RenderSpec) =>
    add(name, render(mesh, size), tag, size.ax, size.ay);
  const body = [...hull];
  const wrecks = new Set<string>();
  for (const [i, p] of rig.parts.entries()) {
    const s = p.offsetX < 0 ? -1 : 1;
    const name = p.liveSpriteId.slice(prefix.length);
    const pod = name.startsWith('pod');
    const r = pod ? 15 : p.aimsAtPlayer ? 13 : 11;
    body.push(...bearing(p.offsetX, p.offsetY, mountZ, r, colors.paint, colors.trim, pod ? 8 : 16));
    if (p.aimsAtPlayer) {
      const [base, kind] = machine.batteries[i]!;
      const mesh = battery(kind, s, colors);
      dirSets.push({ base: prefix + base, count: 16, replaces: p.liveSpriteId });
      for (let d = 0; d < 16; d++) {
        add(`${base}_d${String(d).padStart(2, '0')}`, direction(mesh, d), 'turret', gunSpec.ax, gunSpec.ay, d);
      }
    } else {
      part(name, machine.fixedPart!(s), name.split('_')[0]!, spec(32, 36));
    }
    const wreck = p.wreckedSpriteId.slice(prefix.length);
    if (!wrecks.has(wreck)) {
      part(wreck, brokenSocket(s, 10 * stage + i, r, colors.paint), 'wreck', spec(36, 36));
      wrecks.add(wreck);
    }
  }
  const shutter = rig.cores[0]!.shutter!;
  const r = shutter.pocketHalfWPx;
  for (const core of rig.cores) {
    body.push(...bearing(core.offsetX, core.offsetY, coreZ, r + 5, colors.paint, colors.trim, colors.facets));
  }
  for (const state of ['locked', 'bay', 'exposed'] as const) {
    part('core_' + state, reactor(state, r, colors), 'core', { ...spec(42, 42), oblique: 0 });
  }
  for (const s of sides) part(s < 0 ? 'shutter_l' : 'shutter_r', leaf(s, r, colors), 'shutter',
    { ...spec(r + 2, r * 2), oblique: 0 });

  const size = { ...spec(width, height), shadowReach: 136, maxColours: 24 };
  const deck = render(body, size, machine.decals);
  add('hull', deck, 'hull');
  for (const n of [1, 2, 3]) add('dmg_' + n, scars(deck, size, damage, n), 'scar');
  const wreck = breakUp(body, { ...spec(width + 24, height + 26), maxColours: 18 }, damage, fracture, stage);
  add('wreck', wreck, 'hulk');
  if (rig.layer === 'air') add('wreck_shadow', silhouette(wreck), 'shadow');
  machine.extras(add, deck);
  const footprint = silhouette(deck);
  for (const layer of rig.animatedLayers) {
    const track = items.find(i => i.id === layer.frames[0])!;
    const { w, h, rgba } = silhouette(track.frame);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (!rgba[i + 3]) continue;
      const dx = size.ax + layer.offsetX - track.anchorX + x;
      const dy = size.ay + layer.offsetY - track.anchorY + y;
      footprint.rgba.set(rgba.subarray(i, i + 4), (dy * width + dx) * 4);
    }
  }
  add('shadow', footprint, 'shadow');
  add('heat', glow(false), 'fx');
  if (stage !== 7) add('corona', glow(true), 'fx');
  for (let k = 0; k < 4; k++) {
    add('fire_' + k, fire(k, false), 'fx', 6, 15);
    add('blaze_' + k, fire(k, true), 'fx', 9, 25);
    add('smoke_' + k, smoke(k), 'fx');
  }
  return { items, dirSets };
}

export function writePack(machine: Machine) {
  const { items, dirSets } = buildPack(machine);
  const { png, placed } = packSheet(items);
  const dir = resolve(import.meta.dirname, '../../../../assets/sprites', `core-s${machine.stage}-boss`);
  const manifest = {
    version: 1, generator: `tools/spritegen v1 (${machine.rig.bossId})`,
    image: 'sheet.png', imageSha256: createHash('sha256').update(png).digest('hex'), dirSets,
    sprites: placed.map(({ it, x, y }) => ({
      id: it.id, x, y, w: it.frame.w, h: it.frame.h, anchorX: it.anchorX, anchorY: it.anchorY,
      layer: it.layer, pixelScale: 1, silhouette: it.silhouette, tags: it.tags, ...it.extra,
    })),
  };
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, 'sheet.png'), png);
  writeFileSync(resolve(dir, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  console.log(machine.rig.bossId, items.length, 'sprites', manifest.imageSha256);
}
