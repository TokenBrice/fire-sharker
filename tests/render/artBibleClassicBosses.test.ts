// Art-bible suite for the ten Classic boss packs (assets/sprites/s2-boss is the Stage 2 gantry). The PACKS rows hold the
// hash pins and the shared contract; each describe below holds what only that boss answers to: legacy id coverage, size,
// sim sockets, generator constants and every sprite its overlay can draw.
import { beforeEach, describe, expect, it } from 'vitest';
import { CLASSIC_BOSSES } from '@content/classic/classicBosses';
import { type BossOverlayPartInfo, type BossOverlaySprite, type BossOverlayState, type BossPartPose } from '@render/bossVisuals';
import { BOSS_C2_VISUAL_SPEC, V8_C2_DAMAGE_SPOTS, v8C2Overlay } from '@render/bossVisualsClassic/c2Gantry';
import { ENEMY_BULLET } from '@render/palette';
import { resolveV8Mapping, V8_UNIT_RIGS, v8DirIndex } from '@render/sprites/v8Packs';
import { ENEMIES } from '@content/enemies';
import {
  V8_C1_DAMAGE_SPOTS, V8_C1_ENEMY_ID, V8_C1_HULL_SHADOW, v8C1Overlay, v8C1Reset, type V8C1Sprite, v8C1Tier,
} from '@render/bossVisualsClassic/c1MiniBoss';
import { BOSS_C3_VISUAL_SPEC, V8_C3_DAMAGE_SPOTS, V8_C3_HULL_SHADOW, V8_C3_WASH_FRAMES, v8C3Overlay } from '@render/bossVisualsClassic/c3Battleship';
import {
  BOSS_C4_VISUAL_SPEC, V8_C4_BOGIE_FRAMES, V8_C4_BOGIE_PX, V8_C4_BOGIES, V8_C4_CROWN_FRAMES, V8_C4_DAMAGE_SPOTS, V8_C4_HULL_SHADOW, V8_C4_TRESTLE_SHADOW, V8_C4_TRESTLE_YS, v8C4CrownFrame, v8C4Overlay,
} from '@render/bossVisualsClassic/c4RailDome';
import {
  BOSS_C5_VISUAL_SPEC, V8_C5_DAMAGE_SPOTS, V8_C5_DUST_FRAMES, V8_C5_FAN_FRAMES, V8_C5_FANS, V8_C5_HOVER_SHADOW, V8_C5_NOZZLES, V8_C5_SECONDARIES, v8C5Overlay,
} from '@render/bossVisualsClassic/c5HoverTank';
import {
  BOSS_C6_VISUAL_SPEC, V8_C6_BAY, V8_C6_DAMAGE_SPOTS, V8_C6_DORSAL, V8_C6_ENGINES, V8_C6_FLY_SHADOW, V8_C6_PIECES, v8C6EngineStates, v8C6Overlay,
} from '@render/bossVisualsClassic/c6SuperBomber';
import {
  BOSS_C7_VISUAL_SPEC, V8_C7_AIR_SHADOW, V8_C7_BANK_ROLL_DEG, V8_C7_DEAD_ENGINES, V8_C7_DORSAL, V8_C7_ENGINES, V8_C7_FALL_ANGLES, V8_C7_FALL_SCALES, V8_C7_ROLL_Z, V8_C7_TAIL, V8_C7_TAIL_DIRS, V8_C7_TIP, V8_C7_WING_SCALE, v8C7Overlay,
} from '@render/bossVisualsClassic/c7BomberTrio';
import {
  BOSS_C8_VISUAL_SPEC, V8_C8_DAMAGE_SPOTS, V8_C8_FUNNEL, V8_C8_HULL_SHADOW, V8_C8_LIFTS, V8_C8_PIT_FRAMES, V8_C8_RADAR, V8_C8_WASH_FRAMES, v8C8LiftDepth, v8C8Overlay,
} from '@render/bossVisualsClassic/c8Carrier';
import {
  BOSS_C9_VISUAL_SPEC, resetV8C9OverlayMemo, V8_C9_CMD_DAMAGE, V8_C9_CMD_FANS, V8_C9_ESC_DAMAGE, V8_C9_ESC_FANS, V8_C9_ESC_TURRET, V8_C9_FRAMES, V8_C9_SPIN_TICKS, v8C9EscortTier, v8C9Overlay,
} from '@render/bossVisualsClassic/c9HovercraftTrio';
import {
  BOSS_C10_VISUAL_SPEC, V8_C10_ALARMS, V8_C10_BATTERY, V8_C10_BEAM, V8_C10_BREACHES, V8_C10_DAMAGE_SPOTS, V8_C10_FISSURE, V8_C10_GALLERIES, V8_C10_GRATES, V8_C10_HULL_SHADOW, V8_C10_LAMPS, V8_C10_STACKS, V8_C10_TALL_SHADOW, v8C10Overlay,
} from '@render/bossVisualsClassic/c10MegaFortress';
import { turretBarrelRotation } from '@render/renderer';
import {
  type BossRow, describeBossPacks, dirIds, type Entry, expectFamilies, expectOneFrame, expectOverlay,
  expectPartsOnSim, hsv, loadPack, loopIds, pad, rampSet, replacedIds, simOffset, sweepOverlay, tagged, untagged,
} from './support/artBible';

/** Spread between the strongest and weakest channel, 0..255: greys carry no usable hue. */
const chroma = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b);

const PACKS: readonly BossRow[] = [
  {
    dir: 's2-boss',
    manifest: 'f5d92ef211ea3c2bd5ee3cc5bbca1c543696d8e75434a3abd6fe349dc24e35b3',
    image: '50ba36639e7b1a825fdd65e1d8d6a55eea4d3a8a88a343b07a526b8ca7ad42ab',
    prefix: 'v8b_c2_',
    // Core states sit sunk inside the hull's iris collar (their rim is the hull's), so they skip the edge checks.
    structure: untagged('fx', 'scar', 'core'),
    bigCap: 24,
    budget: (e) => (e.tags.includes('fx') ? null : 'machine'),
  },
  {
    dir: 'c1-boss',
    manifest: 'a2dc1a29692cb585c5e7ff96b4bc39744718c5bd6a9d18bf07653c00488b1cb7',
    image: 'f8d4cf08ce26261bc9dbf77e04b3021ae0d5e2f72910c16d6f55ea02432a1f6b',
    prefix: 'v8b_c1_',
    structure: untagged('fx', 'scar', 'treads'),
    big: tagged('hull', 'hulk', 'scar', 'treads'),
    bigCap: 24,
    budget: (e) => (e.tags.includes('fx') ? null : 'machine'),
    rimMinPx: 20, // the gun seen end-on is a few px wide
    span: [0.45, (e) => untagged('fx', 'scar', 'treads', 'gun')(e) && e.w >= 20 && e.h >= 20],
  },
  {
    dir: 'c3-boss',
    manifest: 'c6e7d5ac10e0ac99192ad87a8f1f83c6ca2c65af9fe6a30fccdd3a9812307e5e',
    image: '6eaddd39226fb85f6a8d4c155803e8ba7b23499bfb5c62f35f3e3bd6cf6e6d03',
    prefix: 'v8b_c3_',
    structure: untagged('fx', 'scar', 'core', 'secondary', 'radar'),
    span: [0.45, ['hull', 'turret_d04', 'wreck']],
  },
  {
    dir: 'c4-boss',
    manifest: '9753881bb43a989a789786f839503e97cd30c76ab475b9712a44fa439cc908fd',
    image: '8a3d14c0ec176eab2642ab42fdc48a002a73d78bfc855127bdd00f76431502f3',
    prefix: 'v8b_c4_',
    // Core states sit inside the dome's well, the crown is cut from the dome, and bogies / trucks / the trestle are small
    // multi-plane machinery seen edge-on: the hull and parts carry the strict edge checks.
    structure: untagged('fx', 'scar', 'core', 'crown', 'shutter', 'bogie', 'truck', 'track'),
    budget: (e) => (tagged('fx', 'hulk', 'track')(e) ? null : 'machine'),
    span: [0.45, ['hull', 'crown_0', 'cannon_d04', 'gun_car', 'wreck']],
  },
  {
    dir: 'c5-boss',
    manifest: 'ec8b30e2225534a2c14966d1df9f75a04d4c8bc8e34cd2532dbabfc5cc291fb9',
    image: '331ec0d52be427484f4ffa407a7447c9dd4bc3373bd9d47302ba19413b538d15',
    prefix: 'v8b_c5_',
    structure: untagged('fx', 'scar', 'core', 'secondary', 'shutter'),
    span: [0.45, ['hull', 'podl_d04', 'podr_d04', 'core_locked', 'wreck']],
  },
  {
    dir: 'c6-boss',
    manifest: 'af3c45a2d7b3b5a3842dee4c6e4d4a68aa0962c7fc398aa7d9ba720c7c0aaf97',
    image: '6c421ac21d0f14dcd28fcbefabf6bef857f02ee4347ac480c7bbf4386ca71339',
    prefix: 'v8b_c6_',
    // Props, bay frames and shadow twins are 2D.
    structure: untagged('fx', 'scar', 'core', 'prop', 'bay', 'dorsal', 'shadow', 'piece'),
    big: (e) => ['v8b_c6_hull', 'v8b_c6_wreck', 'v8b_c6_wreck_sh'].includes(e.id) || tagged('scar', 'piece')(e),
    litExempt: tagged('wreck'),
    span: [0.5, ['hull', 'gunf_d04', 'wreck']],
  },
  {
    dir: 'c7-boss',
    manifest: '4b919cd29a24850092887de4241444e0b794a12f8238611fe0d229401ceeccda',
    image: 'a2f52cdca26eb5d22ae04af0902c1b69b916430ab530dfe2a2dcc441b9a260ca',
    prefix: 'v8b_c7_',
    layer: 'L3_AirUnits',
    // Airframes at full health only: damage frames carry deliberate pits and holes.
    structure: (e) => (e.tags.includes('ship') && !e.tags.includes('damage')) || tagged('turret', 'core', 'fall', 'piece')(e),
    big: tagged('ship', 'fall', 'piece'),
    budget: (e) => (e.tags.includes('ship') ? e.ship ?? 'unnamed' : null), // one budget per ship, across bank and damage frames
    rimExempt: () => false,
    litExempt: (e) => !e.tags.includes('ship') || e.w < 40 || e.h < 40,
    span: [0.45, (e) => e.tags.includes('ship') || e.id === 'v8b_c7_turret_d04'],
  },
  {
    dir: 'c8-boss',
    manifest: '168391f45f81ac602136b0497f5eba4a048526647ef8c2019dc2c109502cc5e3',
    image: '8221771b94aeb1fb2906e43199829f5b0c7cb642233ff7418b5778c469950cbc',
    prefix: 'v8b_c8_',
    // Core states and lowered-lift pits sit inside the hull's hazard-ringed wells (their rim is the deck's); the
    // elevator wrecks are open burning pits.
    structure: untagged('fx', 'scar', 'core', 'radar', 'pit', 'wreck'),
    span: [0.45, ['hull', 'lift_d04', 'wreck', 'pit_3']],
  },
  {
    dir: 'c9-boss',
    manifest: '770831727d79470fc2d6d95ec8d8d77b9f35cd6b8201a171a71cfd7c5d368fa2',
    image: '9e46922e59e0791f88fa18ef0c42ff3e281e56ba5611a4a551454f64b5ec632c',
    prefix: 'v8b_c9_',
    structure: (e) => untagged('fx', 'scar', 'core', 'fan', 'spin', 'hulk', 'wreck', 'shutter')(e) && !e.id.includes('eturret'),
    big: (e) => ['v8b_c9_hull', 'v8b_c9_escort_a', 'v8b_c9_escort_g', 'v8b_c9_wreck'].includes(e.id) || tagged('scar', 'hulk', 'spin')(e),
    // one budget per craft: the hull and its damage overlays
    budget: (e) => /^v8b_c9_(?:escort_|edmg_)([ag])(?:_\d+)?$/.exec(e.id)?.[1] ?? (/^v8b_c9_(?:hull$|dmg)/.test(e.id) ? 'command' : null),
    rimMax: 0.92,
    rimExempt: () => false,
    span: [0.5, ['hull', 'escort_a', 'escort_g', 'gun_d08', 'wreck']],
  },
  {
    dir: 'c10-boss',
    manifest: 'c6800c8419af9ef0b405f408449108e2a580fc5290a54d76c8beadab64ffb78e',
    image: '1690dc070139b20a133aea32b2ef280e2e9fefcc019b14f701b13015190830ee',
    prefix: 'v8b_c10_',
    structure: untagged('fx', 'scar', 'core', 'shadow'),
    big: (e) => ['v8b_c10_hull', 'v8b_c10_wreck', 'v8b_c10_shadow_tall'].includes(e.id) || e.tags.includes('scar'),
    budget: (e) => (tagged('fx', 'hulk', 'shadow')(e) ? null : 'machine'),
    rimExempt: tagged('hulk', 'wreck'),
    litExempt: tagged('wreck'),
    span: [0.45, ['hull', 'gun_d08', 'main_d08', 'wreck']],
  },
];

describeBossPacks(PACKS);

describe('s2-boss: boss_c2_gantry', () => {
  const pack = loadPack('s2-boss');
  const { manifest, byId, inspect } = pack;
  it('replaces all 19 legacy Stage 2 boss sprites, and the turrets resolve through one 9-direction set', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_c2_core_bay', 'boss_c2_core_exposed', 'boss_c2_core_locked', 'boss_c2_crawler',
      'boss_c2_hulk_split', 'boss_c2_hull', 'boss_c2_hull_scar_1', 'boss_c2_hull_scar_2',
      'boss_c2_hull_scar_3', 'boss_c2_shutter_left', 'boss_c2_shutter_right', 'boss_c2_tread_armor_l',
      'boss_c2_tread_armor_r', 'boss_c2_treads_0', 'boss_c2_treads_1', 'boss_c2_turret_l',
      'boss_c2_turret_r', 'boss_c2_turret_wreck', 'boss_c2_turret_wreck_1',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c2_turret', count: 9, replaces: 'boss_c2_turret_l' },
      { base: 'v8b_c2_turret', count: 9, replaces: 'boss_c2_turret_r' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c2_hull')).toBe('v8b_c2_hull');
    expect(mapping.aliases.get('boss_c2_hulk_split')).toBe('v8b_c2_wreck');
    expect(mapping.aliases.get('boss_c2_turret_l')).toBe('v8b_c2_turret_d04');
    expect(mapping.dirSets.get('boss_c2_turret_r')).toEqual({ base: 'v8b_c2_turret', count: 9 });
    expectOneFrame(pack, dirIds('v8b_c2_turret', 9));
  });

  it('is colossal: hull 200-230 px wide, boom reaching far past the deck', () => {
    const hull = inspect(byId.get('v8b_c2_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(200);
    expect(hull.bbox[0]).toBeLessThanOrEqual(230);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(140);
    const boom = byId.get('v8b_c2_boom_intact')!;
    expect(boom.h - boom.anchorY).toBeGreaterThanOrEqual(120); // boom tip >= 120 px in front of the boss origin
  });

  it('sim sockets are untouched: visual parts sit exactly on the sim part offsets', () => {
    const def = CLASSIC_BOSSES.boss_c2_gantry;
    const unit = def.parts.find((q) => q.id === 'boss_c2_gantry_turret_r')!.offsetXFx / 52;
    expectPartsOnSim(def, BOSS_C2_VISUAL_SPEC.parts, unit);
  });

  it('damage spots match the generator table', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossC2CraneFx.ts');
    expect(V8_C2_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers and the defeat sequence', () => {
    expect(BOSS_C2_VISUAL_SPEC.overlay).toBe(v8C2Overlay);
    expect(BOSS_C2_VISUAL_SPEC.hulkWhole).toBe(true);
    const parts = ['boss_c2_gantry_turret_l', 'boss_c2_gantry_turret_r', 'boss_c2_gantry_tread_l', 'boss_c2_gantry_tread_r', 'boss_c2_gantry_crawler'];
    const seen = sweepOverlay(pack, v8C2Overlay, [
      [0, 0, 100, -1, parts], [0, 0, 0, -1, parts], [0, 1, 0, -1, parts.slice(1)], [1, 2, 0, -1, parts.slice(3)],
      [1, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 140, []], [0, 3, 0, 155, []],
    ], { known: new Set(['boss_c2_hull']) });
    // Whole-hulk wreck fires and soot fade with computeSplitHulkAlpha(age): 1 at 120, 0.5 at 140, 0 at 155
    for (const [age, expected] of [[120, 1], [140, 0.5], [155, 0]] as const) {
      const out: BossOverlaySprite[] = [];
      v8C2Overlay({
        time: 500.5 + age, tick: 500 + age, phaseIndex: 0, scarTier: 3, entryTicksLeft: 0, wreckAge: age, x: 135,
        partAlive: () => false,
      }, out);
      const fires = out.filter((o) => o.id.startsWith('v8b_c2_fire_') && o.alpha > 0);
      if (expected === 0) expect(fires).toHaveLength(0);
      else {
        expect(fires.length).toBeGreaterThan(0);
        expect(fires.every((o) => o.alpha === expected)).toBe(true);
      }
    }
    expectFamilies(seen, ['v8b_c2_boom_intact', 'v8b_c2_boom_buckled', 'v8b_c2_trolley', 'v8b_c2_hook', 'v8b_c2_radar', 'v8b_c2_smoke', 'v8b_c2_fire', 'v8b_c2_dust', 'v8b_c2_spark', 'boss_c2_hull']);
    // the v8 spec references only pack sprites (or legacy ids the pack replaces)
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const a of BOSS_C2_VISUAL_SPEC.animatedLayers) for (const f of a.frames) expect(byId.has(f), f).toBe(true);
    for (const s of BOSS_C2_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
    for (const s of BOSS_C2_VISUAL_SPEC.shadowParts) expect(byId.has(s.spriteId) || replaced.has(s.spriteId), s.spriteId).toBe(true);
  });
});

describe('c1-boss: enemy_classic_heavy_tank', () => {
  const pack = loadPack('c1-boss');
  const { manifest, byId, inspect } = pack;
  it('replaces both legacy Stage 1 mini-boss sprites; turret, damaged turret and gun are full 16-direction sets', () => {
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    expect([...replaced].sort()).toEqual(['enemy_classic_heavy_tank', 'enemy_classic_heavy_tank_husk']);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c1_turret', count: 16, replaces: 'v8b_c1_turret' },
      { base: 'v8b_c1_turretx', count: 16, replaces: 'v8b_c1_turretx' },
      { base: 'v8b_c1_gun', count: 16, replaces: 'v8b_c1_gun' },
    ]);
    const mapping = resolveV8Mapping([manifest], (id) => id === V8_C1_ENEMY_ID);
    expect(mapping.aliases.get('enemy_classic_heavy_tank')).toBe('v8b_c1_hull');
    expect(mapping.aliases.get('enemy_classic_heavy_tank_husk')).toBe('v8b_c1_wreck');
    expect(mapping.dirSets.has('enemy_classic_heavy_tank')).toBe(false); // the hull never turns
    for (const base of ['v8b_c1_turret', 'v8b_c1_turretx', 'v8b_c1_gun']) {
      for (let d = 0; d < 16; d++) expect(byId.get(`${base}_d${pad(d)}`)?.dir, `${base}_d${pad(d)}`).toBe(d);
    }
  });

  it('turret pivot = unit centre = bullet origin: the south gun runs straight down from the anchor, the north gun up', () => {
    const south = byId.get('v8b_c1_gun_d08')!;
    expect(south.anchorX).toBeGreaterThanOrEqual(0);
    expect(south.anchorX).toBeLessThan(south.w);
    expect(south.anchorY).toBeLessThan(0); // the gun starts past the mantlet, below the pivot
    expect(south.h - south.anchorY).toBeGreaterThanOrEqual(56); // muzzle >= 56 px in front of the centre
    const north = byId.get('v8b_c1_gun_d00')!;
    expect(north.anchorY).toBeGreaterThanOrEqual(north.h); // pointing up, the whole gun is above the pivot
    const turret = byId.get('v8b_c1_turret_d08')!;
    expect(Math.abs(turret.anchorX - turret.w / 2)).toBeLessThanOrEqual(2);
  });

  it('size: imposing over a 18 px hitbox, yet clearly smaller than the Stage 2 gantry fortress', () => {
    const hull = inspect(byId.get('v8b_c1_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(70);
    expect(hull.bbox[0]).toBeLessThanOrEqual(90);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(90);
    const s2Hull = loadPack('s2-boss').byId.get('v8b_c2_hull')!;
    expect(hull.bbox[0] * hull.bbox[1]).toBeLessThan(0.5 * s2Hull.w * s2Hull.h);
    // the sim is untouched: one 18 px hitbox; the curtain (main gun) and aimed pair (coaxial) both fire from the centre
    const def = ENEMIES.enemy_classic_heavy_tank;
    expect(def.hitboxRadiusFx).toBe(4_608);
    expect(def.attacks.map((a) => a.pattern)).toEqual(['curtain', 'aimed']);
  });

  beforeEach(() => v8C1Reset());

  it('rig: long hard hull shadow; damage spots match the generator table; HP tiers', async () => {
    expect(V8_UNIT_RIGS.enemy_classic_heavy_tank?.shadow).toEqual(V8_C1_HULL_SHADOW);
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossC1/fx.ts');
    expect(V8_C1_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect([1, 0.69, 0.39, 0.14].map(v8C1Tier)).toEqual([0, 1, 2, 3]);
  });

  it('every overlay sprite exists in the pack, across aim, fire events, tread phases and damage tiers', () => {
    const seen = new Set<string>();
    let uid = 1;
    for (const hp of [1, 0.6, 0.3, 0.1]) {
      uid++;
      let timers = [30, 64];
      for (let t = 0; t < 300; t++) {
        // count the sim timers down and reset them like the sim does when an attack fires
        timers = timers.map((v, i) => (v <= 1 ? (i === 0 ? 80 : 24) : v - 1));
        const out: V8C1Sprite[] = [];
        v8C1Overlay({ uid, time: t + 0.5, hpFrac: hp, attackTimers: timers, aimRotation: (t / 40) % (Math.PI * 2) - Math.PI, groundY: t * 0.7 }, out);
        expectOverlay(pack, out);
        for (const o of out) seen.add(o.id);
      }
    }
    expectFamilies(seen, ['v8b_c1_tread', 'v8b_c1_dmg', 'v8b_c1_gun', 'v8b_c1_turret', 'v8b_c1_turretx', 'v8b_c1_muzzle', 'v8b_c1_coax', 'v8b_c1_smoke', 'v8b_c1_soot', 'v8b_c1_fire', 'v8b_c1_dust', 'v8b_c1_spark', 'v8b_c1_lamp_red_on']);
  });

  it('the turret slews toward the pilot instead of snapping, and the gun recoils on a main-gun shot', () => {
    const frameOf = (out: V8C1Sprite[]) => out.find((o) => o.layer === 'top' && o.id.startsWith('v8b_c1_turret_d'))!.id;
    const gun = (out: V8C1Sprite[]) => out.find((o) => o.layer === 'top' && o.id.startsWith('v8b_c1_gun_d'))!;
    let out: V8C1Sprite[] = [];
    v8C1Overlay({ uid: 7, time: 0, hpFrac: 1, attackTimers: [40, 20], aimRotation: 0, groundY: 0 }, out);
    expect(frameOf(out)).toBe('v8b_c1_turret_d08');
    out = [];
    v8C1Overlay({ uid: 7, time: 1, hpFrac: 1, attackTimers: [39, 19], aimRotation: -Math.PI / 2, groundY: 0 }, out);
    expect(frameOf(out)).toBe('v8b_c1_turret_d08'); // one tick later it has barely moved
    for (let t = 2; t < 40; t++) { out = []; v8C1Overlay({ uid: 7, time: t, hpFrac: 1, attackTimers: [40 - t, 20], aimRotation: -Math.PI / 2, groundY: 0 }, out); }
    expect(frameOf(out)).toBe('v8b_c1_turret_d04'); // ...and settles east
    expect(gun(out).x).toBe(0);
    out = [];
    v8C1Overlay({ uid: 7, time: 40, hpFrac: 1, attackTimers: [80, 20], aimRotation: -Math.PI / 2, groundY: 0 }, out); // timer reset = shot
    expect(gun(out).x).toBeLessThan(0); // pointing east, it kicks back west
    expect(out.some((o) => o.id.startsWith('v8b_c1_muzzle_'))).toBe(true);
  });
});

describe('c3-boss: boss_c3_battleship', () => {
  const pack = loadPack('c3-boss');
  const { manifest, byId, inspect } = pack;
  it('replaces all 17 legacy Stage 3 boss sprites, and the four main turrets resolve through one 9-direction set', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_c3_core_bay', 'boss_c3_core_exposed', 'boss_c3_core_locked', 'boss_c3_flak_l', 'boss_c3_flak_r',
      'boss_c3_hatch', 'boss_c3_hulk_split', 'boss_c3_hull', 'boss_c3_hull_scar_1', 'boss_c3_hull_scar_2',
      'boss_c3_hull_scar_3', 'boss_c3_shutter_left', 'boss_c3_shutter_right', 'boss_c3_turret_wreck',
      'boss_c3_turret_wreck_1', 'boss_c3_wake_0', 'boss_c3_wake_1',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c3_turret', count: 9, replaces: 'boss_c3_flak_l' },
      { base: 'v8b_c3_turret', count: 9, replaces: 'boss_c3_flak_r' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c3_hull')).toBe('v8b_c3_hull');
    expect(mapping.aliases.get('boss_c3_hulk_split')).toBe('v8b_c3_wreck');
    expect(mapping.aliases.get('boss_c3_flak_l')).toBe('v8b_c3_turret_d04');
    expect(mapping.dirSets.get('boss_c3_flak_r')).toEqual({ base: 'v8b_c3_turret', count: 9 });
    for (const fam of ['v8b_c3_turret', 'v8b_c3_sec']) expectOneFrame(pack, dirIds(fam, 9));
    for (let k = 0; k < V8_C3_WASH_FRAMES; k++) expect(byId.has(`v8b_c3_wash_${k}`), `wash ${k}`).toBe(true);
    expect(byId.has(`v8b_c3_wash_${V8_C3_WASH_FRAMES}`)).toBe(false);
  });

  it('dominates the screen: hull >= 130 px wide and >= 240 px long, wake trailing >= 150 px past the stern', () => {
    const hull = inspect(byId.get('v8b_c3_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(130);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(240);
    const wash = byId.get('v8b_c3_wash_0')!;
    const hullE = byId.get('v8b_c3_hull')!;
    expect(wash.h - wash.anchorY - (hullE.h - hullE.anchorY)).toBeGreaterThanOrEqual(150);
  });

  it('flag on: dreadnought data (wash via overlay, one full-size scar layer, long water shadow, whole hulk)', () => {
    expect(BOSS_C3_VISUAL_SPEC.overlay).toBe(v8C3Overlay);
    expect(BOSS_C3_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_C3_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_C3_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_c3_dmg_1', 'v8b_c3_dmg_2', 'v8b_c3_dmg_3'], offsetX: 0, offsetY: 0 }]);
    const sh = BOSS_C3_VISUAL_SPEC.shadowParts[0]!;
    expect([sh.shadowDx, sh.shadowDy]).toEqual([...V8_C3_HULL_SHADOW]);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = CLASSIC_BOSSES.boss_c3_battleship;
    const unit = def.parts.find((q) => q.id === 'boss_c3_battleship_flak_fr')!.offsetXFx / 50;
    expectPartsOnSim(def, BOSS_C3_VISUAL_SPEC.parts, unit);
    const { SOCKETS } = await import('../../tools/spritegen/units/bossC3/hull.ts');
    const sim = simOffset(def, unit);
    expect(SOCKETS.core).toEqual(sim('boss_c3_battleship_core'));
    expect(SOCKETS.hatch).toEqual(sim('boss_c3_battleship_hatch'));
    expect([...SOCKETS.turrets].map((t) => [...t]).sort()).toEqual(
      ['flak_fl', 'flak_fr', 'flak_rl', 'flak_rr'].map((k) => sim(`boss_c3_battleship_${k}`)).sort(),
    );
  });

  it('damage spots and wash constants match the generator', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossC3/damage.ts');
    const { WASH, HULL_SHADOW } = await import('../../tools/spritegen/units/bossC3/fx.ts');
    expect(V8_C3_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_C3_WASH_FRAMES).toBe(WASH.frames);
    expect([...V8_C3_HULL_SHADOW]).toEqual([...HULL_SHADOW]);
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers and the defeat sequence', () => {
    const parts = ['boss_c3_battleship_flak_fl', 'boss_c3_battleship_flak_fr', 'boss_c3_battleship_flak_rl', 'boss_c3_battleship_flak_rr', 'boss_c3_battleship_hatch'];
    const seen = sweepOverlay(pack, v8C3Overlay, [
      [0, 0, 100, -1, parts], [0, 0, 0, -1, parts], [0, 1, 0, -1, parts.slice(1)], [1, 2, 0, -1, parts.slice(3)],
      [1, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 150, []],
    ]);
    expectFamilies(seen, ['v8b_c3_wash', 'v8b_c3_radar', 'v8b_c3_sec', 'v8b_c3_bigsmoke', 'v8b_c3_bigsoot', 'v8b_c3_fire', 'v8b_c3_bigfire', 'v8b_c3_oil', 'v8b_c3_debris', 'v8b_c3_splash', 'v8b_c3_lamp_red_on', 'v8b_c3_glow_core']);
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const s of BOSS_C3_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
    for (const s of BOSS_C3_VISUAL_SPEC.shadowParts) expect(byId.has(s.spriteId) || replaced.has(s.spriteId), s.spriteId).toBe(true);
  });
});

describe('c4-boss: boss_c4_rail_dome', () => {
  const pack = loadPack('c4-boss');
  const { manifest, byId, inspect } = pack;
  const FORTRESS_PARTS = ['boss_c4_rail_dome_armor_l', 'boss_c4_rail_dome_armor_r', 'boss_c4_rail_dome_cannon_l', 'boss_c4_rail_dome_cannon_r'];
  const ALL_PARTS = [...FORTRESS_PARTS, 'boss_c4_rail_dome_gun_car'];
  function state(o: Partial<BossOverlayState> & { alive?: readonly string[] }): BossOverlayState {
    const alive = o.alive ?? ALL_PARTS;
    return {
      time: o.time ?? 0.5, tick: o.tick ?? 0, phaseIndex: o.phaseIndex ?? 0, scarTier: o.scarTier ?? 0,
      entryTicksLeft: o.entryTicksLeft ?? 0, wreckAge: o.wreckAge ?? -1, x: o.x ?? 110,
      partAlive: (id) => alive.includes(id),
    };
  }

  it('replaces every legacy Stage 4 boss sprite, and both rail cannons resolve through one 9-direction set', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_c4_armor_l', 'boss_c4_armor_r', 'boss_c4_bogie_0', 'boss_c4_bogie_1', 'boss_c4_cannon_l',
      'boss_c4_cannon_r', 'boss_c4_core_bay', 'boss_c4_core_exposed', 'boss_c4_core_locked',
      'boss_c4_gun_car', 'boss_c4_gun_car_bogie_0', 'boss_c4_gun_car_bogie_1', 'boss_c4_hulk_split',
      'boss_c4_hull', 'boss_c4_hull_scar_1', 'boss_c4_hull_scar_2', 'boss_c4_hull_scar_3',
      'boss_c4_shutter_left', 'boss_c4_shutter_right', 'boss_c4_turret_wreck', 'boss_c4_turret_wreck_1',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c4_cannon', count: 9, replaces: 'boss_c4_cannon_l' },
      { base: 'v8b_c4_cannon', count: 9, replaces: 'boss_c4_cannon_r' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c4_hull')).toBe('v8b_c4_hull');
    expect(mapping.aliases.get('boss_c4_hulk_split')).toBe('v8b_c4_wreck');
    expect(mapping.aliases.get('boss_c4_cannon_l')).toBe('v8b_c4_cannon_d04');
    expect(mapping.dirSets.get('boss_c4_cannon_r')).toEqual({ base: 'v8b_c4_cannon', count: 9 });
    expectOneFrame(pack, dirIds('v8b_c4_cannon', 9));
    expectOneFrame(pack, loopIds('v8b_c4_bogie_', V8_C4_BOGIE_FRAMES));
    expectOneFrame(pack, loopIds('v8b_c4_crown_', V8_C4_CROWN_FRAMES));
  });

  it('dominates the screen: hull >= 135 px wide (bogies and the gun car add ~30 more) and >= 140 px tall; trestles span the 270 px playfield', () => {
    const hull = inspect(byId.get('v8b_c4_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(135);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(140);
    const tr = byId.get('v8b_c4_trestle')!;
    // drawn screen-centred (x 135) whatever the boss x: both edges must clear the playfield
    expect(tr.anchorX).toBeGreaterThanOrEqual(135);
    expect(tr.w - tr.anchorX).toBeGreaterThanOrEqual(135);
  });

  it('flag on: railway-fortress data (overlay, one full-size scar layer, no shutters, the car stays as a wreck, whole hulk)', () => {
    expect(BOSS_C4_VISUAL_SPEC.overlay).toBe(v8C4Overlay);
    expect(BOSS_C4_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_C4_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_c4_dmg_1', 'v8b_c4_dmg_2', 'v8b_c4_dmg_3'], offsetX: 0, offsetY: 0 }]);
    expect(BOSS_C4_VISUAL_SPEC.cores[0]!.shutter).toBeUndefined();
    const car = BOSS_C4_VISUAL_SPEC.parts.find((p) => p.partId === 'boss_c4_rail_dome_gun_car')!;
    expect([car.hideWhenWrecked, car.wreckedSpriteId]).toEqual([false, 'v8b_c4_gun_car_wreck']);
    expect(BOSS_C4_VISUAL_SPEC.shadowParts.map((s) => s.partId)).toEqual(['boss_c4_rail_dome_gun_car']);
    expect(BOSS_C4_VISUAL_SPEC.animatedLayers.map((a) => a.partId)).toEqual(['boss_c4_rail_dome_gun_car']);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = CLASSIC_BOSSES.boss_c4_rail_dome;
    const unit = def.parts.find((q) => q.id === 'boss_c4_rail_dome_gun_car')!.offsetXFx / 72;
    expectPartsOnSim(def, BOSS_C4_VISUAL_SPEC.parts, unit);
    const core = def.parts.find((q) => q.id === 'boss_c4_rail_dome_core')!;
    expect([BOSS_C4_VISUAL_SPEC.cores[0]!.offsetX * unit, BOSS_C4_VISUAL_SPEC.cores[0]!.offsetY * unit]).toEqual([core.offsetXFx, core.offsetYFx]);
    const { SOCKETS, GUN_CAR_SLIDE } = await import('../../tools/spritegen/units/bossC4/hull.ts');
    const at = simOffset(def, unit);
    const sim = (id: string) => at(`boss_c4_rail_dome_${id}`);
    expect(SOCKETS.core).toEqual(sim('core'));
    expect(SOCKETS.gunCar).toEqual(sim('gun_car'));
    expect(SOCKETS.banks).toEqual([sim('armor_l'), sim('armor_r')]);
    expect(SOCKETS.cannons).toEqual([sim('cannon_l'), sim('cannon_r')]);
    expect(GUN_CAR_SLIDE * unit).toBe(def.parts.find((q) => q.id === 'boss_c4_rail_dome_gun_car')!.slideOffsetYFx);
  });

  it('geometry constants match the generator (damage spots, shadows, trestles, bogies, crown frames)', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossC4/damage.ts');
    const { HULL_SHADOW, TRESTLE_SHADOW } = await import('../../tools/spritegen/units/bossC4/fx.ts');
    const { BOGIES, TRESTLE_YS } = await import('../../tools/spritegen/units/bossC4/hull.ts');
    const { BOGIE_FRAMES, BOGIE_PX_PER_FRAME, CROWN_OPEN } = await import('../../tools/spritegen/units/bossC4/parts.ts');
    expect(V8_C4_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect([...V8_C4_HULL_SHADOW]).toEqual([...HULL_SHADOW]);
    expect([...V8_C4_TRESTLE_SHADOW]).toEqual([...TRESTLE_SHADOW]);
    expect([...V8_C4_TRESTLE_YS]).toEqual([...TRESTLE_YS]);
    expect(V8_C4_BOGIES).toEqual(BOGIES);
    expect(V8_C4_BOGIE_FRAMES).toBe(BOGIE_FRAMES);
    expect(V8_C4_BOGIE_PX).toBeCloseTo(BOGIE_PX_PER_FRAME, 9);
    expect(V8_C4_CROWN_FRAMES).toBe(CROWN_OPEN.length);
  });

  it('crown petals open with losses and phase, and only fully once the four fortress parts are gone', () => {
    expect(v8C4CrownFrame(state({}))).toBe(0);
    expect(v8C4CrownFrame(state({ phaseIndex: 1 }))).toBe(1);
    expect(v8C4CrownFrame(state({ phaseIndex: 1, alive: ALL_PARTS.slice(2) }))).toBe(3);
    expect(v8C4CrownFrame(state({ phaseIndex: 1, alive: ALL_PARTS.slice(3) }))).toBe(3);
    expect(v8C4CrownFrame(state({ alive: ['boss_c4_rail_dome_gun_car'] }))).toBe(4);
    expect(v8C4CrownFrame(state({ wreckAge: 10, alive: [] }))).toBe(4);
  });

  it('bogies roll with the traverse; trestles stay screen-fixed through the entry glide and the traverse', () => {
    const frameAt = (x: number) => { const out: BossOverlaySprite[] = []; v8C4Overlay(state({ x }), out); return out; };
    const bog = (x: number) => frameAt(x).find((o) => o.id.startsWith('v8b_c4_bogie_'))!.id;
    expect(bog(94)).not.toBe(bog(94 + V8_C4_BOGIE_PX * 1.01));
    expect(bog(94)).toBe(bog(94 + V8_C4_BOGIE_PX * V8_C4_BOGIE_FRAMES));
    for (const x of [80, 110, 134]) {
      const tr = frameAt(x).filter((o) => (o.id as string) === 'v8b_c4_trestle');
      expect(tr.map((o) => [x + o.x, 96 + o.y])).toEqual(V8_C4_TRESTLE_YS.map((y) => [135, 96 + y]));
    }
    // entry: the boss glides from y -48 at 1.5 px/tick; the trestles must not move on screen
    for (const left of [119, 90, 40, 23]) {
      const out: BossOverlaySprite[] = [];
      const tick = 1000 + (120 - left);
      v8C4Overlay(state({ entryTicksLeft: left, tick, time: tick }), out);
      const by = Math.min(96, -48 + 1.5 * (120 - left));
      const tr = out.find((o) => (o.id as string) === 'v8b_c4_trestle')!;
      expect(by + tr.y).toBeCloseTo(96 + V8_C4_TRESTLE_YS[0]!, 6);
    }
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers and the defeat sequence', () => {
    const seen = sweepOverlay(pack, v8C4Overlay, [
      [0, 0, 100, -1, ALL_PARTS], [0, 0, 0, -1, ALL_PARTS], [0, 1, 0, -1, ALL_PARTS.slice(1)], [1, 2, 0, -1, ALL_PARTS.slice(2)],
      [1, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 150, []],
    ], { state: (t) => ({ x: 80 + (t % 55) }) });
    expectFamilies(seen, ['v8b_c4_trestle', 'v8b_c4_trestle_sil', 'v8b_c4_bogie', 'v8b_c4_hull_sil', 'v8b_c4_wreck_sil', 'v8b_c4_crown', 'v8b_c4_bigsmoke', 'v8b_c4_bigsoot', 'v8b_c4_steam', 'v8b_c4_fire', 'v8b_c4_bigfire', 'v8b_c4_spark', 'v8b_c4_lamp_red_on', 'v8b_c4_glow_core']);
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const s of BOSS_C4_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
    for (const s of BOSS_C4_VISUAL_SPEC.shadowParts) expect(byId.has(s.spriteId) || replaced.has(s.spriteId), s.spriteId).toBe(true);
    for (const p of BOSS_C4_VISUAL_SPEC.parts) {
      for (const id of [p.liveSpriteId, p.wreckedSpriteId]) expect(byId.has(id) || replaced.has(id) || manifest.dirSets.some((d) => d.replaces === id), id).toBe(true);
    }
    for (const a of BOSS_C4_VISUAL_SPEC.animatedLayers) for (const f of a.frames) expect(byId.has(f), f).toBe(true);
  });
});

describe('c5-boss: boss_c5_hover_tank', () => {
  const pack = loadPack('c5-boss');
  const { manifest, byId, px, inspect, share } = pack;
  const POD_FAMILIES = ['v8b_c5_podl', 'v8b_c5_podr'] as const;

  it('replaces all 19 legacy Stage 5 boss sprites; each shield pod resolves through its own 9-direction set', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_c5_core_bay', 'boss_c5_core_exposed', 'boss_c5_core_locked', 'boss_c5_hulk_split',
      'boss_c5_hull', 'boss_c5_hull_scar_1', 'boss_c5_hull_scar_2', 'boss_c5_hull_scar_3', 'boss_c5_pod_l',
      'boss_c5_pod_r', 'boss_c5_shutter_left', 'boss_c5_shutter_right', 'boss_c5_thruster_0',
      'boss_c5_thruster_1', 'boss_c5_turbine_thruster_0', 'boss_c5_turbine_thruster_1',
      'boss_c5_turbine_thruster_2', 'boss_c5_turret_wreck', 'boss_c5_turret_wreck_1',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c5_podl', count: 9, replaces: 'boss_c5_pod_l' },
      { base: 'v8b_c5_podr', count: 9, replaces: 'boss_c5_pod_r' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c5_hull')).toBe('v8b_c5_hull');
    expect(mapping.aliases.get('boss_c5_hulk_split')).toBe('v8b_c5_wreck');
    expect(mapping.aliases.get('boss_c5_pod_l')).toBe('v8b_c5_podl_d04');
    expect(mapping.dirSets.get('boss_c5_pod_r')).toEqual({ base: 'v8b_c5_podr', count: 9 });
    for (const fam of [...POD_FAMILIES, 'v8b_c5_sec']) expectOneFrame(pack, dirIds(fam, 9));
    for (let k = 0; k < V8_C5_DUST_FRAMES; k++) expect(byId.has(`v8b_c5_dust_${k}`), `dust ${k}`).toBe(true);
    expect(byId.has(`v8b_c5_dust_${V8_C5_DUST_FRAMES}`)).toBe(false);
    for (let k = 0; k < V8_C5_FAN_FRAMES; k++) expect(byId.has(`v8b_c5_fan_${k}`), `fan ${k}`).toBe(true);
    expect(byId.has(`v8b_c5_fan_${V8_C5_FAN_FRAMES}`)).toBe(false);
  });

  it('dominates the screen and carries the pods: hull >= 180 px wide, >= 150 px tall, under both pods at peak glide', () => {
    const hullE = byId.get('v8b_c5_hull')!;
    const hull = inspect(hullE);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(180);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(150);
    const def = CLASSIC_BOSSES.boss_c5_hover_tank;
    for (const id of ['boss_c5_hover_tank_pod_l', 'boss_c5_hover_tank_pod_r']) {
      const p = def.parts.find((q) => q.id === id)!;
      const peak = (p.offsetXFx + (p.slideOffsetXFx ?? 0)) / 256;
      const y = Math.round(p.offsetYFx / 256);
      const pod = byId.get(`v8b_c5_pod${peak < 0 ? 'l' : 'r'}_d04`)!;
      // the pod's whole width at peak extension still lies over the hull (it glides in its channel, never in the air)
      const outer = peak + Math.sign(peak) * (pod.w / 2 - 4);
      expect(px(hullE, hullE.anchorX + Math.round(outer), hullE.anchorY + y)[3], `${id} at ${outer}`).toBe(255);
    }
  });

  it('never olive: the machine sprites stay out of the olive/green hue band the arena is painted in', () => {
    for (const e of manifest.sprites.filter(untagged('fx', 'scar', 'core', 'secondary', 'shutter'))) {
      const olive = share(e, (r, g, b) => { const [h, s] = hsv(r, g, b); return chroma(r, g, b) >= 24 && h >= 60 && h <= 150 && s > 0.25; });
      expect(olive, `${e.id} olive fraction`).toBe(0);
    }
  });

  it('flag on: hover-fortress data (overlay shadow + dust, one full-size scar layer, aiming pods, whole hulk)', () => {
    expect(BOSS_C5_VISUAL_SPEC.overlay).toBe(v8C5Overlay);
    expect(BOSS_C5_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_C5_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_C5_VISUAL_SPEC.shadowParts).toEqual([]);
    expect(BOSS_C5_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_c5_dmg_1', 'v8b_c5_dmg_2', 'v8b_c5_dmg_3'], offsetX: 0, offsetY: 0 }]);
    expect(BOSS_C5_VISUAL_SPEC.parts.map((p) => p.aimsAtPlayer)).toEqual([true, true]);
    const shutter = BOSS_C5_VISUAL_SPEC.cores[0]!.shutter!;
    const leaf = byId.get('v8b_c5_shutter_l')!;
    // the two leaves exactly cover the hatch: each leaf is pocketHalfWPx wide and maxVisibleH2x / 2 tall
    expect(leaf.w - 2).toBe(shutter.pocketHalfWPx);
    expect(shutter.maxVisibleH2x / 2).toBeLessThanOrEqual(leaf.h);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = CLASSIC_BOSSES.boss_c5_hover_tank;
    const unit = 256;
    expectPartsOnSim(def, BOSS_C5_VISUAL_SPEC.parts);
    const core = def.parts.find((q) => q.id === 'boss_c5_hover_tank_core')!;
    expect([BOSS_C5_VISUAL_SPEC.cores[0]!.offsetX * unit, BOSS_C5_VISUAL_SPEC.cores[0]!.offsetY * unit]).toEqual([core.offsetXFx, core.offsetYFx]);
    const { SOCKETS } = await import('../../tools/spritegen/units/bossC5/hull.ts');
    const sim = simOffset(def, unit);
    expect([...SOCKETS.core]).toEqual(sim('boss_c5_hover_tank_core'));
    expect(SOCKETS.pods.map((p) => [...p])).toEqual([sim('boss_c5_hover_tank_pod_l'), sim('boss_c5_hover_tank_pod_r')]);
    const podR = def.parts.find((q) => q.id === 'boss_c5_hover_tank_pod_r')!;
    expect(SOCKETS.podSlide * unit).toBe(podR.slideOffsetXFx);
  });

  it('damage spots, fans, mounts, nozzles and the hover shadow match the generator', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossC5/damage.ts');
    const { DUST, FAN_FRAMES } = await import('../../tools/spritegen/units/bossC5/fx.ts');
    const { FANS, HOVER_SHADOW, NOZZLES, SECONDARIES } = await import('../../tools/spritegen/units/bossC5/hull.ts');
    expect(V8_C5_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_C5_DUST_FRAMES).toBe(DUST.frames);
    expect(V8_C5_FAN_FRAMES).toBe(FAN_FRAMES);
    expect(V8_C5_FANS).toEqual(FANS.A.map(([x, y]) => [x, y]));
    expect(V8_C5_SECONDARIES).toEqual(SECONDARIES);
    expect(V8_C5_NOZZLES).toEqual(NOZZLES);
    expect([...V8_C5_HOVER_SHADOW]).toEqual([...HOVER_SHADOW]);
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers and the defeat sequence', () => {
    const parts = ['boss_c5_hover_tank_pod_l', 'boss_c5_hover_tank_pod_r'];
    const seen = sweepOverlay(pack, v8C5Overlay, [
      [0, 0, 100, -1, parts], [0, 0, 0, -1, parts], [0, 1, 0, -1, parts], [1, 2, 0, -1, parts.slice(1)],
      [1, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 150, []],
    ]);
    expectFamilies(seen, ['v8b_c5_shadow', 'v8b_c5_shadow_soft', 'v8b_c5_dust', 'v8b_c5_fan', 'v8b_c5_sec', 'v8b_c5_exhaust', 'v8b_c5_bigsoot', 'v8b_c5_bigdust', 'v8b_c5_fire', 'v8b_c5_bigfire', 'v8b_c5_scorch', 'v8b_c5_lamp_red_on', 'v8b_c5_glow_core']);
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const s of BOSS_C5_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f) || replaced.has(f), f).toBe(true);
  });
});

describe('c6-boss: boss_c6_super_bomber', () => {
  const pack = loadPack('c6-boss');
  const { manifest, byId, inspect } = pack;
  const GUNS = ['boss_c6_super_bomber_wing_fl', 'boss_c6_super_bomber_wing_fr', 'boss_c6_super_bomber_wing_rl', 'boss_c6_super_bomber_wing_rr'];

  it('replaces all 16 legacy Stage 6 boss sprites; the wing guns resolve through two 9-direction sets', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_c6_core_bay', 'boss_c6_core_exposed', 'boss_c6_core_locked', 'boss_c6_hulk_split',
      'boss_c6_hull', 'boss_c6_hull_scar_1', 'boss_c6_hull_scar_2', 'boss_c6_hull_scar_3',
      'boss_c6_shutter_left', 'boss_c6_shutter_right', 'boss_c6_thruster_0', 'boss_c6_thruster_1',
      'boss_c6_turret_wreck', 'boss_c6_turret_wreck_1', 'boss_c6_wing_gun_f', 'boss_c6_wing_gun_r',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c6_gunf', count: 9, replaces: 'boss_c6_wing_gun_f' },
      { base: 'v8b_c6_gunr', count: 9, replaces: 'boss_c6_wing_gun_r' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c6_hull')).toBe('v8b_c6_hull');
    expect(mapping.aliases.get('boss_c6_hulk_split')).toBe('v8b_c6_wreck');
    expect(mapping.aliases.get('boss_c6_wing_gun_f')).toBe('v8b_c6_gunf_d04');
    expect(mapping.dirSets.get('boss_c6_wing_gun_r')).toEqual({ base: 'v8b_c6_gunr', count: 9 });
    for (const [fam, n] of [['v8b_c6_gunf', 9], ['v8b_c6_gunr', 9], ['v8b_c6_dorsal', 16]] as const) expectOneFrame(pack, dirIds(fam, n));
  });

  it('the desert is golden: no tan / sand / khaki ramps on the aircraft, a dark navy mass (hull median V <= 0.45)', () => {
    const sandy = rampSet('desert_tan', 'bomber_tan', 'armor_khaki', 'canvas_cream', 'naval_deck', 'ship_deck_warm');
    for (const id of ['v8b_c6_hull', 'v8b_c6_gunf_d04', 'v8b_c6_gunr_d04', 'v8b_c6_wreck']) {
      expect([...inspect(byId.get(id)!).colours].filter((q) => sandy.has(q)), id).toEqual([]);
    }
    expect(inspect(byId.get('v8b_c6_hull')!).medianV).toBeLessThanOrEqual(0.45);
  });

  it('stays within 250 px span so sway extremes do not slice wing turrets or engines (<= 250 px wide, >= 170 px nose to tail)', () => {
    const hull = inspect(byId.get('v8b_c6_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(232);
    expect(hull.bbox[0]).toBeLessThanOrEqual(250);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(170);
  });

  it('flag on: super-bomber data (overlay shadow and trails, one full-size scar layer, whole hulk)', () => {
    expect(BOSS_C6_VISUAL_SPEC.overlay).toBe(v8C6Overlay);
    expect(BOSS_C6_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_C6_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_C6_VISUAL_SPEC.shadowParts).toEqual([]);
    expect(BOSS_C6_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_c6_dmg_1', 'v8b_c6_dmg_2', 'v8b_c6_dmg_3'], offsetX: 0, offsetY: 0 }]);
    expect(BOSS_C6_VISUAL_SPEC.cores[0]!.offsetY).toBe(10);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = CLASSIC_BOSSES.boss_c6_super_bomber;
    const unit = def.parts.find((q) => q.id === 'boss_c6_super_bomber_wing_fr')!.offsetXFx / 84;
    expectPartsOnSim(def, BOSS_C6_VISUAL_SPEC.parts, unit);
    const { SOCKETS } = await import('../../tools/spritegen/units/bossC6/airframe.ts');
    const at = simOffset(def, unit);
    const sim = (id: string) => at(`boss_c6_super_bomber_${id}`);
    expect([...SOCKETS.core]).toEqual(sim('core'));
    expect(SOCKETS.outer.map((s) => [...s])).toEqual([sim('wing_fl'), sim('wing_fr')]);
    expect(SOCKETS.inner.map((s) => [...s])).toEqual([sim('wing_rl'), sim('wing_rr')]);
  });

  it('rig constants match the generator (damage spots, falling sections, props, dorsal turrets, bay, shadow)', async () => {
    const { DAMAGE_SPOTS, PIECE_CENTRE } = await import('../../tools/spritegen/units/bossC6/damage.ts');
    const { FLY_SHADOW } = await import('../../tools/spritegen/units/bossC6/fx.ts');
    const { DORSAL, BAY, propCentre } = await import('../../tools/spritegen/units/bossC6/airframe.ts');
    expect(V8_C6_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_C6_PIECES.map(([, x, y]) => [x, y])).toEqual([[...PIECE_CENTRE.wingL], [...PIECE_CENTRE.wingR], [...PIECE_CENTRE.tail]]);
    expect([...V8_C6_FLY_SHADOW]).toEqual([...FLY_SHADOW]);
    expect(V8_C6_DORSAL.map((d) => [...d])).toEqual(DORSAL.map((d) => [...d]));
    expect([...V8_C6_BAY]).toEqual([BAY.x, BAY.y]);
    for (let i = 0; i < 3; i++) {
      const [x, y] = propCentre(i);
      expect([V8_C6_ENGINES[3 + i]![0], V8_C6_ENGINES[3 + i]![1]]).toEqual([x, y]);
      expect([V8_C6_ENGINES[2 - i]![0], V8_C6_ENGINES[2 - i]![1]]).toEqual([-x, y]);
    }
  });

  it('engines fail as their neighbouring guns die and through the damage tiers', () => {
    const all = (id: string) => GUNS.includes(id);
    expect(v8C6EngineStates(0, all)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(v8C6EngineStates(1, all)).toEqual([0, 0, 0, 0, 0, 1]);
    expect(v8C6EngineStates(0, (id) => id !== GUNS[0])).toEqual([1, 3, 0, 0, 0, 0]);
    expect(v8C6EngineStates(3, () => false)).toEqual([2, 3, 2, 2, 3, 3]);
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers, phase 2 and the break-up', () => {
    const seen = sweepOverlay(pack, v8C6Overlay, [
      [0, 0, 100, -1, GUNS], [0, 0, 0, -1, GUNS], [0, 1, 0, -1, GUNS.slice(1)], [1, 2, 0, -1, GUNS.slice(1, 3)],
      [1, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 70, []], [0, 3, 0, 90, []], [0, 3, 0, 110, []], [0, 3, 0, 140, []],
    ]);
    expectFamilies(seen, [
      'v8b_c6_hull', 'v8b_c6_prop_l', 'v8b_c6_prop_s', 'v8b_c6_trail', 'v8b_c6_dorsal', 'v8b_c6_bay', 'v8b_c6_smoke', 'v8b_c6_soot',
      'v8b_c6_bigsoot', 'v8b_c6_bigfire', 'v8b_c6_fire', 'v8b_c6_lamp_red_on', 'v8b_c6_lamp_green_on', 'v8b_c6_glow_core', 'v8b_c6_wreck_sh',
      'v8b_c6_piece_wingl', 'v8b_c6_piece_wingr', 'v8b_c6_piece_tail', 'v8b_c6_impact', 'v8b_c6_spark', 'v8b_c6_debris',
    ]);
    // Single 45° lower-right silhouette shadow only: no overlapping nacelle/prop oval shadows
    expect([...seen].filter((id) => id.includes('_propsh_'))).toEqual([]);
    for (const s of BOSS_C6_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
  });
});

describe('c7-boss: boss_c7_bomber_trio', () => {
  const pack = loadPack('c7-boss');
  const { manifest, byId, px, inspect } = pack;
  /** CIE Lab (D65) for the bullet-separation check. */
  function lab(r: number, g: number, b: number): [number, number, number] {
    const f = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const [R, G, B] = [f(r), f(g), f(b)];
    const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047, Y = 0.2126 * R + 0.7152 * G + 0.0722 * B, Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
    const k = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    return [116 * k(Y) - 16, 500 * (k(X) - k(Y)), 200 * (k(Y) - k(Z))];
  }
  const SHIPS = ['lead', 'wl', 'wr'] as const;
  const BANKS = ['bm1', 'b0', 'bp1'] as const;
  const shipFrames = (s: string) => manifest.sprites.filter((e) => e.tags.includes('ship') && e.ship === s);
  const WL = 'boss_c7_bomber_trio_wing_l';
  const WR = 'boss_c7_bomber_trio_wing_r';
  const TL = 'boss_c7_bomber_trio_turret_l';
  const TR = 'boss_c7_bomber_trio_turret_r';

  it('replaces all 20 legacy Stage 7 boss sprites; the glove turrets resolve through one 9-direction set', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_c7_core_bay', 'boss_c7_core_exposed', 'boss_c7_core_locked', 'boss_c7_hulk_split',
      'boss_c7_hull', 'boss_c7_hull_scar_1', 'boss_c7_hull_scar_2', 'boss_c7_hull_scar_3',
      'boss_c7_shutter_left', 'boss_c7_shutter_right', 'boss_c7_thruster_0', 'boss_c7_thruster_1',
      'boss_c7_thruster_2', 'boss_c7_thruster_3', 'boss_c7_turret_l', 'boss_c7_turret_r',
      'boss_c7_turret_wreck', 'boss_c7_turret_wreck_1', 'boss_c7_wing_l', 'boss_c7_wing_r',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c7_turret', count: 9, replaces: 'boss_c7_turret_l' },
      { base: 'v8b_c7_turret', count: 9, replaces: 'boss_c7_turret_r' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c7_hull')).toBe('v8b_c7_lead_t0_b0');
    expect(mapping.aliases.get('boss_c7_wing_l')).toBe('v8b_c7_wl_t0_b0');
    expect(mapping.aliases.get('boss_c7_wing_r')).toBe('v8b_c7_wr_t0_b0');
    expect(mapping.aliases.get('boss_c7_turret_l')).toBe('v8b_c7_turret_d04');
    expect(mapping.dirSets.get('boss_c7_turret_r')).toEqual({ base: 'v8b_c7_turret', count: 9 });
    for (const fam of ['v8b_c7_turret', 'v8b_c7_dorsal', 'v8b_c7_dorsal_s']) expectOneFrame(pack, dirIds(fam, 9));
    for (let d = 0; d < V8_C7_TAIL_DIRS; d++) expect(byId.has(`v8b_c7_tail_d0${d}`) && byId.has(`v8b_c7_tail_s_d0${d}`)).toBe(true);
  });

  it('every ship has 3 bank frames x 4 damage tiers on one frame size and anchor, plus its break-up frames', () => {
    for (const s of SHIPS) {
      const sizes = new Set<string>();
      for (let t = 0; t < 4; t++) for (const b of BANKS) {
        const e = byId.get(`v8b_c7_${s}_t${t}_${b}`);
        expect(e, `${s} t${t} ${b}`).toBeDefined();
        expect(e!.silhouette, `${s} t${t} ${b} silhouette (hit flash, ground shadow)`).toBe(true);
        sizes.add(`${e!.w}x${e!.h}:${e!.anchorX},${e!.anchorY}`);
      }
      expect(sizes.size, s).toBe(1);
      expect(shipFrames(s)).toHaveLength(12);
      for (let k = 0; k < V8_C7_FALL_SCALES; k++) for (let a = 0; a < V8_C7_FALL_ANGLES; a++) expect(byId.has(`v8b_c7_${s}_fall_s${k}_a${a}`), `${s} fall s${k} a${a}`).toBe(true);
      for (let a = 0; a < V8_C7_FALL_ANGLES; a++) expect(byId.has(`v8b_c7_${s}_piece_l_a${a}`)).toBe(true);
    }
    for (let a = 0; a < V8_C7_FALL_ANGLES; a++) expect(byId.has(`v8b_c7_lead_piece_r_a${a}`)).toBe(true);
  });

  it('scale: the lead spans >= 92 px and >= 100 px nose to tail; wingmen are ~0.54 of it and clear the 76 px sim spacing; banking narrows the span', () => {
    const lead = inspect(byId.get('v8b_c7_lead_t0_b0')!);
    expect(lead.bbox[0]).toBeGreaterThanOrEqual(92);
    expect(lead.bbox[1]).toBeGreaterThanOrEqual(100);
    for (const s of ['wl', 'wr'] as const) {
      const w = inspect(byId.get(`v8b_c7_${s}_t0_b0`)!);
      expect(w.bbox[0] / lead.bbox[0]).toBeGreaterThan(0.5);
      expect(w.bbox[0] / lead.bbox[0]).toBeLessThan(0.6);
      // Zero wing-on-wing overlap at the sim's minimum 76 px center-to-center spacing
      expect((lead.bbox[0] + w.bbox[0]) / 2, `${s} clears lead wing`).toBeLessThanOrEqual(76);
      expect(inspect(byId.get(`v8b_c7_${s}_t0_bp1`)!).bbox[0]).toBeLessThan(w.bbox[0]);
    }
  });

  it('slim core hatch: all three core states fit within the 19 px lead fuselage and shutters stay inside the bay across all 24 opening ticks', () => {
    const colSpan = (e: Entry): [number, number] => {
      let minX = e.w;
      let maxX = -1;
      for (let y = 0; y < e.h; y++) {
        for (let x = 0; x < e.w; x++) {
          if (px(e, x, y)[3] >= 128) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
          }
        }
      }
      return [minX, maxX];
    };
    const bay = byId.get('v8b_c7_core_bay')!;
    const [bayMin, bayMax] = colSpan(bay);
    const bayRelMin = bayMin - bay.anchorX; // -9
    const bayRelMax = bayMax - bay.anchorX; // +9
    for (const st of ['locked', 'bay', 'exposed'] as const) {
      const e = byId.get(`v8b_c7_core_${st}`)!;
      const info = inspect(e);
      expect(info.bbox[0], `v8b_c7_core_${st} opaque width <= 19 px`).toBeLessThanOrEqual(19);
    }
    const leftEntry = byId.get('v8b_c7_shutter_l')!;
    const rightEntry = byId.get('v8b_c7_shutter_r')!;
    for (const [side, e] of [['l', leftEntry], ['r', rightEntry]] as const) {
      const info = inspect(e);
      expect(info.bbox[0], `v8b_c7_shutter_${side} opaque width <= 9 px`).toBeLessThanOrEqual(9);
      expect(e.w, `v8b_c7_shutter_${side} frame width <= 9 px`).toBeLessThanOrEqual(9);
      expect(info.orphans, `v8b_c7_shutter_${side} orphans`).toBe(0);
    }
    // Mirror renderer.ts:5258-5293 shutter crop & placement across all 24 opening ticks (openT = k/24)
    const shutterSpec = BOSS_C7_VISUAL_SPEC.cores[0]!.shutter!;
    for (let k = 0; k <= 24; k++) {
      const openT = k / 24;
      const leftVisW = Math.max(1, Math.round(leftEntry.w * (1 - openT * shutterSpec.retractFactor)));
      const leftSrcStart = leftEntry.w - leftVisW;
      const leftCenter2x = Math.round((-shutterSpec.pocketHalfWPx + leftVisW / 2) * 2);
      const leftEdge2x = leftCenter2x - leftVisW;
      for (let x = 0; x < leftVisW; x++) {
        let colOpaque = false;
        for (let y = 0; y < leftEntry.h; y++) if (px(leftEntry, leftSrcStart + x, y)[3] >= 128) colOpaque = true;
        if (!colOpaque) continue;
        const col = Math.floor((leftEdge2x + x * 2) / 2);
        expect(col, `left shutter tick ${k}`).toBeGreaterThanOrEqual(bayRelMin);
        expect(col, `left shutter tick ${k}`).toBeLessThanOrEqual(bayRelMax);
      }

      const rightVisW = Math.max(1, Math.round(rightEntry.w * (1 - openT * shutterSpec.retractFactor)));
      const rightCenter2x = Math.round((shutterSpec.pocketHalfWPx - rightVisW / 2) * 2);
      const rightEdge2x = rightCenter2x - rightVisW;
      for (let x = 0; x < rightVisW; x++) {
        let colOpaque = false;
        for (let y = 0; y < rightEntry.h; y++) if (px(rightEntry, x, y)[3] >= 128) colOpaque = true;
        if (!colOpaque) continue;
        const col = Math.floor((rightEdge2x + x * 2) / 2);
        expect(col, `right shutter tick ${k}`).toBeGreaterThanOrEqual(bayRelMin);
        expect(col, `right shutter tick ${k}`).toBeLessThanOrEqual(bayRelMax);
      }
    }
  });

  it('damage tiers really change the airframe: tier 2+ tears holes through the wings (transparent pixels)', () => {
    for (const s of SHIPS) {
      let prev = -1;
      for (let t = 0; t < 4; t++) {
        const e = byId.get(`v8b_c7_${s}_t${t}_b0`)!;
        const { opaque } = inspect(e);
        if (t >= 2) expect(opaque, `${s} t${t} holes`).toBeLessThan(prev);
        prev = opaque;
      }
    }
  });

  it('enemy bullets stay separated: every airframe colour is >= 40 ΔE from the magenta bullet body', () => {
    const body = lab((ENEMY_BULLET.body >> 16) & 255, (ENEMY_BULLET.body >> 8) & 255, ENEMY_BULLET.body & 255);
    const machine = new Set<string>();
    for (const e of manifest.sprites) if (['ship', 'fall', 'piece', 'turret', 'core', 'gunner'].some((t) => e.tags.includes(t))) for (const c of inspect(e).colours) machine.add(c);
    for (const c of machine) {
      const n = parseInt(c.slice(1), 16);
      const l = lab((n >> 16) & 255, (n >> 8) & 255, n & 255);
      expect(Math.hypot(l[0] - body[0], l[1] - body[1], l[2] - body[2]), c).toBeGreaterThanOrEqual(40);
    }
  });

  it('flag on: airframes through the overlay, an empty hull slot, a blank whole hulk, part-drawn wingmen', () => {
    expect(BOSS_C7_VISUAL_SPEC.overlay).toBe(v8C7Overlay);
    expect(BOSS_C7_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(byId.has(BOSS_C7_VISUAL_SPEC.hullSpriteId)).toBe(false);
    expect(byId.get(BOSS_C7_VISUAL_SPEC.splitHulkSpriteId)).toMatchObject({ w: 1, h: 1 });
    expect(BOSS_C7_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_C7_VISUAL_SPEC.scarLayers).toEqual([]);
    expect(BOSS_C7_VISUAL_SPEC.shadowParts).toEqual([]);
    const [wl, wr, tl, tr] = BOSS_C7_VISUAL_SPEC.parts;
    expect(byId.has(wl!.liveSpriteId) && byId.has(wr!.liveSpriteId)).toBe(true);
    expect([tl!.liveSpriteId, tr!.liveSpriteId]).toEqual(['boss_c7_turret_l', 'boss_c7_turret_r']);
    expect(BOSS_C7_VISUAL_SPEC.parts.every((p) => p.hideWhenWrecked)).toBe(true);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = CLASSIC_BOSSES.boss_c7_bomber_trio;
    const unit = def.parts.find((q) => q.id === TR)!.offsetXFx / 24;
    expectPartsOnSim(def, BOSS_C7_VISUAL_SPEC.parts, unit);
    const core = BOSS_C7_VISUAL_SPEC.cores[0]!;
    const simCore = def.parts.find((q) => q.id === core.corePartId)!;
    expect([core.offsetX * unit, core.offsetY * unit]).toEqual([simCore.offsetXFx, simCore.offsetYFx]);
    const { LEAD_SOCKETS } = await import('../../tools/spritegen/units/bossC7/airframe.ts');
    const sim = simOffset(def, unit);
    expect([...LEAD_SOCKETS.core]).toEqual(sim('boss_c7_bomber_trio_core'));
    expect(LEAD_SOCKETS.turrets.map((t) => [...t])).toEqual([sim(TL), sim(TR)]);
    const { SHIP_AT } = await import('../../tools/spritegen/buildC7Boss.ts');
    expect([...SHIP_AT.wl]).toEqual(sim(WL));
    expect([...SHIP_AT.wr]).toEqual(sim(WR));
  });

  it('rig constants match the generator', async () => {
    const af = await import('../../tools/spritegen/units/bossC7/airframe.ts');
    const dm = await import('../../tools/spritegen/units/bossC7/damage.ts');
    const bd = await import('../../tools/spritegen/buildC7Boss.ts');
    expect(V8_C7_WING_SCALE).toBe(af.WING_SCALE);
    expect(V8_C7_ROLL_Z).toBe(af.ROLL_Z);
    for (const s of SHIPS) expect((V8_C7_BANK_ROLL_DEG[s] * Math.PI) / 180).toBeCloseTo(af.BANK_ROLL[s], 9);
    expect(V8_C7_ENGINES).toEqual(af.ENGINES.map(([x, f]) => [x, f]));
    expect(V8_C7_DEAD_ENGINES).toEqual(dm.DEAD_ENGINES);
    expect(V8_C7_DORSAL).toEqual(af.DORSAL_TURRET);
    expect([...V8_C7_TAIL]).toEqual([...af.TAIL_TURRET]);
    expect([...V8_C7_TIP]).toEqual([...af.TIP]);
    expect([...V8_C7_AIR_SHADOW]).toEqual([...bd.AIR_SHADOW]);
    expect(V8_C7_FALL_ANGLES).toBe(bd.FALL_ANGLES);
    expect(V8_C7_FALL_SCALES).toBe(bd.FALL_SCALES.length);
    expect(V8_C7_TAIL_DIRS).toBe(bd.TAIL_DIRS);
  });

  it('flag on: every overlay sprite exists in the pack across the fight, a wingman break-up and the defeat', () => {
    const seen = new Set<string>();
    const frames = new Set<string>();
    const run = (from: number, to: number, o: { tier: number; entry?: number; wreck?: (t: number) => number; alive: (t: number) => readonly string[]; hp?: number; vx?: number }) => {
      for (let t = from; t < to; t += 1) {
        const alive = o.alive(t);
        const wreckAge = o.wreck ? o.wreck(t) : -1;
        const info = (id: string): BossOverlayPartInfo | null => {
          if (wreckAge >= 0 || !alive.includes(id)) return null;
          const side = id === WL ? -1 : 1;
          const f = 0.5 - 0.5 * Math.cos((t / 240) * Math.PI * 2 + (side > 0 ? Math.PI : 0));
          return { dx: side * (76 + 12 * f), dy: -22 + 16 * f, hpFrac: o.hp ?? 1 };
        };
        const out: BossOverlaySprite[] = [];
        const st: BossOverlayState = {
          time: t + 0.5, tick: t, phaseIndex: 0, scarTier: o.tier, entryTicksLeft: o.entry ?? 0, wreckAge, x: 135,
          partAlive: (id) => wreckAge < 0 && alive.includes(id),
          partInfo: info,
          bossVx: () => o.vx ?? 0.45 * Math.sin(t / 40),
          setPartFrame: (partId, frame) => {
            if (partId === WL || partId === WR) {
              expect(byId.has(frame), frame).toBe(true);
              frames.add(frame);
            }
          },
        };
        v8C7Overlay(st, out);
        expectOverlay(pack, out);
        for (const q of out) seen.add(q.id);
      }
    };
    const all = [WL, WR, TL, TR];
    run(0, 120, { tier: 0, entry: 100, alive: () => all });
    run(120, 400, { tier: 1, alive: () => all, hp: 0.4 });
    // the port wingman is shot down at t 420 and falls; the starboard turret goes at t 470
    run(400, 600, { tier: 2, alive: (t) => (t < 420 ? all : t < 470 ? [WR, TL, TR] : [WR, TL]), hp: 0.2 });
    run(600, 800, { tier: 3, alive: () => [], vx: -0.4 });
    run(800, 1000, { tier: 3, alive: () => [], wreck: (t) => t - 800 });
    for (const fam of [
      'v8b_c7_lead_t0_b0', 'v8b_c7_lead_t3_bm1', 'v8b_c7_wl_t2', 'v8b_c7_wr_t3', 'v8b_c7_prop', 'v8b_c7_prop_s', 'v8b_c7_prop_stop',
      'v8b_c7_dorsal', 'v8b_c7_dorsal_s', 'v8b_c7_tail', 'v8b_c7_tail_s', 'v8b_c7_lamp_red_on', 'v8b_c7_lamp_green_on',
      'v8b_c7_bigsoot', 'v8b_c7_fire', 'v8b_c7_bigfire', 'v8b_c7_glove_wreck', 'v8b_c7_wl_fall_s0_a', 'v8b_c7_wl_fall_s2_a',
      'v8b_c7_wl_piece_l_a', 'v8b_c7_wr_fall_s1_a', 'v8b_c7_lead_fall_s0_a', 'v8b_c7_lead_piece_r_a', 'v8b_c7_shard_0', 'v8b_c7_glow_core',
    ]) {
      expect(seen.has(fam) || [...seen].some((s) => s.startsWith(fam)), fam).toBe(true);
    }
    // wingman frames handed to the renderer's part pass follow bank and damage
    expect([...frames].sort().join(" ")).toMatch(/_bp1.*_bm1|_bm1.*_bp1/);
    expect([...frames].some((f) => f.includes('_t3_'))).toBe(true);
  });
});

describe('c8-boss: boss_c8_carrier', () => {
  const pack = loadPack('c8-boss');
  const { manifest, byId, px, inspect } = pack;
  it('replaces all 16 legacy Stage 8 boss sprites, and the four elevators resolve through one 9-direction set', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_c8_core_bay', 'boss_c8_core_exposed', 'boss_c8_core_locked', 'boss_c8_hatch_l',
      'boss_c8_hatch_r', 'boss_c8_hulk_split', 'boss_c8_hull', 'boss_c8_hull_scar_1', 'boss_c8_hull_scar_2',
      'boss_c8_hull_scar_3', 'boss_c8_shutter_left', 'boss_c8_shutter_right', 'boss_c8_turret_wreck',
      'boss_c8_turret_wreck_1', 'boss_c8_wake_0', 'boss_c8_wake_1',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c8_lift', count: 9, replaces: 'boss_c8_hatch_l' },
      { base: 'v8b_c8_lift', count: 9, replaces: 'boss_c8_hatch_r' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c8_hull')).toBe('v8b_c8_hull');
    expect(mapping.aliases.get('boss_c8_hulk_split')).toBe('v8b_c8_wreck');
    expect(mapping.aliases.get('boss_c8_hatch_l')).toBe('v8b_c8_lift_d04');
    expect(mapping.dirSets.get('boss_c8_hatch_r')).toEqual({ base: 'v8b_c8_lift', count: 9 });
    expectOneFrame(pack, dirIds('v8b_c8_lift', 9));
    for (let k = 0; k < V8_C8_WASH_FRAMES; k++) expect(byId.has(`v8b_c8_wash_${k}`), `wash ${k}`).toBe(true);
    expect(byId.has(`v8b_c8_wash_${V8_C8_WASH_FRAMES}`)).toBe(false);
    for (let k = 0; k < V8_C8_PIT_FRAMES; k++) expect(byId.has(`v8b_c8_pit_${k}`), `pit ${k}`).toBe(true);
    expect(byId.has(`v8b_c8_pit_${V8_C8_PIT_FRAMES}`)).toBe(false);
  });

  it('dominates the screen: hull >= 160 px wide and >= 300 px long, wake trailing >= 150 px past the stern', () => {
    const hull = inspect(byId.get('v8b_c8_hull')!);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(160);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(300);
    const wash = byId.get('v8b_c8_wash_0')!;
    const hullE = byId.get('v8b_c8_hull')!;
    expect(wash.h - wash.anchorY - (hullE.h - hullE.anchorY)).toBeGreaterThanOrEqual(150);
  });

  it('the island stands off-centre to port: the hull silhouette is asymmetric about the keel', () => {
    const e = byId.get('v8b_c8_hull')!;
    let left = 0, right = 0;
    for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
      if (!px(e, x, y)[3]) continue;
      if (x < e.anchorX - 66) left++;
      if (x > e.anchorX + 66) right++;
    }
    expect(left).toBeGreaterThan(right * 2);
  });

  it('flag on: carrier data (wash via overlay, one full-size scar layer, long water shadow, whole hulk, overlay lifts)', () => {
    expect(BOSS_C8_VISUAL_SPEC.overlay).toBe(v8C8Overlay);
    expect(BOSS_C8_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_C8_VISUAL_SPEC.overlayDrawsShutteredParts).toBe(true);
    expect(BOSS_C8_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_C8_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_c8_dmg_1', 'v8b_c8_dmg_2', 'v8b_c8_dmg_3'], offsetX: 0, offsetY: 0 }]);
    const sh = BOSS_C8_VISUAL_SPEC.shadowParts[0]!;
    expect([sh.shadowDx, sh.shadowDy]).toEqual([...V8_C8_HULL_SHADOW]);
  });

  it('sim sockets are untouched: visual parts, overlay lifts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = CLASSIC_BOSSES.boss_c8_carrier;
    const unit = def.parts.find((q) => q.id === 'boss_c8_carrier_hatch_fr')!.offsetXFx / 46;
    const sim = simOffset(def, unit);
    for (const p of BOSS_C8_VISUAL_SPEC.parts) expect([p.offsetX, p.offsetY], p.partId).toEqual(sim(p.partId));
    for (const [id, x, y] of V8_C8_LIFTS) expect([x, y], id).toEqual(sim(id));
    expect([BOSS_C8_VISUAL_SPEC.cores[0]!.offsetX, BOSS_C8_VISUAL_SPEC.cores[0]!.offsetY]).toEqual(sim('boss_c8_carrier_core'));
    const { SOCKETS } = await import('../../tools/spritegen/units/bossC8/hull.ts');
    expect([...SOCKETS.core]).toEqual(sim('boss_c8_carrier_core'));
    expect([...SOCKETS.lifts].map((t) => [...t]).sort()).toEqual(
      ['hatch_fl', 'hatch_fr', 'hatch_rl', 'hatch_rr'].map((k) => sim(`boss_c8_carrier_${k}`)).sort(),
    );
  });

  it('damage spots, wash, shadow and island constants match the generator', async () => {
    const { DAMAGE_SPOTS } = await import('../../tools/spritegen/units/bossC8/damage.ts');
    const { WASH, HULL_SHADOW } = await import('../../tools/spritegen/units/bossC8/fx.ts');
    const { PIT_DEPTHS } = await import('../../tools/spritegen/units/bossC8/parts.ts');
    expect(V8_C8_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_C8_WASH_FRAMES).toBe(WASH.frames);
    expect([...V8_C8_HULL_SHADOW]).toEqual([...HULL_SHADOW]);
    expect(V8_C8_PIT_FRAMES).toBe(PIT_DEPTHS.length);
    expect(V8_C8_RADAR[0]).toBeLessThan(-66);
    expect(V8_C8_FUNNEL[0]).toBeLessThan(-66);
  });

  it('a shut elevator sinks frame by frame into the hangar and rises again before the sim reopens it', () => {
    const id = 'test_lift_probe';
    const period = CLASSIC_BOSSES.boss_c8_carrier.phases[0]!.partShutterCycle!.periodTicks;
    expect(v8C8LiftDepth(id, true, 1000, 0)).toBe(-1);
    const seq: number[] = [];
    for (let t = 1001; t < 1001 + period; t += 1) seq.push(v8C8LiftDepth(id, false, t, 0));
    expect(seq[0]).toBe(0);
    expect(Math.max(...seq)).toBe(V8_C8_PIT_FRAMES - 1);
    expect(seq[seq.length - 1]).toBe(0);
    for (let i = 1; i < seq.length / 2; i++) expect(seq[i]!).toBeGreaterThanOrEqual(seq[i - 1]!);
    expect(v8C8LiftDepth(id, true, 1001 + period, 0)).toBe(-1);
  });

  it('flag on: every overlay sprite exists in the pack, across entry, shutters, damage tiers and the defeat sequence', () => {
    const lifts = V8_C8_LIFTS.map(([id]) => id);
    const seen = sweepOverlay(pack, v8C8Overlay, [
      [0, 0, 100, -1, lifts], [0, 0, 0, -1, lifts], [0, 1, 0, -1, lifts.slice(1)], [1, 2, 0, -1, lifts.slice(2)],
      [1, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 150, []],
    ], {
      step: 3,
      state: (t, alive) => ({ partShutterOpen: (id) => alive.includes(id) && (lifts.indexOf(id) % 3 === 0) === (Math.floor(t / 150) % 2 === 0) }),
    });
    expectFamilies(seen, ['v8b_c8_wash', 'v8b_c8_radar', 'v8b_c8_pit', 'v8b_c8_bigsmoke', 'v8b_c8_bigsoot', 'v8b_c8_fire', 'v8b_c8_bigfire', 'v8b_c8_oil', 'v8b_c8_debris', 'v8b_c8_splash', 'v8b_c8_lamp_red_on', 'v8b_c8_lamp_amber_on', 'v8b_c8_glow_core']);
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const s of BOSS_C8_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
    for (const s of BOSS_C8_VISUAL_SPEC.shadowParts) expect(byId.has(s.spriteId) || replaced.has(s.spriteId), s.spriteId).toBe(true);
  });
});

describe('c9-boss: boss_c9_hovercraft_trio', () => {
  const pack = loadPack('c9-boss');
  const { manifest, byId, inspect } = pack;
  it('replaces all 18 legacy Stage 9 boss sprites; the deck guns resolve through one 16-direction set', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_c9_core_bay', 'boss_c9_core_exposed', 'boss_c9_core_locked', 'boss_c9_escort_l',
      'boss_c9_escort_r', 'boss_c9_gun_l', 'boss_c9_gun_r', 'boss_c9_hulk_split', 'boss_c9_hull',
      'boss_c9_hull_scar_1', 'boss_c9_hull_scar_2', 'boss_c9_hull_scar_3', 'boss_c9_shutter_left',
      'boss_c9_shutter_right', 'boss_c9_turret_wreck', 'boss_c9_turret_wreck_1', 'boss_c9_wake_0',
      'boss_c9_wake_1',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c9_gun', count: 16, replaces: 'boss_c9_gun_l' },
      { base: 'v8b_c9_gun', count: 16, replaces: 'boss_c9_gun_r' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c9_hull')).toBe('v8b_c9_hull');
    expect(mapping.aliases.get('boss_c9_escort_l')).toBe('v8b_c9_escort_a');
    expect(mapping.aliases.get('boss_c9_escort_r')).toBe('v8b_c9_escort_g');
    expect(mapping.aliases.get('boss_c9_hulk_split')).toBe('v8b_c9_wreck');
    expect(mapping.aliases.get('boss_c9_gun_l')).toBe('v8b_c9_gun_d08');
    expect(mapping.dirSets.get('boss_c9_gun_r')).toEqual({ base: 'v8b_c9_gun', count: 16 });
    for (const fam of ['v8b_c9_gun', 'v8b_c9_eturret_a', 'v8b_c9_eturret_g']) expectOneFrame(pack, dirIds(fam, 16));
    for (const k of ['a', 'g']) for (let r = 0; r < V8_C9_FRAMES.spin; r++) expect(byId.has(`v8b_c9_spin_${k}_r${pad(r)}`)).toBe(true);
  });

  it('three craft of one family, each identifiable: command dominates, escorts share a silhouette, dark hulls', () => {
    const c = inspect(byId.get('v8b_c9_hull')!), a = inspect(byId.get('v8b_c9_escort_a')!), g = inspect(byId.get('v8b_c9_escort_g')!);
    expect(c.bbox[0]).toBeGreaterThanOrEqual(90);
    expect(c.bbox[1]).toBeGreaterThanOrEqual(115);
    expect(a.bbox).toEqual(g.bbox);
    expect(a.bbox[0]).toBeGreaterThanOrEqual(60);
    // no white or pale-grey hulls on white snow: mean luminance stays dark
    for (const s of [c, a, g]) expect(s.meanLum).toBeLessThan(0.42);
    // each craft carries its own signal colour (red / amber / green), and not the others'
    const has = (st: typeof c, ramp: string) => [...rampSet(ramp)].some((h) => st.colours.has(h));
    expect(has(c, 'livery_red') && !has(c, 'scout_amber') && !has(c, 'pickup_emerald')).toBe(true);
    expect(has(a, 'scout_amber') && !has(a, 'livery_red') && !has(a, 'pickup_emerald')).toBe(true);
    expect(has(g, 'pickup_emerald') && !has(g, 'livery_red') && !has(g, 'scout_amber')).toBe(true);
  });

  beforeEach(() => resetV8C9OverlayMemo());

  it('flag on: hovercraft data (shadows, cushions and plume via the overlay, one full-size scar layer, whole hulk)', () => {
    expect(BOSS_C9_VISUAL_SPEC.overlay).toBe(v8C9Overlay);
    expect(BOSS_C9_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_C9_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_C9_VISUAL_SPEC.shadowParts).toEqual([]);
    expect(BOSS_C9_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_c9_dmg_1', 'v8b_c9_dmg_2', 'v8b_c9_dmg_3'], offsetX: 0, offsetY: 0 }]);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = CLASSIC_BOSSES.boss_c9_hovercraft_trio;
    const unit = def.parts.find((q) => q.id === 'boss_c9_hovercraft_trio_gun_r')!.offsetXFx / 22;
    expectPartsOnSim(def, BOSS_C9_VISUAL_SPEC.parts, unit);
    const at = simOffset(def, unit);
    const sim = (id: string) => at(`boss_c9_hovercraft_trio_${id}`);
    const { SOCKETS, CMD, ESC } = await import('../../tools/spritegen/units/bossC9/craft.ts');
    expect([...SOCKETS.core]).toEqual(sim('core'));
    expect(SOCKETS.guns.map((g) => [...g])).toEqual([sim('gun_l'), sim('gun_r')]);
    expect(SOCKETS.escorts.map((g) => [...g])).toEqual([sim('escort_l'), sim('escort_r')]);
    expect(CMD.fans.map((f) => [...f])).toEqual(V8_C9_CMD_FANS.map((f) => [...f]));
    expect(ESC.fans.map((f) => [...f])).toEqual(V8_C9_ESC_FANS.map((f) => [...f]));
    expect([...ESC.turret]).toEqual([...V8_C9_ESC_TURRET]);
  });

  it('damage spots and frame counts match the generator', async () => {
    const { CMD_DAMAGE, ESC_DAMAGE } = await import('../../tools/spritegen/units/bossC9/damage.ts');
    expect(V8_C9_CMD_DAMAGE).toEqual(CMD_DAMAGE);
    expect(V8_C9_ESC_DAMAGE).toEqual(ESC_DAMAGE);
    for (const [k, n] of [['fan', V8_C9_FRAMES.fan], ['efan', V8_C9_FRAMES.fan], ['cushion_cmd', V8_C9_FRAMES.cushion], ['ripple_esc', V8_C9_FRAMES.ripple], ['snow', V8_C9_FRAMES.snow], ['crash', V8_C9_FRAMES.crash]] as const) {
      expect(byId.has(`v8b_c9_${k}_${n - 1}`), `${k} ${n - 1}`).toBe(true);
      expect(byId.has(`v8b_c9_${k}_${n}`), `${k} ${n}`).toBe(false);
    }
    expect([v8C9EscortTier(168_000, 168_000), v8C9EscortTier(100_000, 168_000), v8C9EscortTier(50_000, 168_000), v8C9EscortTier(10_000, 168_000)]).toEqual([0, 1, 2, 3]);
  });

  it('flag on: every overlay sprite exists, across entry, per-craft damage, an escort spin-out/crash and the defeat', () => {
    const L = 'boss_c9_hovercraft_trio_escort_l', R = 'boss_c9_hovercraft_trio_escort_r';
    const G = ['boss_c9_hovercraft_trio_gun_l', 'boss_c9_hovercraft_trio_gun_r'];
    const seen = new Set<string>();
    let escortHp = 168_000;
    const run = (t: number, tier: number, entry: number, wreck: number, alive: readonly string[]) => {
      const out: BossOverlaySprite[] = [];
      const st: BossOverlayState = {
        time: t + 0.5, tick: t, phaseIndex: 0, scarTier: tier, entryTicksLeft: entry, wreckAge: wreck, x: 135, y: 100,
        partAlive: (id) => alive.includes(id),
        partPose: (id: string, o: BossPartPose) => { if (!alive.includes(id)) return false; o.dx = id === L ? -80 : 76; o.dy = 20; o.hpSub = escortHp; return true; },
      };
      v8C9Overlay(st, out);
      // the spin-out frames are packed without a silhouette
      expectOverlay(pack, out, { flat: /_spin_/ });
      for (const o of out) seen.add(o.id);
      return out;
    };
    let t = 0;
    for (; t < 100; t += 3) run(t, 0, 100 - t, -1, [L, R, ...G]);
    for (const hp of [168_000, 100_000, 50_000, 10_000]) { escortHp = hp; for (let k = 0; k < 60; k += 3, t += 3) run(t, 1, 0, -1, [L, R, ...G]); }
    // the port escort goes down: it spins out, then crashes and burns as a wreck
    let spun = false, crashed = false;
    for (let k = 0; k < 200; k += 2, t += 2) {
      const out = run(t, 2, 0, -1, [R, ...G]);
      if (out.some((o) => o.id.startsWith('v8b_c9_spin_a_') && o.layer === 'top')) spun = true;
      if (k > V8_C9_SPIN_TICKS && out.some((o) => (o.id as string) === 'v8b_c9_ewreck_a')) crashed = true;
    }
    expect(spun && crashed).toBe(true);
    for (let k = 0; k < 60; k += 3, t += 3) run(t, 3, 0, -1, []);
    for (const age of [0, 10, 40, 82, 90, 120, 150]) run(t + age, 3, 0, age, []);
    expectFamilies(seen, ['v8b_c9_shadow_cmd', 'v8b_c9_shadow_esc', 'v8b_c9_cushion_cmd', 'v8b_c9_cushion_esc', 'v8b_c9_ripple_cmd', 'v8b_c9_ripple_esc', 'v8b_c9_snow', 'v8b_c9_fan', 'v8b_c9_fan_dead', 'v8b_c9_efan', 'v8b_c9_efan_dead', 'v8b_c9_eturret_a', 'v8b_c9_eturret_g', 'v8b_c9_edmg_a', 'v8b_c9_fire', 'v8b_c9_bigfire', 'v8b_c9_soot', 'v8b_c9_bigsoot', 'v8b_c9_smoke', 'v8b_c9_crash', 'v8b_c9_scar_esc', 'v8b_c9_scar_cmd', 'v8b_c9_lamp_red', 'v8b_c9_glow_core']);
    for (const s of BOSS_C9_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
  });
});

describe('c10-boss: boss_c10_mega_fortress', () => {
  const pack = loadPack('c10-boss');
  const { manifest, byId, px, inspect } = pack;
  const FAMILIES = ['v8b_c10_gun', 'v8b_c10_main'] as const;

  it('replaces all 17 legacy Stage 10 boss sprites; bastion guns and the main gun resolve through 16-direction sets', () => {
    expect(replacedIds(pack)).toEqual([
      'boss_c10_bastion_f', 'boss_c10_bastion_r', 'boss_c10_core_bay', 'boss_c10_core_exposed',
      'boss_c10_core_locked', 'boss_c10_hulk_split', 'boss_c10_hull', 'boss_c10_hull_scar_1',
      'boss_c10_hull_scar_2', 'boss_c10_hull_scar_3', 'boss_c10_quad', 'boss_c10_shutter_left',
      'boss_c10_shutter_right', 'boss_c10_thruster_0', 'boss_c10_thruster_1', 'boss_c10_turret_wreck',
      'boss_c10_turret_wreck_1',
    ]);
    expect(manifest.dirSets).toEqual([
      { base: 'v8b_c10_gun', count: 16, replaces: 'boss_c10_bastion_f' },
      { base: 'v8b_c10_gun', count: 16, replaces: 'boss_c10_bastion_r' },
      { base: 'v8b_c10_main', count: 16, replaces: 'boss_c10_quad' },
    ]);
    const mapping = resolveV8Mapping([manifest], () => false);
    expect(mapping.aliases.get('boss_c10_hull')).toBe('v8b_c10_hull');
    expect(mapping.aliases.get('boss_c10_hulk_split')).toBe('v8b_c10_wreck');
    expect(mapping.aliases.get('boss_c10_hull_scar_3')).toBe('v8b_c10_dmg_3');
    expect(mapping.aliases.get('boss_c10_quad')).toBe('v8b_c10_main_d08');
    expect(mapping.aliases.get('boss_c10_bastion_r')).toBe('v8b_c10_gun_d08');
    expect(mapping.dirSets.get('boss_c10_bastion_f')).toEqual({ base: 'v8b_c10_gun', count: 16 });
    expect(mapping.dirSets.get('boss_c10_quad')).toEqual({ base: 'v8b_c10_main', count: 16 });
    for (const fam of FAMILIES) expectOneFrame(pack, dirIds(fam, 16));
    for (let k = 0; k < V8_C10_BEAM.frames; k++) expect(byId.has(`v8b_c10_beam_${pad(k)}`), `beam ${k}`).toBe(true);
    expect(byId.has(`v8b_c10_beam_${V8_C10_BEAM.frames}`)).toBe(false);
  });

  it('searchlight cones (v8b_c10_beam_00..12) have non-clipped rotated tails and smooth 2x2 Bayer dithered falloff', async () => {
    const { BEAM, beamDeg } = await import('../../tools/spritegen/units/bossC10/fx.ts');
    const half = Math.tan((BEAM.halfDeg * Math.PI) / 180);
    for (let k = 0; k < BEAM.frames; k++) {
      const id = `v8b_c10_beam_${pad(k)}`;
      const e = byId.get(id)!;
      const a = (beamDeg(k) * Math.PI) / 180;
      const dx = Math.sin(a), dy = Math.cos(a);

      // Zero bbox clipping: no opaque pixel sits on outer left/right/bottom frame borders
      for (let x = 0; x < e.w; x++) {
        expect(px(e, x, e.h - 1)[3], `${id} bottom border clipped at x=${x}`).toBe(0);
      }
      for (let y = 0; y < e.h; y++) {
        expect(px(e, 0, y)[3], `${id} left border clipped at y=${y}`).toBe(0);
        expect(px(e, e.w - 1, y)[3], `${id} right border clipped at y=${y}`).toBe(0);
      }

      // Measure opaque fill ratio across the tail fade bands along the beam axis
      let preHit = 0, preTot = 0, midHit = 0, midTot = 0, tipHit = 0, tipTot = 0;
      for (let y = 0; y < e.h; y++) {
        for (let x = 0; x < e.w; x++) {
          const lx = x - e.anchorX, ly = y - e.anchorY;
          const along = lx * dx + ly * dy;
          const across = Math.abs(-lx * dy + ly * dx);
          if (along < 0 || along > BEAM.len) continue;
          const w = BEAM.r0 + along * half;
          if (across > w * 0.5) continue; // inner core avoids rounded tip contour
          const u = along / BEAM.len;
          const opaque = px(e, x, y)[3] > 0;
          if (u >= 0.84 && u <= 0.90) { preTot++; if (opaque) preHit++; }
          else if (u >= 0.925 && u <= 0.965) { midTot++; if (opaque) midHit++; }
          else if (u >= 0.99 && u <= 1.0) { tipTot++; if (opaque) tipHit++; }
        }
      }
      expect(preHit / preTot, `${id} solid before tail fade`).toBeGreaterThan(0.95);
      expect(midHit / midTot, `${id} partial Bayer dither in mid tail`).toBeGreaterThan(0.2);
      expect(midHit / midTot, `${id} partial Bayer dither in mid tail`).toBeLessThan(0.85);
      if (tipTot > 0) expect(tipHit / tipTot, `${id} fades cleanly to 0 at tip`).toBe(0);
    }
  });

  it('QUAD siege cannon at (30, -36) clears the RR bastion well & turret at (58, -54) with 0 px overlap across all 16x16 (dQuad, dRR) aim pairs and wreck', () => {
    const aimDir = (sx: number, sy: number, pxRel: number, pyRel: number) =>
      v8DirIndex(16, turretBarrelRotation(pxRel - sx, pyRel - sy, true));

    // Regressions: player below-left (-80, +100) aims both at d10; player above ground-layer C10 (+76, -48) aims QUAD d03 / RR d05
    expect([aimDir(30, -36, -80, 100), aimDir(58, -54, -80, 100)]).toEqual([10, 10]);
    expect([aimDir(30, -36, 76, -48), aimDir(58, -54, 76, -48)]).toEqual([3, 5]);

    // 1. Zero overlap with the RR bastion gun-well across all 16 QUAD aim directions + wreck
    const quadIds = [...Array.from({ length: 16 }, (_, d) => `v8b_c10_main_d${pad(d)}`), 'v8b_c10_main_wreck'];
    for (const id of quadIds) {
      const e = byId.get(id)!;
      let wellOverlap = 0;
      for (let y = 0; y < e.h; y++) {
        for (let x = 0; x < e.w; x++) {
          if (!px(e, x, y)[3]) continue;
          const sx = 30 + x - e.anchorX;
          const sy = -36 + y - e.anchorY;
          if (Math.hypot(sx - 58, sy - (-54)) <= 14) wellOverlap++;
        }
      }
      expect(wellOverlap, `${id} overlaps RR gun-well`).toBe(0);
    }

    // 2. Zero alpha overlap between QUAD and RR across ALL 16x16 = 256 aim direction pairs (covering full player bounds including above C10)
    const pairOverlap = (q: Entry, r: Entry) => {
      let ov = 0;
      for (let y = 0; y < q.h; y++) {
        for (let x = 0; x < q.w; x++) {
          if (!px(q, x, y)[3]) continue;
          const sx = 30 + x - q.anchorX;
          const sy = -36 + y - q.anchorY;
          if (px(r, sx - 58 + r.anchorX, sy - (-54) + r.anchorY)[3]) ov++;
        }
      }
      return ov;
    };
    for (let dQuad = 0; dQuad < 16; dQuad++) {
      const q = byId.get(`v8b_c10_main_d${pad(dQuad)}`)!;
      for (let dRR = 0; dRR < 16; dRR++) {
        const r = byId.get(`v8b_c10_gun_d${pad(dRR)}`)!;
        expect(pairOverlap(q, r), `QUAD d${pad(dQuad)} vs RR d${pad(dRR)}`).toBe(0);
      }
    }
    const mainWreck = byId.get('v8b_c10_main_wreck')!;
    for (let dRR = 0; dRR < 16; dRR++) {
      const r = byId.get(`v8b_c10_gun_d${pad(dRR)}`)!;
      expect(pairOverlap(mainWreck, r), `QUAD wreck vs RR d${pad(dRR)}`).toBe(0);
    }
  });

  it('fills the upper screen without Phase 1 sway clipping: hull 196..210 px wide and >= 200 px tall, damage overlays share its frame', () => {
    const hullE = byId.get('v8b_c10_hull')!;
    const hull = inspect(hullE);
    expect(hull.bbox[0]).toBeGreaterThanOrEqual(196);
    expect(hull.bbox[0]).toBeLessThanOrEqual(210);
    expect(hull.bbox[1]).toBeGreaterThanOrEqual(200);
    for (const id of ['v8b_c10_dmg_1', 'v8b_c10_dmg_2', 'v8b_c10_dmg_3', 'v8b_c10_wreck', 'v8b_c10_shadow_tall']) {
      const e = byId.get(id)!;
      expect([e.w, e.h, e.anchorX, e.anchorY], id).toEqual([hullE.w, hullE.h, hullE.anchorX, hullE.anchorY]);
    }
    // each damage tier changes more of the citadel than the one before (cumulative destruction)
    const changed = [1, 2, 3].map((k) => inspect(byId.get(`v8b_c10_dmg_${k}`)!).opaque);
    expect(changed[0]!).toBeGreaterThan(300);
    expect(changed[1]!).toBeGreaterThan(changed[0]!);
    expect(changed[2]!).toBeGreaterThan(changed[1]!);
  });

  it('flag on: citadel data (no animated layers, one full-size scar layer, long shadows, aimed main gun, whole hulk)', () => {
    expect(BOSS_C10_VISUAL_SPEC.overlay).toBe(v8C10Overlay);
    expect(BOSS_C10_VISUAL_SPEC.hulkWhole).toBe(true);
    expect(BOSS_C10_VISUAL_SPEC.animatedLayers).toEqual([]);
    expect(BOSS_C10_VISUAL_SPEC.scarLayers).toEqual([{ tierSprites: ['v8b_c10_dmg_1', 'v8b_c10_dmg_2', 'v8b_c10_dmg_3'], offsetX: 0, offsetY: 0 }]);
    const [hullSh, tallSh] = BOSS_C10_VISUAL_SPEC.shadowParts;
    expect([hullSh!.shadowDx, hullSh!.shadowDy]).toEqual([...V8_C10_HULL_SHADOW]);
    expect([tallSh!.spriteId, tallSh!.shadowDx, tallSh!.shadowDy]).toEqual(['v8b_c10_shadow_tall', ...V8_C10_TALL_SHADOW]);
    const quad = BOSS_C10_VISUAL_SPEC.parts.find((p) => p.partId === 'boss_c10_mega_fortress_quad')!;
    expect([quad.aimsAtPlayer, quad.spinRadPerTick, quad.wreckedSpriteId, quad.armorGroup]).toEqual([true, undefined, 'v8b_c10_main_wreck', 1]);
    const core = BOSS_C10_VISUAL_SPEC.cores[0]!;
    expect(core.coreLightRgb).toEqual([1.0, 0.56, 0.16]);
    // the blast leaves (20 px frames) meet over the pit and stay inside their frame height
    const leaf = byId.get('v8b_c10_shutter_l')!;
    expect(core.shutter!.pocketHalfWPx).toBe(leaf.w);
    expect(core.shutter!.maxVisibleH2x / 2).toBeLessThanOrEqual(leaf.h);
  });

  it('sim sockets are untouched: visual parts and the generator sockets sit exactly on the sim part offsets', async () => {
    const def = CLASSIC_BOSSES.boss_c10_mega_fortress;
    const unit = def.parts.find((q) => q.id === 'boss_c10_mega_fortress_fr')!.offsetXFx / 58;
    expectPartsOnSim(def, BOSS_C10_VISUAL_SPEC.parts, unit);
    for (const p of BOSS_C10_VISUAL_SPEC.parts) expect(p.armorGroup, p.partId).toBe(def.parts.find((q) => q.id === p.partId)!.armorGroup ?? 0);
    expect([BOSS_C10_VISUAL_SPEC.cores[0]!.offsetX, BOSS_C10_VISUAL_SPEC.cores[0]!.offsetY]).toEqual([0, 36]);
    const { SOCKETS } = await import('../../tools/spritegen/units/bossC10/hull.ts');
    const sim = simOffset(def, unit);
    expect([...SOCKETS.core]).toEqual(sim('boss_c10_mega_fortress_core'));
    expect([...SOCKETS.quad]).toEqual(sim('boss_c10_mega_fortress_quad'));
    expect([...SOCKETS.bastions].map((t) => [...t]).sort()).toEqual(['fl', 'fr', 'rl', 'rr'].map((k) => sim(`boss_c10_mega_fortress_${k}`)).sort());
  });

  it('damage, machinery, shadow and searchlight constants match the generator', async () => {
    const { DAMAGE_SPOTS, BREACHES, FISSURE } = await import('../../tools/spritegen/units/bossC10/damage.ts');
    const { MACHINE, HULL_SHADOW, TALL_SHADOW } = await import('../../tools/spritegen/units/bossC10/hull.ts');
    const { BEAM } = await import('../../tools/spritegen/units/bossC10/fx.ts');
    expect(V8_C10_DAMAGE_SPOTS).toEqual(DAMAGE_SPOTS);
    expect(V8_C10_BREACHES).toEqual(BREACHES);
    expect(V8_C10_FISSURE).toEqual(FISSURE);
    expect(V8_C10_LAMPS).toEqual(MACHINE.lamps);
    expect(V8_C10_STACKS).toEqual(MACHINE.stacks);
    expect([...V8_C10_BATTERY]).toEqual([...MACHINE.battery]);
    expect(V8_C10_GALLERIES).toEqual(MACHINE.galleries);
    expect(V8_C10_GRATES).toEqual(MACHINE.grates);
    expect(V8_C10_ALARMS).toEqual(MACHINE.alarms);
    expect([...V8_C10_HULL_SHADOW]).toEqual([...HULL_SHADOW]);
    expect([...V8_C10_TALL_SHADOW]).toEqual([...TALL_SHADOW]);
    expect([V8_C10_BEAM.frames, V8_C10_BEAM.maxDeg]).toEqual([BEAM.frames, BEAM.maxDeg]);
  });

  const PARTS = ['boss_c10_mega_fortress_fl', 'boss_c10_mega_fortress_fr', 'boss_c10_mega_fortress_rl', 'boss_c10_mega_fortress_rr', 'boss_c10_mega_fortress_quad'];

  const state = (o: Partial<BossOverlayState> & { alive?: readonly string[] }): BossOverlayState => ({
    time: 0, tick: 0, phaseIndex: 0, scarTier: 0, entryTicksLeft: 0, wreckAge: -1, x: 135, targetDx: 0, targetDy: 190,
    partAlive: (id) => (o.alive ?? PARTS).includes(id),
    ...o,
  });

  it('flag on: every overlay sprite exists in the pack, across entry, damage tiers and the defeat sequence', () => {
    const seen = sweepOverlay(pack, v8C10Overlay, [
      [0, 0, 120, -1, PARTS], [0, 0, 40, -1, PARTS], [0, 0, 0, -1, PARTS], [0, 1, 0, -1, PARTS.slice(1)], [1, 2, 0, -1, PARTS.slice(4)],
      [2, 3, 0, -1, PARTS.slice(4)], [2, 3, 0, -1, []], [0, 3, 0, 10, []], [0, 3, 0, 60, []], [0, 3, 0, 100, []], [0, 3, 0, 150, []],
    ], { state: (t) => ({ targetDx: (t % 160) - 80, targetDy: 190 }) });
    expectFamilies(seen, ['v8b_c10_beam', 'v8b_c10_pool', 'v8b_c10_gallery_shut', 'v8b_c10_glow_slot', 'v8b_c10_glow_trench', 'v8b_c10_smoke', 'v8b_c10_soot', 'v8b_c10_bigsoot', 'v8b_c10_fire', 'v8b_c10_bigfire', 'v8b_c10_masonry', 'v8b_c10_dust', 'v8b_c10_lamp_red_on', 'v8b_c10_lamp_amber_on', 'v8b_c10_glow_core', 'v8b_c10_spark', 'v8b_c10_vent']);
    const replaced = new Set(manifest.sprites.map((e) => e.replaces).filter(Boolean));
    for (const s of BOSS_C10_VISUAL_SPEC.scarLayers) for (const f of s.tierSprites) expect(byId.has(f), f).toBe(true);
    for (const s of BOSS_C10_VISUAL_SPEC.shadowParts) expect(byId.has(s.spriteId) || replaced.has(s.spriteId), s.spriteId).toBe(true);
    for (const p of BOSS_C10_VISUAL_SPEC.parts) expect(byId.has(p.wreckedSpriteId) || replaced.has(p.wreckedSpriteId), p.wreckedSpriteId).toBe(true);
  });

  it('entrance: the searchlights converge on the player and lock on; the collapsed towers go dark', () => {
    // overlay sprites are pooled (reused by the next call), so keep only the frame numbers
    const beams = (st: BossOverlayState) => { const out: BossOverlaySprite[] = []; v8C10Overlay(st, out); return out.filter((o) => o.id.startsWith('v8b_c10_beam_')).map((o) => Number(o.id.slice(-2))); };
    // player centred below the citadel: at the end of the entrance the left cone swings east, the right one west
    const mid = (V8_C10_BEAM.frames - 1) / 2;
    const late = beams(state({ time: 500, tick: 500, entryTicksLeft: 4, targetDx: 0, targetDy: 160 }));
    expect(late).toHaveLength(2);
    expect(late[0]!).toBeGreaterThan(mid);
    expect(late[1]!).toBeLessThan(mid);
    // the player moves right: both cones follow
    const right = beams(state({ time: 500, tick: 500, entryTicksLeft: 4, targetDx: 110, targetDy: 160 }));
    expect(right[0]!).toBeGreaterThan(late[0]!);
    expect(right[1]!).toBeGreaterThan(late[1]!);
    expect(beams(state({ time: 900, tick: 900, scarTier: 2 }))).toHaveLength(1);
    expect(beams(state({ time: 900, tick: 900, scarTier: 3 }))).toHaveLength(0);
  });
});
