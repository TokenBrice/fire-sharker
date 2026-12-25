import { h01, mod, spriteWriter, type SpriteExtra } from './overlay';
import type {
  BossAnimatedLayerSpec,
  BossCoreVisualSpec,
  BossJetOverdriveSpec,
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossPartVisualSpec,
  BossScarLayerSpec,
  BossShadowPartSpec,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';

// v0.8 k6 — Core Stage 6 final boss `boss_s6_otakebi` ("Otakebi", Sky Citadel).
// Pack assets/sprites/core-s6-boss, generator tools/spritegen/buildCoreS6Boss.ts (+ tools/spritegen/units/bossS6/*).
//
// A colossal sky dreadnought: a long armoured keel with a ram bow, an armoured glove carrying the four gilded wing
// batteries, twin enormous engine booms and a towering stepped citadel, all regal navy-black with brass and crimson.
// Render-only overlay: its crisp shadow on the cloud deck far below (sweeping in from far away as it descends through
// a cloud bank on entry), the outer wings that sweep back for the Wing-Break jet mode (wingtip boosters ignite, the
// boom thrusters switch from blue cruise cones to long afterburners), engines failing one by one (smoking,
// sputtering, flaming out and burning) as batteries, pylons and core damage tiers fall, contrails, lamps, the pylon
// deck hatches opening, and the break-up: both booms and the citadel crown tear away and fall through the clouds.
// Every sim part offset is unchanged; `k6InstallV8` swaps the spec's data behind the flag (flag off: the legacy data).

/** v0.8 pack sprite ids are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;

// ── Rig constants (mirror tools/spritegen/units/bossS6/*.ts; tests pin them) ──────────────────────────────────────

/** Cloud-deck shadow offset while flying (screen px): far to the lower-right, it flies high (`FLY_SHADOW` in fx.ts). */
export const V8_S6_FLY_SHADOW = [26, 58] as const;
const UNDERPASS_ALPHA = 0.34;
const UNDERPASS_TINT = 0x8ea8c8;
const UNDERPASS_SCALE = 0.88;
/** Boom thruster nozzles (flames start here and trail aft, up-screen) — `MACHINE.booms` in ship.ts. */
export const V8_S6_BOOMS: readonly (readonly [number, number])[] = [[-84, -39], [84, -39]];
/** Where a failing boom smokes and burns (on top of the nacelle, behind its crimson band). */
const BOOM_FIRE_Y = -12;
/** Outer wing pivots (wing frames are anchored on them) — `PIVOT` in ship.ts, mirrored. */
export const V8_S6_PIVOT = [96, 20] as const;
export const V8_S6_SWEEP_FRAMES = 4;
/** Right booster-pod centre per sweep frame (mirrored for the left one) — `podAt('B', 1, sweepOf(k))` in ship.ts. */
export const V8_S6_PODS: readonly (readonly [number, number])[] = [[122, 2], [118, -6], [113, -13], [107, -20]];
/** Booster pod nose / tail offsets from its centre (`POD.fore`, `POD.aft` in ship.ts). */
export const V8_S6_POD_FORE = 12;
export const V8_S6_POD_AFT = -11;
export const V8_S6_BEACON = [0, -52] as const;
export const V8_S6_BOW = [0, 76] as const;
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossS6/damage.ts. */
export const V8_S6_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-31, -26, 6, 1], [16, 56, 6, 1], [69, 4, 6, 1],
  [-18, 42, 8, 2], [33, -30, 8, 2], [-69, -14, 7, 2], [-12, -28, 7, 2],
  [12, -48, 8, 3], [-32, 28, 9, 3], [22, 30, 8, 3], [-3, 68, 6, 3],
];
/** Falling sections [piece, centre x, centre y] — identical to `PIECE_CENTRE` in damage.ts. */
export const V8_S6_PIECES: readonly (readonly ['booml' | 'boomr' | 'crown', number, number])[] = [['booml', -92, 4], ['boomr', 92, 4], ['crown', 0, -48]];
const PYLON_SOCKETS: readonly (readonly [number, number])[] = [[-26, 6], [26, 6]];

const ID = 'boss_s6_otakebi';
const FRONT = [`${ID}_wing_fl`, `${ID}_wing_fr`] as const;
const REAR = [`${ID}_wing_rl`, `${ID}_wing_rr`] as const;
const PYLONS = [`${ID}_pylon_l`, `${ID}_pylon_r`] as const;
const BATTERIES: readonly (readonly [string, number, number])[] = [
  [FRONT[0], -52, 16], [FRONT[1], 52, 16], [REAR[0], -50, -18], [REAR[1], 50, -18],
];

/** Entry glide length in sim ticks (`BOSS_ENTRY_TICKS`, src/sim/systems/boss.ts). */
const ENTRY_TICKS = 120;
/** Jet-mode transformation: the wings sweep through their frames over this many ticks after phase 2 begins. */
const SWEEP_TICKS = 30;
/** The pylon deck hatches slide open over this many ticks. */
const HATCH_TICKS = 20;
/** Whole-hulk pass window (renderer `computeSplitHulkAlpha`: visible from 82, fading 125 → 155). */
const HULK_AGE = 82;

// ── v8 spec data ────────────────────────────────────────────────────────────────────────────────────────────────

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = [];
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid('v8b_s6_dmg_1'), sid('v8b_s6_dmg_2'), sid('v8b_s6_dmg_3')], offsetX: 0, offsetY: 0 },
];
/** The ground shadow is drawn by the overlay (it sweeps in on entry and closes in as the wreck falls). */
const V8_SHADOWS: readonly BossShadowPartSpec[] = [];
/** Chain blasts ripple out along both booms, across the glove and up the keel into the citadel. */
const V8_CHAIN_BLASTS: readonly (readonly [number, number])[] = [
  [-84, 40], [84, 44], [-60, 24], [60, -24], [-84, -10], [84, -14], [-40, -30], [36, 28],
  [-18, 52], [14, 64], [0, 20], [-16, -36], [18, -44], [0, -58], [-108, -4], [108, 0],
];

function v8Cores(legacy: readonly BossCoreVisualSpec[]): readonly BossCoreVisualSpec[] {
  return legacy.map((c): BossCoreVisualSpec => ({
    ...c,
    ...(c.shutter ? { shutter: { ...c.shutter, pocketHalfWPx: 15, maxVisibleH2x: 56, retractFactor: 0.8 } } : {}),
    coreLightRgb: [1.0, 0.7, 0.34],
    coreLightRadius2x: 156,
    coreLightIntensity: 0.56,
  }));
}
const WING_PART_IDS: ReadonlySet<string> = new Set([...FRONT, ...REAR]);
/** Same sockets; dead pylons leave their own snapped-mast wrecks, and detached wing guns hide once wrecked. */
function v8Parts(legacy: readonly BossPartVisualSpec[]): readonly BossPartVisualSpec[] {
  return legacy.map((p) =>
    p.partId === PYLONS[0] ? { ...p, wreckedSpriteId: sid('v8b_s6_pylon_wreck_l') }
      : p.partId === PYLONS[1] ? { ...p, wreckedSpriteId: sid('v8b_s6_pylon_wreck_r') }
        : WING_PART_IDS.has(p.partId) ? { ...p, hideWhenWrecked: true }
          : p,
  );
}
function v8Jet(legacy: BossJetOverdriveSpec | undefined): BossJetOverdriveSpec | undefined {
  if (!legacy) return legacy;
  return {
    ...legacy,
    overdriveLightRgb: [1.0, 0.6, 0.26],
    overdriveLightIntensity: 0.62,
    afterburnerOffsets: V8_S6_BOOMS.map(([x, y]) => [x, y - 4] as const),
  };
}

// ── Overlay (render-only; pure stateless function of the frame's boss state) ───────────────────────────────────

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const a01 = (v: number): number => Math.round(clamp01(v) * 1000) / 1000;

const pushSprite = spriteWriter('', a01);

/** Smoke trail: `n` puffs streaming aft (up-screen) on the slipstream from (x, y), growing through `frames` frames. */
function trail(
  out: BossOverlaySprite[],
  prefix: string,
  frames: number,
  x: number,
  y: number,
  time: number,
  n: number,
  ticksPer: number,
  seed: number,
  alpha: number,
  speed: number,
  layer: BossOverlayLayer = 'over',
): void {
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const raw = time + (i * life) / n + seed * 7;
    const age = mod(raw, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor(raw / life) * 13);
    pushSprite(out, `${prefix}_${k}`, x + (j - 0.5) * 3 + age * 0.05, y - age * speed, layer, alpha * (k >= frames - 2 ? 0.7 : 1));
  }
}

function fire(
  out: BossOverlaySprite[],
  x: number,
  y: number,
  time: number,
  seed: number,
  big: boolean,
  layer: BossOverlayLayer = 'over',
  alpha = 1,
): void {
  const k = (Math.floor(time / 3) + seed) & 3;
  pushSprite(out, 'v8b_s6_glow_amber', x, y - 6, 'top', ((big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed)) * alpha, true);
  pushSprite(out, `v8b_s6_${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer, alpha);
}

function lamp(
  out: BossOverlaySprite[],
  id: 'red' | 'white' | 'green',
  x: number,
  y: number,
  on: boolean,
  glow = 1,
  alpha = 1,
): void {
  if (!on) {
    pushSprite(out, 'v8b_s6_lamp_off', x, y, 'top', alpha);
    return;
  }
  pushSprite(out, `v8b_s6_lamp_${id}_on`, x, y, 'top', alpha);
  pushSprite(
    out,
    id === 'red' ? 'v8b_s6_glow_red' : id === 'green' ? 'v8b_s6_glow_green' : 'v8b_s6_glow_lamp',
    x,
    y,
    'top',
    0.45 * glow * alpha,
    true,
  );
}

/**
 * Engine states [boom L, boom R, pod L, pod R]. Booms: 0 running, 1 smoking, 2 sputtering, 3 flamed out and burning.
 * Pods (wingtip boosters, jet mode only): 0 running, 1 sputtering, 2 dead. A dead battery holes the boom on its side,
 * a dead pylon chokes the boom and pod on its side, and the core damage tiers finish them one by one.
 */
export function v8S6EngineStates(phase: number, tier: number, alive: (id: string) => boolean, out: number[] = []): number[] {
  out.length = 4;
  out.fill(0);
  const up = (i: number, s: number) => { if (out[i]! < s) out[i] = s; };
  if (!alive(FRONT[0]) || !alive(REAR[0])) up(0, 1);
  if (!alive(FRONT[1]) || !alive(REAR[1])) up(1, 1);
  if (phase >= 1 && !alive(PYLONS[0])) { up(0, 2); up(2, 1); }
  if (phase >= 1 && !alive(PYLONS[1])) { up(1, 2); up(3, 1); }
  if (tier >= 1) up(1, 2);
  if (tier >= 2) up(0, 3);
  if (tier >= 3) { up(1, 3); up(2, 2); }
  return out;
}

/** Wing sweep frame and progress for the live ship. */
function sweepFrame(dead: boolean, phase: number, since: number): number {
  if (dead || phase >= 2) return V8_S6_SWEEP_FRAMES - 1;
  if (phase < 1) return 0;
  return Math.min(V8_S6_SWEEP_FRAMES - 1, Math.floor((since / SWEEP_TICKS) * V8_S6_SWEEP_FRAMES));
}

/** Detached wing-drone assembly (P2): blazing thruster plumes oriented along `bodyAng`, banking shadow & spark arcs. */
function emitDetachedWingDrone(
  out: BossOverlaySprite[],
  side: -1 | 1,
  bx: number,
  by: number,
  ang1024: number,
  sweep: number,
  sdx: number,
  sdy: number,
  t: number,
  tick: number,
  flashPartId: string,
): void {
  const tag = side < 0 ? 'l' : 'r';
  const idx = side < 0 ? 0 : 1;
  const bodyRad = (mod(ang1024, 1024) / 1024) * Math.PI * 2;
  const wingRot = Math.max(-0.34, Math.min(0.34, Math.sin(bodyRad) * 0.24 + bx * 0.0022));
  // Exhaust plumes trail aft (`-forward`) along the wing-drone's live heading (`bodyAng`)
  const aftX = -Math.cos(bodyRad);
  const aftY = -Math.sin(bodyRad);
  const rightX = -Math.sin(bodyRad);
  const rightY = Math.cos(bodyRad);
  const plumeRot = bodyRad - Math.PI * 0.5;
  const flick = 0.84 + 0.16 * h01(tick * 5 + idx);
  // Cloud-deck shadow & detached wing-drone airframe at its live `(bx, by)` coordinates
  pushSprite(out, `v8b_s6_wing_${tag}_${sweep}`, bx + sdx, by + sdy, 'shadow', 0.92, false, 0xffffff, {
    rotation: wingRot,
  });
  pushSprite(out, `v8b_s6_wing_${tag}_${sweep}`, bx, by, 'under', 1, false, 0xffffff, {
    rotation: wingRot,
    flashPartId,
  });
  // Blazing thruster plumes & slipstream contrail trailing aft along `bodyAng`
  pushSprite(
    out,
    `v8b_s6_trail_${(tick >> 1) & 3}`,
    bx + aftX * 16 + rightX * side * 8,
    by + aftY * 16 + rightY * side * 8,
    'under',
    0.65,
    false,
    0xd8f4ff,
    { rotation: plumeRot },
  );
  pushSprite(
    out,
    `v8b_s6_flame_jet_${(tick + idx * 2) & 3}`,
    bx + aftX * 16,
    by + aftY * 16,
    'under',
    0.96,
    false,
    0xffd2a8,
    {
      rotation: plumeRot,
      scaleX: 0.82,
      scaleY: 0.9,
    },
  );
  pushSprite(
    out,
    `v8b_s6_flame_pod_${(tick + idx) & 3}`,
    bx + aftX * 14 + rightX * side * 10,
    by + aftY * 14 + rightY * side * 10,
    'under',
    0.95,
    true,
    0x72f2ff,
    { rotation: plumeRot },
  );
  pushSprite(out, 'v8b_s6_glow_amber', bx + aftX * 20, by + aftY * 20, 'under', 0.56 * flick, true, 0xffae4a, {
    scaleX: 1.1,
    scaleY: 1.1,
  });
  pushSprite(
    out,
    'v8b_s6_glow_blue',
    bx + aftX * 16 + rightX * side * 6,
    by + aftY * 16 + rightY * side * 6,
    'top',
    0.42 * flick,
    true,
    0x6ceeff,
  );
  // Wing-separation spark arcs trailing between the sheared hull clamp and the detached wing-drone
  const rootX = side * (V8_S6_PIVOT[0] - 10);
  const rootY = V8_S6_PIVOT[1];
  const cyc = Math.floor(t / 3);
  pushSprite(out, `v8b_s6_spark_${mod(cyc + idx, 3)}`, rootX, rootY + Math.round((h01(cyc * 7 + idx) - 0.5) * 10), 'top', 0.9, true, 0xffd078);
  pushSprite(out, 'v8b_s6_glow_amber', rootX, rootY, 'top', 0.34 * flick, true, 0xff9a3c);
  for (let k = 0; k < 3; k++) {
    const u = mod((k + 0.5) / 3 + t * 0.04, 1);
    const sx = rootX + (bx - side * 8 - rootX) * u + Math.round((h01(cyc * 11 + k + idx * 5) - 0.5) * 6);
    const sy = rootY + (by - rootY) * u + Math.round((h01(cyc * 13 + k + idx * 5) - 0.5) * 6);
    pushSprite(out, `v8b_s6_spark_${mod(cyc + k + idx, 3)}`, sx, sy, 'top', 0.82 * (1 - u * 0.35), true, k === 1 ? 0x78f4ff : 0xffc864);
  }
  lamp(out, side < 0 ? 'red' : 'green', bx - aftX * 6 + rightX * side * 12, by - aftY * 6 + rightY * side * 12, true, 1.05);
}

/** P3 supersonic interceptor fold, roaring crimson-cyan afterburners & upward slipstream trails on below-overtake. */
function emitInterceptorOverdrive(
  out: BossOverlaySprite[],
  t: number,
  tick: number,
  foldT: number,
  belowOvertake: boolean,
): void {
  const pulse = 0.5 + 0.5 * Math.sin((t * Math.PI) / 8);
  const flick = 0.86 + 0.14 * h01(tick * 7 + 19);
  // Folded supersonic interceptor dorsal spearhead fairing compressing the silhouette smoothly
  pushSprite(out, 'v8b_s6_piece_crown_0', 0, -20 + Math.round(14 * foldT), 'over', 0.72 * foldT, false, 0xcce8ff, {
    scaleX: 1 - 0.24 * foldT,
    scaleY: 1 + 0.26 * foldT,
    flashPartId: `${ID}_core`,
  });
  pushSprite(out, 'v8b_s6_glow_blue', 0, 12, 'top', (0.28 + 0.22 * pulse) * foldT, true, 0x62f0ff, {
    scaleX: 0.9,
    scaleY: 1.85,
  });
  // Twin + centerline roaring crimson-cyan afterburners (outer nozzles aligned to baked ±84 px booms)
  const nozzles: readonly (readonly [number, number, number])[] = [
    [V8_S6_BOOMS[0]![0], V8_S6_BOOMS[0]![1], 0.95],
    [0, -48, 1.15],
    [V8_S6_BOOMS[1]![0], V8_S6_BOOMS[1]![1], 0.95],
  ];
  for (let i = 0; i < nozzles.length; i++) {
    const [nx, ny, sc] = nozzles[i]!;
    pushSprite(out, `v8b_s6_flame_jet_${(tick + i * 2) & 3}`, nx, ny, 'under', 0.94 * flick, true, 0xff5538, {
      scaleX: sc * 1.1,
      scaleY: sc * (1.2 + 0.2 * pulse),
    });
    pushSprite(out, `v8b_s6_flame_pod_${(tick + i) & 3}`, nx, ny - 2, 'under', 0.92 * flick, true, 0x62f4ff, {
      scaleX: sc * 1.0,
      scaleY: sc * (1.15 + 0.15 * pulse),
    });
    pushSprite(out, 'v8b_s6_glow_red', nx, ny - 6, 'top', 0.45 * flick, true, 0xff5840, {
      scaleX: 1.25 * sc,
      scaleY: 1.25 * sc,
    });
    pushSprite(out, 'v8b_s6_glow_blue', nx, ny - 10, 'top', 0.42 * flick, true, 0x64f2ff, {
      scaleX: 1.05 * sc,
      scaleY: 1.15 * sc,
    });
  }
  // Below-player upward overtake (`y > 200`): downward-blasting crimson-cyan boosters & upward slipstream trails!
  if (belowOvertake) {
    const aftPorts: readonly (readonly [number, number, number])[] = [
      [-52, 42, 0.95],
      [0, 58, 1.22],
      [52, 42, 0.95],
    ];
    for (let i = 0; i < aftPorts.length; i++) {
      const [ax, ay, sc] = aftPorts[i]!;
      pushSprite(out, `v8b_s6_flame_jet_${(tick + i) & 3}`, ax, ay, 'under', 0.96 * flick, true, 0xff5236, {
        rotation: Math.PI,
        scaleX: sc * 1.15,
        scaleY: sc * (1.3 + 0.2 * pulse),
      });
      pushSprite(out, `v8b_s6_flame_pod_${(tick + i * 2) & 3}`, ax, ay + 2, 'under', 0.95 * flick, true, 0x68f6ff, {
        rotation: Math.PI,
        scaleX: sc,
        scaleY: sc * 1.2,
      });
      pushSprite(out, 'v8b_s6_glow_red', ax, ay + 6, 'top', 0.52 * flick, true, 0xff5236, {
        scaleX: 1.35 * sc,
        scaleY: 1.35 * sc,
      });
      pushSprite(out, 'v8b_s6_glow_core', ax, ay + 4, 'top', 0.32 + 0.22 * pulse, true, 0x6af6ff, {
        scaleX: 0.72 * sc,
        scaleY: 0.72 * sc,
      });
    }
    // Supersonic upward slipstream trails streaming down-screen behind the overtaking interceptor
    for (const sx of [-72, -34, 34, 72] as const) {
      pushSprite(out, `v8b_s6_trail_${mod((tick >> 1) + (sx > 0 ? 2 : 0), 4)}`, sx, 38, 'over', 0.82, true, 0x72f6ff, {
        rotation: Math.PI,
        scaleX: 1.15,
        scaleY: 1.35,
      });
    }
    // Mach vapor collar clouds peeling off the nose during the upward surge
    for (const side of [-1, 1] as const) {
      const phaseCloud = mod(t * 2.2 + (side > 0 ? 18 : 0), 36);
      const cFrame = Math.min(3, Math.floor(phaseCloud / 9));
      pushSprite(out, `v8b_s6_cloud_${cFrame}`, side * (22 + phaseCloud * 0.7), -28 + phaseCloud * 2.4, 'top', 0.44 * (1 - phaseCloud / 36), true, 0xc4f4ff, {
        scaleX: 0.78,
        scaleY: 0.78,
      });
    }
  }
}

export function v8S6Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  const first = out.length;
  const t = s.time;
  const tick = s.tick;
  const dead = s.wreckAge >= 0;
  const presence = dead ? 0 : (s.hullPresence ?? s.partPresence?.(`${ID}_core`) ?? 0);
  const age = dead ? s.wreckAge : 0;
  const tier = dead ? 3 : s.scarTier;
  const entering = !dead && s.entryTicksLeft > 0;
  const split = dead && age >= HULK_AGE;

  // Pure stateless phase-elapsed timing: uses sim `phaseTicks` in gameplay, deterministic cycle fallback in headless tests
  const since = dead ? 1e9 : s.phaseTicks !== undefined ? s.phaseTicks : mod(t, 64);
  const jet = dead || s.phaseIndex >= 1;
  const overdrive = !dead && s.phaseIndex >= 2;
  const foldT = overdrive ? (s.phaseTicks !== undefined ? clamp01(s.phaseTicks / 24) : 1) : 0;
  const belowOvertake = overdrive && (s.y ?? 90) > 200;
  const sweep = sweepFrame(dead, s.phaseIndex, since);
  const [podX, podY] = V8_S6_PODS[sweep]!;
  const wreckTint = dead ? (age >= 68 && age < HULK_AGE ? 0xfff0cc : 0xb8b2a8) : 0xffffff;

  // Read Boss Rig v2 independent wing-drone poses (`body 1` = Port Wing-Drone, `body 2` = Starboard Wing-Drone)
  const rawWingL = s.bodyPose?.(1);
  const rawWingR = s.bodyPose?.(2);
  const wingDrones = [
    { side: -1 as const, bx: rawWingL ? rawWingL[0] : 0, by: rawWingL ? rawWingL[1] : 0, ang: rawWingL ? rawWingL[2] : 0, pylonId: PYLONS[0] },
    { side: 1 as const, bx: rawWingR ? rawWingR[0] : 0, by: rawWingR ? rawWingR[1] : 0, ang: rawWingR ? rawWingR[2] : 0, pylonId: PYLONS[1] },
  ] as const;

  // ── Altitude: on entry the shadow sweeps in from far away across the cloud deck while the ship descends; it
  //    breathes gently in flight, transitions smoothly across the P3 UNDERPASS_DIP warning/submerged window
  //    (328t surfaced, 54t dive warning, 60t submerged, 54t rise warning = 496t), and closes in as the wreck falls.
  const e = entering ? clamp01(s.entryTicksLeft / ENTRY_TICKS) : 0;
  const far = 1 + 3.4 * e ** 1.3;
  let dipT = 0;
  if (!dead) {
    if (presence === 3) {
      dipT = 1;
    } else if (presence === 2) {
      let f = 0.5;
      if (s.phaseTicks !== undefined) {
        const u = mod(s.phaseTicks, 496);
        if (u >= 328 && u < 382) f = (u - 328) / 54;
        else if (u >= 442 && u < 496) f = (496 - u) / 54;
      }
      dipT = f * f * (3 - 2 * f);
    }
  }
  const descend = dead ? clamp01(age / HULK_AGE) * 0.3 : 0.56 * dipT;
  const shadowScale = 1 - (1 - UNDERPASS_SCALE) * dipT;
  const shadowAlpha = 0.95 * (1 - 0.52 * dipT);
  const bobX = dead ? 0 : Math.round(1.2 * Math.sin(t / 90));
  const bobY = dead ? 0 : Math.round(1.8 * Math.sin(t / 64 + 1));
  const sdx = Math.round(V8_S6_FLY_SHADOW[0] * far * (1 - descend)) + bobX;
  const sdy = Math.round(V8_S6_FLY_SHADOW[1] * far * (1 - descend)) + bobY;
  // In P1 (`phaseIndex === 0`), all 4 wing parts are dormant (`activeFromPhase: 1`) while docked/clamped to the fuselage.
  // Keep docked wings intact & engines healthy until P2 detachment rather than treating dormant P1 wings as destroyed.
  const wingsDormantP1 =
    !dead &&
    s.phaseIndex === 0 &&
    !s.partAlive(FRONT[0]) &&
    !s.partAlive(FRONT[1]) &&
    !s.partAlive(REAR[0]) &&
    !s.partAlive(REAR[1]);
  const engineAlive = wingsDormantP1
    ? (id: string) =>
        id === FRONT[0] || id === FRONT[1] || id === REAR[0] || id === REAR[1] || s.partAlive(id)
    : s.partAlive;
  const engines = v8S6EngineStates(dead ? 2 : s.phaseIndex, tier, dead ? () => false : engineAlive, [0, 0, 0, 0]);

  if (!split) {
    // Match hull shadow scale to the rendered 1.0× hull (modulated only by smooth UNDERPASS_DIP scale).
    const hullShadowExtra: SpriteExtra | undefined = dipT > 0
      ? { scaleX: shadowScale, scaleY: shadowScale }
      : undefined;
    // Emit ONE unified shadow silhouette (`v8b_s6_shadow_${sweep}` = exact hull + docked-wings union) whenever both
    // outer wings are docked (zero double-darkening). When asymmetric (`wingDocked(0) !== wingDocked(1)`), emit the
    // bare `v8b_s6_hull` shadow plus the remaining docked wing's shadow individually in the wing loop below.
    const wingDocked = (i: 0 | 1): boolean => {
      if (dead) return true;
      const w = wingDrones[i]!;
      if (s.phaseIndex === 1 && (Math.abs(w.bx) > 4 || Math.abs(w.by) > 4)) return false;
      if (s.phaseIndex >= 2 && !(s.partAlive(FRONT[i]!) || s.partAlive(REAR[i]!))) return false;
      return true;
    };
    const bothDocked = wingDocked(0) && wingDocked(1);
    const shadowId = bothDocked ? `v8b_s6_shadow_${sweep}` : 'v8b_s6_hull';
    pushSprite(out, shadowId, sdx, sdy, 'shadow', shadowAlpha, false, 0xffffff, hullShadowExtra);

    // ── Outer wings: P1 docked intact wings, P2 detached LIVE wing-drones only, P3 folded bare interceptor!
    for (let i = 0; i < wingDrones.length; i++) {
      const w = wingDrones[i]!;
      const side = w.side;
      const wingLive = s.partAlive(FRONT[i]!) || s.partAlive(REAR[i]!);
      const hasDetachedPose = Math.abs(w.bx) > 4 || Math.abs(w.by) > 4;
      if (!dead && s.phaseIndex === 1 && hasDetachedPose) {
        if (wingLive) {
          const liveWingPartId = s.partAlive(FRONT[i]!) ? FRONT[i]! : REAR[i]!;
          emitDetachedWingDrone(out, side, w.bx, w.by, w.ang, sweep, sdx, sdy, t, tick, liveWingPartId);
        }
        continue;
      }
      if (!dead && s.phaseIndex >= 2 && !wingLive) {
        continue;
      }
      const inward = overdrive ? Math.round(24 * foldT) : 0;
      const wingX = side * (V8_S6_PIVOT[0] - inward);
      const wingY = V8_S6_PIVOT[1] - (overdrive ? Math.round(8 * foldT) : 0);
      const foldExtra: SpriteExtra | undefined = overdrive
        ? {
            rotation: side * (-0.18 * foldT),
            scaleX: 1 - 0.22 * foldT,
            scaleY: 1 + 0.14 * foldT,
          }
        : undefined;
      // When only one wing remains docked (asymmetric P2/P3), emit its shadow individually alongside `v8b_s6_hull`.
      if (!bothDocked) {
        const wingShadowExtra: SpriteExtra | undefined = foldExtra
          ? {
              ...(foldExtra.rotation !== undefined ? { rotation: foldExtra.rotation } : {}),
              scaleX: (foldExtra.scaleX ?? 1) * shadowScale,
              scaleY: (foldExtra.scaleY ?? 1) * shadowScale,
            }
          : hullShadowExtra;
        pushSprite(
          out,
          `v8b_s6_wing_${side < 0 ? 'l' : 'r'}_${sweep}`,
          wingX + sdx,
          wingY + sdy,
          'shadow',
          shadowAlpha,
          false,
          0xffffff,
          wingShadowExtra,
        );
      }
      // ── Under the hull: contrails off the wingtip pods, booster flames, the outer wings
      const px = side * (podX - inward);
      const py = podY - (overdrive ? Math.round(6 * foldT) : 0);
      const pod = engines[side < 0 ? 2 : 3]!;
      if (!dead) pushSprite(out, `v8b_s6_trail_${(tick >> 1) & 3}`, px, py + V8_S6_POD_AFT - 1, 'under', entering ? 0.7 : 0.45);
      if (jet && sweep === V8_S6_SWEEP_FRAMES - 1 && !dead && pod < 2) {
        const cough = pod === 1 && h01(Math.floor(t / 4) * 3 + side) < 0.45;
        if (!cough) pushSprite(out, `v8b_s6_flame_${pod ? 'sick' : 'pod'}_${(tick + (side > 0 ? 2 : 0)) & 3}`, px, py + V8_S6_POD_AFT, 'under', 0.95);
      }
      pushSprite(out, `v8b_s6_wing_${side < 0 ? 'l' : 'r'}_${sweep}`, wingX, wingY, 'under', 1, false, wreckTint, foldExtra);
    }

    // ── Boom thrusters
    for (let i = 0; i < 2; i++) {
      const [x, y] = V8_S6_BOOMS[i]!;
      const st = engines[i]!;
      const flick = 0.85 + 0.15 * h01(tick * 3 + i);
      if (dead) {
        // dying engines cough a few last tongues of flame before they die
        if (age < 40 && h01(Math.floor(t / 3) * 5 + i) < 0.5 - age / 100) pushSprite(out, `v8b_s6_flame_sick_${(tick + i) & 3}`, x, y, 'under', 0.9);
        continue;
      }
      if (st >= 3) {
        if (h01(Math.floor(t / 5) * 7 + i) < 0.18) pushSprite(out, `v8b_s6_flame_sick_${(tick + i) & 3}`, x, y, 'under', 0.7);
        continue;
      }
      if (st === 2 && h01(Math.floor(t / 3) * 11 + i) < 0.4) {
        pushSprite(out, `v8b_s6_flame_sick_${(tick + i) & 3}`, x, y, 'under', 0.9);
        continue;
      }
      if (jet) {
        // jet mode: long afterburners; a flare as they light during the transformation
        const flare = s.phaseIndex === 1 && since < SWEEP_TICKS + 12 ? 1 - since / (SWEEP_TICKS + 12) : 0;
        pushSprite(out, `v8b_s6_flame_jet_${(tick + i * 2) & 3}`, x, y, 'under', 0.97);
        pushSprite(out, 'v8b_s6_glow_amber', x, y - 6, 'under', (0.42 + 0.5 * flare) * flick, true);
      } else {
        pushSprite(out, `v8b_s6_flame_cruise_${(tick + i * 2) & 3}`, x, y, 'under', 0.95);
        pushSprite(out, 'v8b_s6_glow_blue', x, y - 4, 'under', 0.38 * flick, true);
      }
    }

    // ── P3 jet-overdrive supersonic interceptor posture, crimson-cyan afterburners & below-overtake slipstreams
    if (overdrive) {
      emitInterceptorOverdrive(out, t, tick, foldT, belowOvertake);
    }

    // ── Pylon deck hatches slide open as the pylons unfold for phase 2
    if (!dead && s.phaseIndex === 1 && since < HATCH_TICKS) {
      const open = Math.round((since / HATCH_TICKS) * 11);
      const a = since > HATCH_TICKS - 6 ? (HATCH_TICKS - since) / 6 : 1;
      for (const [px, py] of PYLON_SOCKETS) {
        pushSprite(out, 'v8b_s6_hatch_l', px - open, py, 'top', a);
        pushSprite(out, 'v8b_s6_hatch_r', px + open, py, 'top', a);
      }
    }

    // ── Engines failing: smoke, soot, flame-outs and fires streaming aft on the slipstream
    for (let i = 0; i < 2; i++) {
      const [x] = V8_S6_BOOMS[i]!;
      const st = dead ? 3 : engines[i]!;
      if (st === 0) continue;
      if (st === 3) {
        fire(out, x + (i ? 2 : -2), BOOM_FIRE_Y + 4, t, i, true, 'over', 1);
        trail(out, 'v8b_s6_bigsoot', 6, x, BOOM_FIRE_Y - 6, t, 6, 5, 10 + i, 0.9, 1.4);
      } else if (st === 2) {
        trail(out, 'v8b_s6_soot', 6, x + (i ? 3 : -3), BOOM_FIRE_Y, t, 5, 5, 20 + i, 0.85, 1.3);
      } else {
        trail(out, 'v8b_s6_smoke', 6, x + (i ? 4 : -4), BOOM_FIRE_Y, t, 4, 5, 30 + i, 0.6, 1.3);
      }
    }
    for (let i = 0; i < 2; i++) {
      const w = wingDrones[i]!;
      const side = w.side;
      if (!jet || engines[2 + i]! < 2 || dead) continue;
      const wingLive = s.partAlive(FRONT[i]!) || s.partAlive(REAR[i]!);
      if (s.phaseIndex >= 2 && !wingLive) continue;
      const hasDetachedPose = Math.abs(w.bx) > 4 || Math.abs(w.by) > 4;
      const detached = s.phaseIndex === 1 && hasDetachedPose;
      if (detached && !wingLive) continue;
      const bodyRad = detached ? (mod(w.ang, 1024) / 1024) * Math.PI * 2 : 0;
      const sx = detached ? w.bx - Math.cos(bodyRad) * 14 : side * podX;
      const sy = detached ? w.by - Math.sin(bodyRad) * 14 : podY + V8_S6_POD_AFT;
      trail(out, 'v8b_s6_smoke', 6, sx, sy, t, 3, 6, 40 + i, 0.6, 1.2, 'under');
    }
    // Docked P1 batteries render stowed & intact; destroyed batteries (P2+) smoulder in their torn barbettes
    if (!dead) {
      for (let i = 0; i < BATTERIES.length; i++) {
        const [id, x, y] = BATTERIES[i]!;
        if (s.partAlive(id)) continue;
        if (wingsDormantP1) {
          pushSprite(out, i < 2 ? 'v8b_s6_gunf_d08' : 'v8b_s6_gunr_d08', x, y, 'over');
          continue;
        }
        trail(out, 'v8b_s6_soot', 6, x + 1, y - 6, t, 2, 7, 70 + i, 0.8, 1.2);
        if (i < 2) fire(out, x - 2, y + 1, t, 80 + i, false);
      }
      for (let i = 0; i < 2; i++) {
        if (s.phaseIndex < 1 || s.partAlive(PYLONS[i]!)) continue;
        const [x, y] = PYLON_SOCKETS[i]!;
        trail(out, 'v8b_s6_soot', 6, x, y - 6, t, 2, 7, 90 + i, 0.8, 1.2);
      }
    }
    // torn armour: tier-2 tears stream smoke, two tier-3 tears burn and the citadel fissure smokes
    for (let i = 0; i < V8_S6_DAMAGE_SPOTS.length; i++) {
      const [x, y, , k] = V8_S6_DAMAGE_SPOTS[i]!;
      if (k > tier || k < 2) continue;
      if (k === 3 && (i === 7 || i === 9)) fire(out, x, y + 2, t, 40 + i, i === 7);
      trail(out, k === 3 ? 'v8b_s6_soot' : 'v8b_s6_smoke', 6, x, y - 3, t, 1, 8, 50 + i, 0.7, 1.1);
    }

    // ── The core: hot light leaking through the shut shutters; blazing and pulsing fast in the overdrive
    if (!dead) {
      if (s.phaseIndex >= 2) pushSprite(out, 'v8b_s6_glow_core', 0, 0, 'top', 0.3 + 0.22 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 9)), true, 0xffffff, { flashPartId: `${ID}_core` });
      else pushSprite(out, 'v8b_s6_glow_amber', 0, 0, 'top', 0.16 + 0.1 * (0.5 + 0.5 * Math.sin((t * Math.PI) / 24)), true);
      // the pylon emitters charge
      if (s.phaseIndex >= 1) {
        for (let i = 0; i < 2; i++) {
          if (!s.partAlive(PYLONS[i]!)) continue;
          const [x, y] = PYLON_SOCKETS[i]!;
          const pInfo = s.partInfo?.(PYLONS[i]!);
          const px = pInfo ? pInfo.dx : x;
          const py = pInfo ? pInfo.dy : y;
          pushSprite(out, 'v8b_s6_glow_amber', px, py - 6, 'top', 0.3 + 0.2 * (0.5 + 0.5 * Math.sin(t / 5 + i * 2)), true, 0xffffff, {
            flashPartId: PYLONS[i]!,
          });
        }
      }
    }

    // ── Lamps: red port / green starboard on the pod noses (when attached), the citadel beacon and the bow light
    if (!dead) {
      const fast = (t % 10) < 5;
      const inward = overdrive ? Math.round(24 * foldT) : 0;
      const leftWingLive = s.partAlive(FRONT[0]) || s.partAlive(REAR[0]);
      const rightWingLive = s.partAlive(FRONT[1]) || s.partAlive(REAR[1]);
      const leftDetached = s.phaseIndex === 1 && (Math.abs(wingDrones[0].bx) > 4 || Math.abs(wingDrones[0].by) > 4);
      const rightDetached = s.phaseIndex === 1 && (Math.abs(wingDrones[1].bx) > 4 || Math.abs(wingDrones[1].by) > 4);
      const leftOnHull = !leftDetached && !(s.phaseIndex >= 2 && !leftWingLive);
      const rightOnHull = !rightDetached && !(s.phaseIndex >= 2 && !rightWingLive);
      if (leftOnHull) lamp(out, 'red', -(podX - inward), podY + V8_S6_POD_FORE - 1, entering ? fast : true, entering ? 1.5 : 0.8);
      if (rightOnHull) lamp(out, 'green', podX - inward, podY + V8_S6_POD_FORE - 1, entering ? !fast : true, entering ? 1.5 : 0.8);
      lamp(out, 'red', V8_S6_BEACON[0], V8_S6_BEACON[1], entering ? fast : (t % 48) < 10, 1.3);
      lamp(out, 'white', V8_S6_BOW[0], V8_S6_BOW[1], (t + 15) % 70 < 35, 0.7);
    }

    // ── Entrance: it breaks down through a cloud bank, the puffs tearing apart and thinning as it emerges
    if (entering && e > 0.35) {
      const a = clamp01((e - 0.35) / 0.35);
      for (let i = 0; i < 9; i++) {
        const ang = (i / 9) * Math.PI * 2 + 0.4;
        const spread = 1 + (1 - e) * 1.6;
        const x = Math.round(Math.cos(ang) * (34 + (i % 3) * 22) * spread);
        const y = Math.round(Math.sin(ang) * (26 + (i % 2) * 18) * spread + 10);
        pushSprite(out, `v8b_s6_cloud_${3 - (i % 3)}`, x, y, 'top', a * (0.75 + 0.25 * h01(i)));
      }
    }

    // ── Death throes: sparks and flame bursts where the booms are tearing loose, the citadel splitting, debris
    if (dead) {
      const cyc = Math.floor(t / 4);
      if (age > 24) for (const side of [-1, 1] as const) {
        if (h01(cyc * 3 + side) < 0.7) pushSprite(out, `v8b_s6_spark_${mod(cyc + side, 3)}`, side * 70 + Math.round((h01(cyc * 5 + side) - 0.5) * 6), Math.round((h01(cyc * 7 + side) - 0.5) * 60), 'top');
        if (age > 56) fire(out, side * 70, 10 - (side > 0 ? 10 : 0), t, 90 + side, true, 'top');
      }
      if (age > 40) fire(out, 4, -40, t, 95, true, 'top');
      for (let i = 0; i < 3; i++) {
        const u = mod(t * 2 + i * 23, 70);
        pushSprite(out, `v8b_s6_debris_${(i + cyc) & 3}`, Math.round((h01(i * 17 + Math.floor((t * 2 + i * 23) / 70)) - 0.5) * 220), Math.round(-u), 'top');
      }
    }
  } else {
    // ── Break-up (whole-hulk pass): the centre hull drops away burning while both booms and the citadel crown tear
    //    loose and tumble; every falling section's shadow closes in until it sinks into the cloud deck, which
    //    swallows it in a burst of cream cloud. The hulk itself sinks into the clouds as it fades.
    const u = age - HULK_AGE;
    const fall = clamp01(u / 60);
    const hulkA = age <= 125 ? 1 : age >= 155 ? 0 : (155 - age) / 30;
    pushSprite(out, 'v8b_s6_wreck_sh', Math.round(sdx * (1 - fall) + 6 * fall), Math.round(sdy * (1 - fall) + 10 * fall), 'shadow', 0.95 * hulkA);
    for (let p = 0; p < V8_S6_PIECES.length; p++) {
      const [name, cx, cy] = V8_S6_PIECES[p]!;
      const side = name === 'booml' ? -1 : name === 'boomr' ? 1 : 0;
      // crippled sections lose airspeed and fall behind the hulk (down-screen, clear of the stage-clear banner),
      // tumbling outward; the crown topples off to starboard
      const sink = side ? 48 : 56;
      const v = Math.min(u, sink);
      const px = Math.round(cx + side * v * 0.8 + (side ? 0 : v * 0.45));
      const py = Math.round(cy + v * (side ? 1.9 : 1.3) + (side ? 0 : v * v * 0.004));
      if (u < sink) {
        const g = 1 - u / sink;
        const k = Math.min(3, Math.floor(u / 9));
        pushSprite(out, `v8b_s6_piece_${name}_${k}`, px + Math.round(sdx * g), py + Math.round(sdy * g), 'shadow', 0.95);
        pushSprite(out, `v8b_s6_piece_${name}_${k}`, px, py, 'under');
        fire(out, px - side * 12, py + 6, t, 100 + p, true, 'under');
        trail(out, 'v8b_s6_bigsoot', 6, px - side * 10, py - 8, t, 3, 6, 110 + p, 0.9, 1.0, 'under');
      }
      // the cloud deck swallows it
      if (u > sink - 14 && u < sink + 34) {
        const w = clamp01((u - (sink - 14)) / 12) * clamp01((sink + 34 - u) / 18);
        for (let c = 0; c < 3; c++) {
          pushSprite(out, `v8b_s6_cloud_${c === 0 ? 3 : 2 - (c & 1)}`, px + (c - 1) * 14 + Math.round(h01(p * 9 + c) * 6), py + 4 + (c === 1 ? -8 : 2), 'top', w);
        }
      }
    }
    // the centre section keeps burning while it falls
    const spots: readonly (readonly [number, number])[] = [[-30, 20], [24, -14], [0, 36], [-14, -40], [44, 18], [-50, -20]];
    for (let i = 0; i < spots.length; i++) {
      const [x, y] = spots[i]!;
      fire(out, x, y, t, 120 + i, i % 2 === 0, 'top', hulkA);
      if (i % 2 === 0) trail(out, 'v8b_s6_bigsoot', 6, x + 2, y - 8, t, 2, 7, 130 + i, 0.9 * hulkA, 1.0, 'top');
    }
    // ...and sinks into the cloud deck as it fades
    if (age > 108) {
      const w = clamp01((age - 108) / 22) * clamp01((172 - age) / 16);
      for (let c = 0; c < 7; c++) {
        const x = Math.round((c - 3) * 22 + (h01(c * 13) - 0.5) * 10);
        const y = Math.round(30 + Math.abs(c - 3) * -6 + (h01(c * 7) - 0.5) * 12);
        pushSprite(out, `v8b_s6_cloud_${c % 2 ? 3 : 2}`, x, y, 'top', w);
      }
    }
    const cyc = Math.floor(t / 5);
    if (h01(cyc + 77) < 0.5 * hulkA) pushSprite(out, `v8b_s6_spark_${mod(Math.floor(t / 3), 3)}`, Math.round((h01(cyc * 9) - 0.5) * 100), Math.round((h01(cyc * 11) - 0.5) * 120), 'top', hulkA);
  }

  // Match the renderer's hull transform about the boss origin, including folded wings and exhaust.
  // Shadows already interpolate smoothly via `dipT` (position, scale and alpha) so avoid snapping them at presence 3.
  if (presence === 3) {
    for (let i = first; i < out.length; i++) {
      const sprite = out[i]!;
      sprite.tint = UNDERPASS_TINT;
      delete sprite.flashPartId;
      if (sprite.layer === 'shadow') continue;
      sprite.x = Math.round(sprite.x * UNDERPASS_SCALE);
      sprite.y = Math.round(sprite.y * UNDERPASS_SCALE);
      sprite.scaleX = (sprite.scaleX ?? 1) * UNDERPASS_SCALE;
      sprite.scaleY = (sprite.scaleY ?? 1) * UNDERPASS_SCALE;
      sprite.alpha *= UNDERPASS_ALPHA;
    }
  }
}

// ── Install: v0.8 sky-dreadnought data ─────────────────────────────────────────────────────────────────────────────

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** Install the v0.8 Core S6 sky-dreadnought art fields onto `spec`. */
export function k6InstallV8(spec: BossVisualSpec): void {
  const s = spec as Mutable<BossVisualSpec>;
  s.subsurfaceCue = false;
  s.submergedHullAlpha = UNDERPASS_ALPHA;
  s.submergedHullTint = UNDERPASS_TINT;
  s.submergedHullScale = UNDERPASS_SCALE;
  s.animatedLayers = V8_ANIMATED;
  s.scarLayers = V8_SCARS;
  s.cores = v8Cores(spec.cores);
  s.parts = v8Parts(spec.parts);
  s.shadowParts = V8_SHADOWS;
  s.chainBlastPoints = V8_CHAIN_BLASTS;
  const jet = v8Jet(spec.jetOverdrive);
  if (jet !== undefined) s.jetOverdrive = jet;
  s.overlay = v8S6Overlay;
  s.hulkWhole = true;
}
