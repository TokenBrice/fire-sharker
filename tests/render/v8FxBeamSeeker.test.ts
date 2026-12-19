/**
 * Fire Sharker v0.8 wave 4 (task x1) — PL-7 Prism Lancer (`wpn_beam`) + VX-5 Volt Wasp (`wpn_seeker`) art under `?v8art=1`.
 *  - 1× bake manifest (sizes, pixelScale 1, ≤ 16 colours, determinism, zero alpha holes in beam columns)
 *  - beam column: widths 7 → 19 px, segments 42 px apart stay phase-locked (no seam), ≥ 90% continuous per lane
 *  - routing: every class / v0.7 Overhaul variant maps to v0.8 art under the flag, flag-off unchanged
 *  - seekers: 16 baked headings (rotation 0), 2-frame thrusters, sprite trail puffs, burst & weld on hit
 *  - body colours keep ΔE2000 distance from terrain, magenta bullets and the other player weapons
 *  - opaque-core coverage ≤ budget at 2P Lv 6 (incl. Overhauls); mean coverage before/after logged
 */
import { describe, expect, it, vi } from 'vitest';
import { CONTENT_REGISTRY } from '@content/registry';
import { WEAPONS } from '@content/weapons';
import type { WeaponId } from '@content/types';
import { SHOT_BEHAVIOR } from '@content/v07SimTypes';
import { PLAYER_FIRE_MAX_COVERAGE_PX, PLAYFIELD_H, PLAYFIELD_W, V03_LIVING, WEAPON } from '@render/palette';
import { isRuntimeEmissiveSpriteId } from '@render/sprites/atlas';
import {
  V8_BEAM_CORE_IDS,
  V8_BEAM_LANCE_IDS,
  V8_BEAM_PATTERN_PERIOD,
  V8_BEAM_PATTERN_STEP,
  V8_BEAM_RAIL_IDS,
  V8_BEAM_SEEKER_SPRITE_IDS,
  V8_BEAM_SEGMENT_H,
  V8_BEAM_SHARD_IDS,
  V8_BEAM_WELD_IDS,
  V8_SEEKER_BURST_IDS,
  V8_SEEKER_DIR_IDS,
  V8_SEEKER_KINDS,
  bakeV8FxSprites1x,
} from '@render/sprites/bakery/v8Fx';
import { bakeCoreSprites, type RawBakedSprite, type SpriteId } from '@render/sprites/proceduralBakery';
import { OVERHAUL_BITS, overhaulBit } from '@render/overhaulVisuals';
import { isV8DirectionalSprite, v8Dir16FromVelocity, v8SeekerTrailSpriteId } from '@render/v8BeamSeeker';
import {
  VfxSystem,
  appendArcBoltSamples,
  appendMuzzleSamples,
  measurePlayerVfxCoverage,
  playerShotSpriteId,
  rasterizePlayerVfxMask,
  samplePlayerShots,
  type PlayerShotRenderSample,
} from '@render/vfx';
import { FX_SCALE } from '@sim/constants';
import { pushEvent } from '@sim/state/events';
import { INPUT_BIT, createWorldState, type WorldState } from '@sim/state/world';
import { allocPlayerShot, type PlayerShotSlot } from '@sim/state/pools';
import { stepWorld } from '@sim/step';
import { createV07WorldInit } from '../sim/bots/campaignBots';

const sprites = bakeV8FxSprites1x();
const baked = bakeCoreSprites({ includeNormals: false, includeV8Fx: true });

function shot(overrides: Partial<PlayerShotSlot>): PlayerShotSlot {
  return {
    active: true,
    uid: 7,
    pilot: 0,
    weaponId: 'wpn_beam',
    weaponLevel: 6,
    shotClass: 1,
    tendrilIdx: -1,
    x: 135 * 256,
    y: 200 * 256,
    originX: 135 * 256,
    originY: 300 * 256,
    vx: 0,
    vy: -3584,
    radiusFx: 2304,
    damageSub: 100,
    ageTicks: 4,
    maxAgeTicks: 40,
    hardRangeCapFx: 0,
    rangeFx: 92_160,
    isShrapnel: false,
    genDepth: 0,
    upgradeMask: 0,
    armorPenBps: 0,
    ricochetRemaining: 0,
    homingTargetUid: -1,
    retargetTimerTicks: 0,
    isInterceptor: false,
    shotBehavior: SHOT_BEHAVIOR.STANDARD,
    anchorState: 0,
    orbitAngleAng: 0,
    orbitAngVelAng: 0,
    ...overrides,
  } as PlayerShotSlot;
}

type Img = { readonly width: number; readonly height: number; readonly rgba: ArrayLike<number> };

function colourCount(s: Img): number {
  const set = new Set<number>();
  for (let i = 0; i < s.rgba.length; i += 4) if (s.rgba[i + 3]! > 0) set.add((s.rgba[i]! << 16) | (s.rgba[i + 1]! << 8) | s.rgba[i + 2]!);
  return set.size;
}

function internalHoles(s: Img): number {
  const w = s.width;
  const h = s.height;
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * w + x;
    if (seen[i] || s.rgba[i * 4 + 3]! > 0) return;
    seen[i] = 1;
    stack.push(i);
  };
  for (let x = 0; x < w; x++) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    push(0, y);
    push(w - 1, y);
  }
  while (stack.length > 0) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i / w) | 0;
    push(x - 1, y);
    push(x + 1, y);
    push(x, y - 1);
    push(x, y + 1);
  }
  let holes = 0;
  for (let i = 0; i < w * h; i++) if (s.rgba[i * 4 + 3] === 0 && !seen[i]) holes++;
  return holes;
}

// ── CIEDE2000 (sRGB D65) ───────────────────────────────────────────────────
function lab(hex: number): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const r = lin((hex >> 16) & 255);
  const g = lin((hex >> 8) & 255);
  const b = lin(hex & 255);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const fy = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const fz = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
function deltaE00(c1: number, c2: number): number {
  const [L1, a1, b1] = lab(c1);
  const [L2, a2, b2] = lab(c2);
  const rad = Math.PI / 180;
  const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1 = Math.hypot(a1p, b1);
  const C2 = Math.hypot(a2p, b2);
  const h1 = (Math.atan2(b1, a1p) / rad + 360) % 360;
  const h2 = (Math.atan2(b2, a2p) / rad + 360) % 360;
  let dh = h2 - h1;
  if (C1 * C2 === 0) dh = 0;
  else if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dL = L2 - L1;
  const dC = C2 - C1;
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad);
  const Lb = (L1 + L2) / 2;
  const Cbp = (C1 + C2) / 2;
  let hb = h1 + h2;
  if (C1 * C2 !== 0) hb = Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
  const dTh = 30 * Math.exp(-(((hb - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2);
  const Sc = 1 + 0.045 * Cbp;
  const Sh = 1 + 0.015 * Cbp * T;
  const Rt = -Math.sin(2 * dTh * rad) * Rc;
  return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
}

/** Dominant opaque colour of a sprite (its body). */
function dominantColour(s: Img): number {
  const counts = new Map<number, number>();
  for (let i = 0; i < s.rgba.length; i += 4) {
    if (s.rgba[i + 3] === 0) continue;
    const c = (s.rgba[i]! << 16) | (s.rgba[i + 1]! << 8) | s.rgba[i + 2]!;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
}

describe('v0.8 x1 — PL-7 Prism Lancer beam & VX-5 Volt Wasp seeker art', () => {
  it('bakes every beam / seeker sprite at 1× with ≤ 16 colours, determinism and the intended layers', () => {
    const again = bakeV8FxSprites1x();
    for (const id of V8_BEAM_SEEKER_SPRITE_IDS) {
      const s = sprites.get(id);
      expect(s, id).toBeDefined();
      expect(s!.pixelScale, id).toBe(1);
      expect(colourCount(s!), `${id} colours`).toBeLessThanOrEqual(16);
      expect(colourCount(s!), `${id} colours`).toBeGreaterThanOrEqual(1);
      expect(Buffer.compare(Buffer.from(s!.rgba), Buffer.from(again.get(id)!.rgba)), `${id} determinism`).toBe(0);
      const fx = id.startsWith('v8_fx_beam_weld') || id.startsWith('v8_fx_seeker_');
      expect(s!.layer, id).toBe(fx ? 'L5_ExplosionsPickups' : 'L4_PlayerFire');
    }
    for (const id of [V8_BEAM_CORE_IDS[6][0], V8_BEAM_LANCE_IDS[0], V8_SEEKER_DIR_IDS.micro_m[3]![0], 'v8_fx_muzzle_beam_t3_0', V8_BEAM_WELD_IDS[0], V8_SEEKER_BURST_IDS[0]]) {
      expect(isRuntimeEmissiveSpriteId(id), `${id} emissive`).toBe(true);
    }
  });

  it('beam column grows 7 → 19 px (Lv 2 twin 5 px), solid (zero alpha holes), white-hot spine over a jade body', () => {
    const widths = ([1, 2, 3, 4, 5, 6] as const).map((lv) => sprites.get(V8_BEAM_CORE_IDS[lv][0])!.width);
    expect(widths).toEqual([7, 5, 9, 13, 15, 19]);
    expect(widths[0]).toBeLessThanOrEqual(7);
    expect(widths[5]).toBeGreaterThanOrEqual(18);
    for (const lv of [1, 2, 3, 4, 5, 6] as const) {
      for (const ids of [V8_BEAM_CORE_IDS[lv], V8_BEAM_RAIL_IDS[lv]]) {
        for (const id of ids) {
          const s = sprites.get(id)!;
          expect(s.height, id).toBe(V8_BEAM_SEGMENT_H);
          expect(internalHoles(s), `${id} holes`).toBe(0);
          // Every interior row is fully opaque edge to edge (no hollow rails).
          for (let y = 4; y < s.height - 4; y++) {
            for (let x = 0; x < s.width; x++) expect(s.rgba[(y * s.width + x) * 4 + 3], `${id} (${x},${y})`).toBe(255);
          }
        }
      }
    }
    // Body jade dominates the Lv 6 core; white spine is a minority (no white wash).
    const lv6 = sprites.get(V8_BEAM_CORE_IDS[6][0])!;
    let white = 0;
    let n = 0;
    for (let i = 0; i < lv6.rgba.length; i += 4) {
      if (lv6.rgba[i + 3] === 0) continue;
      n++;
      if (lv6.rgba[i] === 255 && lv6.rgba[i + 1] === 255 && lv6.rgba[i + 2] === 255) white++;
    }
    expect(white / n).toBeLessThan(0.3);
    for (const id of [...V8_BEAM_LANCE_IDS, ...V8_BEAM_SHARD_IDS]) expect(internalHoles(sprites.get(id)!), id).toBe(0);
  });

  it('segments 42 px apart are phase-locked: the overlap rows of consecutive segments match pixel for pixel', () => {
    // Adjacent segments are fired 3 ticks apart: the younger (lower) one shows frame (k + 1) & 3.
    expect((42 + V8_BEAM_PATTERN_STEP) % V8_BEAM_PATTERN_PERIOD).toBe(0);
    expect((4 * V8_BEAM_PATTERN_STEP) % V8_BEAM_PATTERN_PERIOD).toBe(0);
    for (const lv of [1, 2, 3, 4, 5, 6] as const) {
      for (let k = 0; k < 4; k++) {
        const upper = sprites.get(V8_BEAM_CORE_IDS[lv][k]!)!;
        const lower = sprites.get(V8_BEAM_CORE_IDS[lv][(k + 1) & 3]!)!;
        const w = upper.width;
        for (let j = 4; j < V8_BEAM_SEGMENT_H - 42 - 3; j++) {
          for (let x = 0; x < w; x++) {
            const a = ((42 + j) * w + x) * 4;
            const b = (j * w + x) * 4;
            expect([upper.rgba[a], upper.rgba[a + 1], upper.rgba[a + 2]], `Lv${lv} k${k} row ${j} x${x}`).toEqual([lower.rgba[b], lower.rgba[b + 1], lower.rgba[b + 2]]);
          }
        }
      }
    }
    // The pattern animates: 4 distinct frames.
    expect(new Set(V8_BEAM_CORE_IDS[6].map((id) => Buffer.from(sprites.get(id)!.rgba).toString('base64'))).size).toBe(4);
  });

  it('routes every beam class and v0.7 Overhaul variant to v0.8 art', () => {
    const rail1 = overhaulBit('wu_beam_rail_1');
    const rail3 = rail1 | overhaulBit('wu_beam_rail_2') | overhaulBit('wu_beam_rail_3');
    const cases: readonly [Partial<PlayerShotSlot>, string][] = [
      [{ weaponLevel: 1, shotClass: 1 }, 'v8_shot_beam_lv1_'],
      [{ weaponLevel: 2, shotClass: 1 }, 'v8_shot_beam_lv2_'],
      [{ weaponLevel: 6, shotClass: 1 }, 'v8_shot_beam_lv6_'],
      [{ weaponLevel: 4, shotClass: 2 }, 'v8_shot_beam_prism_lo_'],
      [{ weaponLevel: 6, shotClass: 2 }, 'v8_shot_beam_prism_hi_'],
      [{ weaponLevel: 6, shotClass: 3 }, 'v8_shot_beam_wing_'],
      [{ weaponLevel: 6, shotClass: 3, vx: 600, isShrapnel: true }, 'v8_shot_beam_wing_'], // Kaleidoscope flank
      [{ weaponLevel: 6, shotClass: 1, upgradeMask: rail1 }, 'v8_shot_beam_rail_lv6_'],
      [{ weaponLevel: 3, shotClass: 1, upgradeMask: rail3 }, 'v8_shot_beam_rail_lv3_'],
      [{ weaponLevel: 6, shotClass: 1, upgradeMask: rail3, vy: -7168, radiusFx: 1024 }, 'v8_shot_beam_lance_'],
      [{ weaponLevel: 6, shotClass: 3, genDepth: 1, isShrapnel: true, vx: 1536, vy: 0 }, 'v8_shot_beam_shard_'], // Harmonic pulse
      [{ weaponLevel: 6, shotClass: 1, genDepth: 1, isShrapnel: true, vx: 900 }, 'v8_shot_beam_shard_'], // Prism Split
      [{ weaponLevel: 6, shotClass: 0, isShrapnel: true, vx: 2048, vy: 0 }, 'v8_shot_beam_shard_'], // Nova spark
    ];
    for (const [o, prefix] of cases) {
      const s = shot(o);
      expect(playerShotSpriteId(s, undefined, true), JSON.stringify(o)).toMatch(new RegExp(`^${prefix}`));
    }
    // 4-frame scroll follows `ageTicks & 3`.
    expect(new Set([0, 1, 2, 3].map((a) => playerShotSpriteId(shot({ ageTicks: a }), undefined, true))).size).toBe(4);
  });

  it('launches Wasp missiles and the flash clear of the nose, then rejoins the sim path', () => {
    const p = { active: true, status: 'Alive', weaponId: 'wpn_seeker', x: 135 * 256, y: 300 * 256, prevX: 135 * 256, prevY: 300 * 256 };
    const launch = shot({ weaponId: 'wpn_seeker', shotClass: 3, ageTicks: 0, y: p.y, vx: 512, vy: -1664 });
    const [fresh] = samplePlayerShots([launch], 1);
    expect(fresh!.x).toBeGreaterThan(135);
    expect(fresh!.y + 15).toBeLessThan(300 - 13);
    expect(launch.y).toBe(p.y);
    const [flash] = appendMuzzleSamples({
      muzzles: [{ active: true, pilot: 0, kind: 'seeker', weaponLevel: 6, ticks: 2, pProgress: 0 },
        { active: false, pilot: 1, kind: 'seeker', weaponLevel: 1, ticks: 0, pProgress: 0 }],
    }, { players: [p as never, p as never] }, 1, []);
    expect(flash!.y).toBeLessThan(300 - 13);
    const [distant] = samplePlayerShots([{ ...launch, y: 220 * 256, ageTicks: 12 }], 1);
    expect(distant).toMatchObject({ x: 135, y: 220 });
  });

  it('seekers use 16 baked headings (drawn unrotated), 2-frame thrusters and every v0.7 family', () => {
    const headings = new Set<string>();
    for (let d = 0; d < 16; d++) {
      const a = (d * Math.PI) / 8;
      const s = shot({ weaponId: 'wpn_seeker', weaponLevel: 3, shotClass: 0, vx: Math.round(Math.sin(a) * 1920), vy: Math.round(-Math.cos(a) * 1920) });
      expect(v8Dir16FromVelocity(s.vx, s.vy)).toBe(d);
      const id = playerShotSpriteId(s, undefined, true);
      expect(id).toMatch(new RegExp(`^v8_shot_seeker_micro_m_d${String(d).padStart(2, '0')}_`));
      headings.add(id.replace(/_\d$/, ''));
      const [sample] = samplePlayerShots([s], 1, [], undefined, true);
      expect(isV8DirectionalSprite(sample!.spriteId)).toBe(true);
      expect(sample!.rotation).toBe(0);
    }
    expect(headings.size).toBe(16);
    const thr = new Set([0, 2].map((age) => playerShotSpriteId(shot({ weaponId: 'wpn_seeker', shotClass: 0, ageTicks: age }), undefined, true)));
    expect(thr.size).toBe(2);
    const breach = OVERHAUL_BITS.seekerBreach; // Refit v2: the breach sprite keys off the renderer's remapped bit
    const kind = (o: Partial<PlayerShotSlot>) => playerShotSpriteId(shot({ weaponId: 'wpn_seeker', ...o }), undefined, true).replace(/^v8_shot_seeker_(.+)_d\d\d_\d$/, '$1');
    expect(kind({ weaponLevel: 1, shotClass: 0 })).toBe('micro_s');
    expect(kind({ weaponLevel: 6, shotClass: 0 })).toBe('micro_l');
    expect(kind({ weaponLevel: 4, shotClass: 3 })).toBe('cruise_lo');
    expect(kind({ weaponLevel: 6, shotClass: 3 })).toBe('cruise_hi');
    expect(kind({ weaponLevel: 6, shotClass: 3, upgradeMask: breach, armorPenBps: 2500 })).toBe('breach');
    expect(kind({ weaponLevel: 6, shotClass: 0, genDepth: 1, isShrapnel: true })).toBe('micro_s');
    expect(kind({ weaponLevel: 2, shotClass: 0, shotBehavior: SHOT_BEHAVIOR.FUSE })).toBe('cruise_lo');
    // Wasp Escort Ring orbit drones
    const orbiter = shot({ weaponId: 'wpn_seeker', shotBehavior: SHOT_BEHAVIOR.ORBIT, vx: 0, vy: 0, orbitAngleAng: 256, orbitAngVelAng: 12 });
    expect(playerShotSpriteId(orbiter, undefined, true)).toMatch(/^v8_shot_seeker_wasp_d\d\d_\d$/);
    // Every heading sprite holds a lime body, a dark outline and a hot thruster.
    for (const k of V8_SEEKER_KINDS) {
      for (let d = 0; d < 16; d++) {
        const s = sprites.get(V8_SEEKER_DIR_IDS[k][d]![0])!;
        const cols = new Set<number>();
        for (let i = 0; i < s.rgba.length; i += 4) if (s.rgba[i + 3]) cols.add((s.rgba[i]! << 16) | (s.rgba[i + 1]! << 8) | s.rgba[i + 2]!);
        expect(cols.has(0x0b0d1a), `${k} d${d} outline`).toBe(true);
        expect(cols.has(0xffffff), `${k} d${d} thruster`).toBe(true);
      }
    }
  });

  it('sprite trail puffs replace seeker trail squares; hits spawn the beam weld and the seeker burst', () => {
    expect(v8SeekerTrailSpriteId(0xffffff, 0, 9)).toBeNull(); // afterburner dash streaks keep their legacy look
    expect(v8SeekerTrailSpriteId(WEAPON.seeker.core, 0, 9)).toBe('v8_fx_seeker_ion_0');
    expect(v8SeekerTrailSpriteId(WEAPON.seeker.core, 8, 9)).toBe('v8_fx_seeker_ion_3');
    expect(new Set([0, 3, 5, 8].map((a) => v8SeekerTrailSpriteId(V03_LIVING.contrail, a, 9)))).toEqual(
      new Set(['v8_fx_seeker_puff_0', 'v8_fx_seeker_puff_1', 'v8_fx_seeker_puff_2', 'v8_fx_seeker_puff_3']),
    );
    vi.stubGlobal('location', { search: '?v8art=1' });
    try {
      for (const [weapon, frames] of [['wpn_beam', V8_BEAM_WELD_IDS], ['wpn_seeker', V8_SEEKER_BURST_IDS]] as const) {
        const world = createWorldState(createV07WorldInit({ contentHash: 0, seed: 3, sectorId: 'classic_s2', weapons: [weapon, null], startWeaponLevel: 6 }));
        const v = new VfxSystem(3);
        world.events.count = 0;
        const e = pushEvent(world.events, 'enemy_hit', world.tick, 0)!;
        e.xFx = 120 * FX_SCALE;
        e.yFx = 90 * FX_SCALE;
        e.value = 4242;
        e.chain = 3;
        e.weapon = weapon;
        v.ingestEvents(world.events, world);
        expect(v.coronas.some((c) => c.active && c.frames === frames), weapon).toBe(true);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps every beam lane ≥ 90% continuous from the nose to the top under the flag (stationary and flying down)', () => {
    const mask = new Uint8Array(PLAYFIELD_W * PLAYFIELD_H);
    for (const level of [1, 2, 3, 4, 5, 6] as const) {
      for (const dy of [0, 640]) {
        const world = createWorldState(createV07WorldInit({ contentHash: 0, seed: 5, sectorId: 'classic_s2', weapons: ['wpn_beam', null], startWeaponLevel: level }));
        const shots = world.pools.playerShots;
        const p = world.players[0]!;
        p.x = p.prevX = 135 * FX_SCALE;
        p.y = p.prevY = (dy === 0 ? 330 : 200) * FX_SCALE;
        const tier = WEAPONS.wpn_beam.tiers[level - 1]!;
        let cd = 0;
        for (let t = 0; t < 45; t++) {
          p.prevY = p.y;
          p.y += dy;
          if (cd-- <= 0) {
            cd = tier.cooldownTicks - 1;
            for (const em of tier.emitters) {
              const s = shots[allocPlayerShot(world)]!;
              Object.assign(s, shot({ weaponLevel: level, shotClass: em.shotClass ?? 0, radiusFx: em.hitboxRadiusFx, x: p.x + (em.offsetXFx ?? 0), y: p.y, originX: p.x + (em.offsetXFx ?? 0), originY: p.y, ageTicks: 0, vy: -em.speedFx, maxAgeTicks: 30 }));
            }
          }
          for (const s of shots) {
            if (!s.active) continue;
            s.y += s.vy;
            s.ageTicks++;
            if (s.y < -32 * FX_SCALE) s.active = false;
          }
          if (t < 32) continue;
          for (const a of [0, 0.5, 1]) {
            rasterizePlayerVfxMask(samplePlayerShots(shots, a, [], world.players, true), baked, mask);
            const noseRow = Math.round((p.prevY + (p.y - p.prevY) * a) / FX_SCALE) - 12;
            for (const em of tier.emitters) {
              const laneX = Math.round(135 + (em.offsetXFx ?? 0) / FX_SCALE);
              let lit = 0;
              for (let y = 0; y < noseRow; y++) if (mask[y * PLAYFIELD_W + laneX] === 1) lit++;
              expect(lit / noseRow, `Lv${level} dy${dy} lane ${laneX} t${t} a${a}`).toBeGreaterThanOrEqual(0.9);
            }
          }
        }
      }
    }
  });

  it('keeps body colours distinct (ΔE2000) from terrain, magenta bullets and the other four weapons', () => {
    const refs: Record<string, number> = {
      grass: 0x3c9a3e,
      grass_lt: 0x62b84a,
      forest: 0x164a24,
      sand: 0xdfc083,
      dune_s6: 0xd8a866,
      snow_s9: 0xdde2dc,
      ice_s9: 0xa6bfd2,
      sea_dark: 0x062947,
      sea_s9: 0x0a2633,
      tarmac: 0x525964,
      concrete: 0xafb4ba,
      enemy_bullet: 0xff38d4,
      enemy_bullet_glow: 0xd41ae8,
      flamer: 0xff8c1c,
      flame: WEAPON.flame.core,
      spread: 0x08e8dc,
    };
    const beamBody = dominantColour(sprites.get(V8_BEAM_CORE_IDS[6][0])!);
    const seekerBody = WEAPON.seeker.bright;
    const rows: string[] = [];
    for (const [name, body] of [['beam', beamBody], ['seeker', seekerBody]] as const) {
      let min = Infinity;
      const cells: string[] = [];
      for (const [k, c] of Object.entries(refs)) {
        const d = deltaE00(body, c);
        min = Math.min(min, d);
        cells.push(`${k} ${d.toFixed(1)}`);
        expect(d, `${name} vs ${k}`).toBeGreaterThanOrEqual(k.startsWith('enemy') ? 60 : 15);
      }
      rows.push(`${name} #${body.toString(16)} min ${min.toFixed(1)} | ${cells.join(', ')}`);
    }
    const mutual = deltaE00(beamBody, seekerBody);
    expect(mutual).toBeGreaterThanOrEqual(15);
    console.log(`[x1 ΔE2000]\n${rows.join('\n')}\nbeam vs seeker ${mutual.toFixed(1)}`);
  });

  it('opaque-core coverage: 2P Lv 6 (plain + Overhauls) within budget; mean coverage before/after logged', () => {
    const measure = (weapon: WeaponId, level: 1 | 4 | 6, coop: boolean, v8: boolean, mask = 0) => {
      const snap = mask === 0 ? null : { weaponId: weapon, weaponLevel: level, upgradeMask: mask, modules: [] };
      const world: WorldState = createWorldState(
        createV07WorldInit({
          contentHash: 0,
          seed: 19,
          mode: coop ? 'coop' : 'solo',
          sectorId: 'classic_s2',
          weapons: [weapon, coop ? weapon : null],
          startWeaponLevel: level,
          initialAutofire: [true, coop],
          practiceSnapshot: [snap, coop ? snap : null],
        }),
      );
      for (const p of world.players) p.iFrames = 9999;
      const vfx = new VfxSystem(19);
      let sum = 0;
      let peak = 0;
      let n = 0;
      const out: PlayerShotRenderSample[] = [];
      for (let t = 0; t < 100; t++) {
        stepWorld(world, INPUT_BIT.FIRE, INPUT_BIT.FIRE, CONTENT_REGISTRY);
        vfx.ingestEvents(world.events, world);
        vfx.step();
        if (t < 35) continue;
        samplePlayerShots(world.pools.playerShots, 0.5, out, world.players, v8);
        appendMuzzleSamples(vfx, world, 0.5, out, v8);
        appendArcBoltSamples(vfx, out, v8);
        const cov = measurePlayerVfxCoverage(out, baked as ReadonlyMap<SpriteId, RawBakedSprite>);
        sum += cov.coverageRatio;
        peak = Math.max(peak, cov.coveredPx);
        n++;
      }
      return { mean: sum / n, peak };
    };
    const lines: string[] = [];
    for (const weapon of ['wpn_beam', 'wpn_seeker'] as const) {
      for (const [label, level, coop] of [['solo Lv1', 1, false], ['solo Lv4', 4, false], ['solo Lv6', 6, false], ['2P Lv6', 6, true]] as const) {
        const before = measure(weapon, level, coop, false);
        const after = measure(weapon, level, coop, true);
        lines.push(`${weapon} ${label}: before ${(before.mean * 100).toFixed(2)}% (peak ${before.peak} px) → after ${(after.mean * 100).toFixed(2)}% (peak ${after.peak} px)`);
        expect(after.peak, `${weapon} ${label}`).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
        if (level === 6 && coop) expect(after.peak).toBeGreaterThan(1_000);
      }
    }
    const overhauls: readonly [WeaponId, string, number][] = [
      ['wpn_beam', 'Rail III', overhaulBit('wu_beam_rail_1') | overhaulBit('wu_beam_rail_2') | overhaulBit('wu_beam_rail_3')],
      ['wpn_beam', 'Kaleidoscope III', overhaulBit('wu_beam_refr_1') | overhaulBit('wu_beam_refr_2') | overhaulBit('wu_beam_refr_3')],
      ['wpn_seeker', 'Static III', overhaulBit('wu_seeker_static_1') | overhaulBit('wu_seeker_static_2') | overhaulBit('wu_seeker_static_3')],
      ['wpn_seeker', 'Escort III', overhaulBit('wu_seeker_escort_1') | overhaulBit('wu_seeker_escort_2') | overhaulBit('wu_seeker_escort_3')],
    ];
    for (const [weapon, name, mask] of overhauls) {
      const before = measure(weapon, 6, true, false, mask);
      const after = measure(weapon, 6, true, true, mask);
      lines.push(`${weapon} 2P Lv6 ${name}: before ${(before.mean * 100).toFixed(2)}% (peak ${before.peak} px) → after ${(after.mean * 100).toFixed(2)}% (peak ${after.peak} px)`);
      expect(after.peak, `${weapon} ${name}`).toBeLessThanOrEqual(PLAYER_FIRE_MAX_COVERAGE_PX);
    }
    console.log(`[x1 coverage, classic_s2 seed 19 ticks 35–99, alpha 0.5]\n${lines.join('\n')}`);
  });

  // p1: Seeker swarm clustering invariant (fewer, larger outlined missiles; every shot represented; nothing where no shot is)
  it('p1: merges tightly clustered seeker swarms into fewer larger missiles while representing every active shot', () => {
    const tightSwarm: PlayerShotSlot[] = [
      shot({ uid: 1, weaponId: 'wpn_seeker', weaponLevel: 6, shotClass: 0, x: 100 * 256, y: 200 * 256, vx: 0, vy: -1920 }),
      shot({ uid: 2, weaponId: 'wpn_seeker', weaponLevel: 6, shotClass: 0, x: 104 * 256, y: 196 * 256, vx: 60, vy: -1900 }),
      shot({ uid: 3, weaponId: 'wpn_seeker', weaponLevel: 6, shotClass: 0, x: 106 * 256, y: 202 * 256, vx: -50, vy: -1910 }),
      shot({ uid: 4, weaponId: 'wpn_seeker', weaponLevel: 6, shotClass: 0, x: 102 * 256, y: 198 * 256, vx: 20, vy: -1920 }),
      // Isolated distant missile must remain its own sprite at its exact position
      shot({ uid: 5, weaponId: 'wpn_seeker', weaponLevel: 6, shotClass: 0, x: 210 * 256, y: 120 * 256, vx: 0, vy: -1920 }),
    ];
    const samples = samplePlayerShots(tightSwarm, 1, [], undefined, true);
    expect(samples.length).toBe(2);
    // Merged cluster promotes to `cruise_hi` (>= 4 merged shots) near centroid (103, 199)
    expect(samples[0]!.spriteId).toContain('cruise_hi');
    expect(Math.hypot(samples[0]!.x - 103, samples[0]!.y - 199)).toBeLessThan(1);
    // Distant missile stays unmerged at (210, 120)
    expect(Math.hypot(samples[1]!.x - 210, samples[1]!.y - 120)).toBeLessThan(0.5);
    // Every active shot is within 15 px of a drawn sample
    for (const s of tightSwarm) {
      const sx = s.x / 256;
      const sy = s.y / 256;
      expect(samples.some((sm) => Math.hypot(sm.x - sx, sm.y - sy) <= 15)).toBe(true);
    }
    // Nothing is drawn where no shot is (every drawn sample is within 15 px of an active shot)
    for (const sm of samples) {
      expect(tightSwarm.some((s) => Math.hypot(sm.x - s.x / 256, sm.y - s.y / 256) <= 15)).toBe(true);
    }
  });
});
