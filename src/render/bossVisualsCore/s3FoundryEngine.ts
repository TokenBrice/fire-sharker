// v0.8 wave 4 task k3 — Core Sector 3 boss `boss_s3_rail_fortress` at the new art standard: the infernal foundry
// war-engine (assets/sprites/core-s3-boss, tools/spritegen/buildCoreS3Boss.ts, tools/spritegen/units/bossS3/*).
//
// A massive armoured smelter-locomotive in near-black iron and rust, nose to the south facing the player: ram plough
// with a glowing firebox grille and furnace-eye lamps, a rust-banded boiler, the great furnace amidships (the core:
// a round hatch whose two leaves slide apart), twin-cannon turrets forward and rocket pods aft on overhanging
// barbettes, the smelter at the north end with two open molten crucibles and two tall stacks, steam cylinders at the
// front corners, outboard drive wheels and slag chutes pouring over both flanks (asymmetric).
//
// The sim parts never move: the core sits at (0,0) and the turrets at (±28, ±20) exactly as src/content/bosses.ts
// puts them. Everything else is render-only. The boss keeps station while the ground scrolls under it, so the engine
// is drawn as driving along the rails: wheels roll, rods and pistons stroke, its slag trail and smoke drift astern.
//
// `installCoreS3V8Art(spec)` turns the art fields of the legacy S3 spec into getters that return the legacy data with
// this v0.8 rig's data directly. New fields are non-enumerable.

import type {
  BossAnimatedLayerSpec,
  BossCoreVisualSpec,
  BossOverlayLayer,
  BossOverlaySprite,
  BossOverlayState,
  BossScarLayerSpec,
  BossShadowPartSpec,
  BossVisualSpec,
} from '../bossVisuals';
import type { SpriteId } from '../sprites/proceduralBakery';
import { makeChainBlastPoints } from '../bossVisualsClassic/shared';

/** v0.8 pack sprite ids (assets/sprites/core-s3-boss) are outside the legacy `SpriteId` union. */
const sid = (id: string): SpriteId => id as SpriteId;
const P = 'v8b_cs3_';

// ── Rig geometry (mirrors tools/spritegen/units/bossS3/*.ts; the art-bible test pins them) ─────────────────────────

export const V8_CS3_BOSS_ID = 'boss_s3_rail_fortress';
/** Hull ground shadow offset (screen px): crisp 45° lower-right cast shadow (`HULL_SHADOW`). */
export const V8_CS3_HULL_SHADOW = [15, 15] as const;
/** The tall works (stacks, crucibles, smelter) throw a longer 45° shadow (`TALL_SHADOW`). */
export const V8_CS3_TALL_SHADOW = [26, 26] as const;
/** Outboard drive-wheel plane x (`WHEEL_X`), frames per revolution and ticks per frame at the 1 px/tick ground speed. */
export const V8_CS3_WHEEL_X = 64;
export const V8_CS3_DRIVE_FRAMES = 8;
export const V8_CS3_TICKS_PER_DRIVE_FRAME = (2 * Math.PI * 11.5) / V8_CS3_DRIVE_FRAMES;
/** Sim sockets (`SOCKETS`) — identical to the sim part offsets. */
export const V8_CS3_TURRETS: readonly (readonly [string, number, number])[] = [
  ['boss_s3_rail_fortress_turret_fl', -28, 20],
  ['boss_s3_rail_fortress_turret_fr', 28, 20],
  ['boss_s3_rail_fortress_turret_rl', -28, -20],
  ['boss_s3_rail_fortress_turret_rr', 28, -20],
];
/** Stack mouths [x, y, r] (`STACKS`), crucibles [x, y, r] (`CRUCIBLES`), chute mouths [x, y, side] (`CHUTES`). */
export const V8_CS3_STACKS: readonly (readonly [number, number, number])[] = [[-8, -70, 7.5], [14, -64, 5.5]];
export const V8_CS3_CRUCIBLES: readonly (readonly [number, number, number])[] = [[-44, -50, 11], [42, -54, 9]];
export const V8_CS3_CHUTES: readonly (readonly [number, number, number])[] = [[-77, 25, -1], [80, -35, 1]];
const LAMPS: readonly (readonly [number, number])[] = [[-28, 71], [28, 71]];
const VENTS: readonly (readonly [number, number])[] = [[-22, -6], [22, -6], [-22, 8], [22, 8]];
const CYLINDERS: readonly (readonly [number, number])[] = [[-60, 50], [60, 50]];
/** Damage spots [x, y, radius, tier] — identical to `DAMAGE_SPOTS` in tools/spritegen/units/bossS3/damage.ts. */
export const V8_CS3_DAMAGE_SPOTS: readonly (readonly [number, number, number, 1 | 2 | 3])[] = [
  [-40, 40, 6, 1], [30, -64, 6, 1], [10, 58, 6, 1],
  [-22, -62, 7, 2], [40, 8, 7, 2], [-38, -4, 7, 2], [22, 78, 6, 2],
  [-6, 44, 9, 3], [2, -42, 7, 3], [-44, 58, 7, 3], [44, 46, 7, 3], [-48, -38, 7, 3],
];
/** Crucibles crack and spill at these tiers (`CRUCIBLE_CRACK_TIER`). */
const CRUCIBLE_CRACK_TIER = [2, 3] as const;

// ── Spec data (flag on) ────────────────────────────────────────────────────────────────────────────────────────────

const V8_ANIMATED: readonly BossAnimatedLayerSpec[] = []; // the wheels are overlay sprites (they roll with the ground)
const V8_SCARS: readonly BossScarLayerSpec[] = [
  { tierSprites: [sid(`${P}dmg_1`), sid(`${P}dmg_2`), sid(`${P}dmg_3`)], offsetX: 0, offsetY: 0 },
];
const V8_SHADOWS: readonly BossShadowPartSpec[] = []; // ground shadows are overlay sprites (hull, tall works, wheels)
const V8_BLASTS = makeChainBlastPoints(72, 150);

function v8Cores(legacy: readonly BossCoreVisualSpec[]): readonly BossCoreVisualSpec[] {
  return legacy.map((c) => ({
    ...c,
    // the furnace hatch leaves (aliased from the legacy shutter ids) slide fully into the hearth rim
    ...(c.shutter ? { shutter: { ...c.shutter, pocketHalfWPx: 18, maxVisibleH2x: 72, retractFactor: 0.94 } } : {}),
    coreLightRgb: [1.0, 0.5, 0.12] as const,
    coreLightRadius2x: 124,
    coreLightIntensity: 0.4,
  }));
}

// ── Overlay (render-only; pure stateless function of the frame's boss state; zero module-level mutable state) ──────

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

interface SpriteOpts {
  readonly alpha?: number;
  readonly additive?: boolean;
  readonly tint?: number;
  readonly rotation?: number;
  readonly scaleX?: number;
  readonly scaleY?: number;
  readonly flashPartId?: string;
}

function pushSprite(
  out: BossOverlaySprite[],
  id: string,
  x: number,
  y: number,
  layer: BossOverlayLayer,
  opts?: SpriteOpts,
): void {
  const o: BossOverlaySprite = {
    id: sid(P + id),
    x: Math.round(x),
    y: Math.round(y),
    layer,
    alpha: clamp01(opts?.alpha ?? 1),
    additive: opts?.additive ?? false,
    tint: opts?.tint ?? 0xffffff,
  };
  if (opts?.rotation !== undefined) o.rotation = opts.rotation;
  if (opts?.scaleX !== undefined) o.scaleX = opts.scaleX;
  if (opts?.scaleY !== undefined) o.scaleY = opts.scaleY;
  if (opts?.flashPartId !== undefined) o.flashPartId = opts.flashPartId;
  out.push(o);
}

/** Small deterministic integer hash in [0, 1). */
function h01(n: number): number {
  let v = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d);
  v ^= v >>> 15;
  v = Math.imul(v, 0x165667b1);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}
const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** Puff column: `n` puffs cycling through `frames` frames of `ticksPer` ticks; `vy` px/tick (negative = up), `vx` drift. */
function puffs(
  out: BossOverlaySprite[],
  prefix: string,
  frames: number,
  x: number,
  y: number,
  time: number,
  n: number,
  ticksPer: number,
  seed: number,
  layer: BossOverlayLayer,
  alpha: number,
  vy: number,
  vx: number,
): void {
  const life = frames * ticksPer;
  for (let i = 0; i < n; i++) {
    const age = mod(time + (i * life) / n + seed * 7, life);
    const k = Math.min(frames - 1, Math.floor(age / ticksPer));
    const j = h01(seed * 31 + i + Math.floor((time + (i * life) / n + seed * 7) / life) * 13);
    pushSprite(out, `${prefix}_${k}`, x + age * vx + (j - 0.5) * 4, y + age * vy, layer, {
      alpha: alpha * (k >= frames - 2 ? 0.7 : 1),
    });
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
  pushSprite(out, 'glow_amber', x, y - 4, layer, {
    alpha: ((big ? 0.5 : 0.34) + 0.12 * h01(Math.floor(time / 3) * 7 + seed)) * alpha,
    additive: true,
  });
  pushSprite(out, `${big ? 'bigfire' : 'fire'}_${k}`, x, y, layer, { alpha });
}

/** Embers rising from (x, y): `n` specks drifting up-screen and east, cooling through 3 frames. */
function embers(
  out: BossOverlaySprite[],
  x: number,
  y: number,
  time: number,
  n: number,
  seed: number,
  spread: number,
  alpha = 1,
): void {
  const life = 36;
  for (let i = 0; i < n; i++) {
    const age = mod(time + (i * life) / n + seed * 5, life);
    const cyc = Math.floor((time + (i * life) / n + seed * 5) / life);
    const j = h01(seed * 17 + i * 3 + cyc * 29), q = h01(seed * 13 + i * 7 + cyc * 31);
    pushSprite(
      out,
      `ember_${Math.min(2, Math.floor(age / 12))}`,
      x + (j - 0.5) * spread + age * (0.15 + q * 0.2),
      y - age * (0.6 + q * 0.5),
      'top',
      { alpha },
    );
  }
}

/** Furnace hatch is open (all four turrets down; the sim then breaks the core armour). */
function furnaceOpen(s: Readonly<BossOverlayState>): boolean {
  for (const [id] of V8_CS3_TURRETS) if (s.partAlive(id)) return false;
  return true;
}

const COUPLER_SPARK_TINT = 0xffd27d;
const BRAKE_FLARE_TINT = 0xffb454;
const MAX_COUPLER_LINK_PX = 96;
/**
 * W2A Boss Rig v2 railcar hulls per car (fl, fr, rl, rr): the lead flak prow and the railgun car ride armoured
 * flatcars, the slag mortar wagon a slag tanker, the caboose junction coupler (the interceptor launcher) a drone crane
 * car. Native 1× art runs east-west; it turns with the rail but is folded into (-90°, 90°] so the NW key light holds.
 */
const V8_CS3_CAR_HULLS: readonly string[] = ['car_rail', 'car_slag', 'car_rail', 'car_crane'];
/** Half the railcar hull length (px): the drawbar coupler sits just past the buffer beam. */
const CAR_HALF_LEN = 23;
const foldRot = (r: number): number => (Math.cos(r) < 0 ? r - Math.PI : r);

export function v8CoreS3Overlay(s: Readonly<BossOverlayState>, out: BossOverlaySprite[]): void {
  const t = s.time;
  const dead = s.wreckAge >= 0;
  const age = dead ? s.wreckAge : 0;
  const tier = dead ? 3 : s.scarTier;
  const hulk = dead && age >= 82;
  const fade = !dead || age < 125 ? 1 : Math.max(0, 1 - (age - 125) / 30);
  const pulse = 0.5 + 0.5 * Math.sin((t * Math.PI) / 20);
  const flicker = h01(Math.floor(t / 4) * 11);
  const entering = !dead && s.entryTicksLeft > 0;
  const vx = !dead && s.bossVx ? s.bossVx() : 0;

  // Gather live 4-car articulated rail poses up front so coupler chains & reversing wheel sparks stay coherent.
  let anyCarReversed = false;
  const carLiveX: [number, number, number, number] = [-28, 28, -28, 28];
  const carLiveY: [number, number, number, number] = [20, 20, -20, -20];
  const carAng1024: [number, number, number, number] = [0, 0, 0, 0];
  const carHpFrac: [number, number, number, number] = [1, 1, 1, 1];
  const carHasLiveInfo: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  const carAlive: [boolean, boolean, boolean, boolean] = [false, false, false, false];
  if (!dead) {
    for (let i = 0; i < V8_CS3_TURRETS.length; i++) {
      const [id, defX, defY] = V8_CS3_TURRETS[i]!;
      const alive = s.partAlive(id);
      carAlive[i] = alive;
      if (!alive) continue;
      const info = s.partInfo?.(id);
      const ang = s.partAngle1024 ? mod(s.partAngle1024(id), 1024) : 0;
      carAng1024[i] = ang;
      if (info !== null && info !== undefined) {
        carLiveX[i] = info.dx;
        carLiveY[i] = info.dy;
        carHpFrac[i] = info.hpFrac;
        carHasLiveInfo[i] = true;
      } else {
        carLiveX[i] = defX;
        carLiveY[i] = defY;
      }
      if (ang > 544 && ang < 992) anyCarReversed = true;
    }
  }
  const reversing =
    !dead &&
    (anyCarReversed ||
      (s.phaseIndex >= 1 && (vx < -0.15 || (s.phaseTicks !== undefined && mod(s.phaseTicks, 180) < 48))));

  // ── Ground: long hard shadows (hull, tall works, wheels), the slag trail cooling astern, the wheels themselves
  if (!hulk) {
    const wheelStep = Math.floor(t / V8_CS3_TICKS_PER_DRIVE_FRAME);
    const f = dead ? 0 : mod(reversing ? -wheelStep : wheelStep, V8_CS3_DRIVE_FRAMES);
    pushSprite(out, 'tall_sil', V8_CS3_TALL_SHADOW[0], V8_CS3_TALL_SHADOW[1], 'shadow', { alpha: 0.7 });
    pushSprite(out, 'hull', V8_CS3_HULL_SHADOW[0], V8_CS3_HULL_SHADOW[1], 'shadow', { alpha: 0.95 });
    for (const side of [-1, 1] as const) {
      pushSprite(
        out,
        `drive_${side < 0 ? 'l' : 'r'}_${f}`,
        side * V8_CS3_WHEEL_X + V8_CS3_HULL_SHADOW[0] - 4,
        V8_CS3_HULL_SHADOW[1] - 4,
        'shadow',
        { alpha: 0.8 },
      );
    }
    for (const side of [-1, 1] as const) {
      pushSprite(out, `drive_${side < 0 ? 'l' : 'r'}_${f}`, side * V8_CS3_WHEEL_X, 0, 'under');
    }
  } else {
    pushSprite(out, 'wreck', V8_CS3_HULL_SHADOW[0] - 4, V8_CS3_HULL_SHADOW[1] - 6, 'shadow', { alpha: 0.9 * fade });
    pushSprite(out, 'slagpool', 6, 30, 'under', { alpha: fade });
    pushSprite(out, 'glow_furnace', 6, 30, 'under', { alpha: 0.25 * fade * (0.8 + 0.2 * pulse), additive: true });
  }
  if (!dead) {
    // slag droplets fall off both chutes and lie on the track, scrolling astern (the ground moves 1 px/tick) and cooling
    for (const [ci, [cx, cy, side]] of V8_CS3_CHUTES.entries()) {
      const every = 10, life = 48;
      for (let i = 0; i < life / every; i++) {
        const born = Math.floor((t - i * every) / every) * every;
        const a = t - born;
        if (a < 0 || a >= life) continue;
        const j = h01(born * 7 + ci * 101);
        pushSprite(
          out,
          `drop_${Math.min(3, Math.floor(a / 12))}`,
          cx + side * (2 + j * 5),
          cy + 18 + a,
          'under',
          { alpha: a > 36 ? 0.7 : 1 },
        );
      }
    }
  }

  // ── Molten slag pouring off the chutes (a hotter, heavier pour once the crucibles crack)
  if (!hulk) {
    for (const [ci, [cx, cy, side]] of V8_CS3_CHUTES.entries()) {
      const k = (Math.floor(t / 4) + ci * 2) & 3;
      pushSprite(out, `pour_${k}`, cx + side * 2, cy + 2, 'over', { alpha: dead ? 0.6 : 1 });
      pushSprite(out, 'glow_vent', cx + side * 2, cy + 18, 'over', {
        alpha: (0.35 + 0.2 * flicker) * (dead ? 0.5 : 1),
        additive: true,
      });
    }
  }

  // ── Progressive damage: tier-1 hits smoulder, tier-2 holes pour soot, the big tier-3 hits burn
  for (let i = 0; i < V8_CS3_DAMAGE_SPOTS.length; i++) {
    const [x, y, r, k] = V8_CS3_DAMAGE_SPOTS[i]!;
    if (k > tier || hulk) continue;
    if (k === 3 && (r >= 8 || i % 3 === 0)) fire(out, x, y, t, i, r >= 8);
    if (k >= 2) puffs(out, 'soot', 6, x + 2, y - 4, t, 2, 7, 20 + i, 'top', 0.8, -0.18, 0.14);
    else puffs(out, 'smoke', 6, x, y - 2, t, 2, 6, 40 + i, 'over', 0.55, -0.2, 0.1);
  }
  // cracked crucibles burn and throw embers; destroyed turrets burn in their barbettes
  if (!hulk) {
    for (const [ci, [cx, cy]] of V8_CS3_CRUCIBLES.entries()) {
      if (tier < CRUCIBLE_CRACK_TIER[ci]!) continue;
      fire(out, cx + 6, cy + 4, t, 50 + ci, ci === 0, 'top');
      puffs(out, 'bigsoot', 6, cx + 6, cy - 8, t, 3, 8, 54 + ci, 'top', 0.85, -0.3, 0.18);
    }
  }

  // ── Boss Rig v2 — 4-Car Articulated Curving Siege Train: coupler-link spark rails, live slag-trough embers,
  //    shuttered hoods tracking live `(dx, dy)`, and dramatic smoking derailed coupler wreckage at `lastPartOffset(id)`.
  if (!dead) {
    const cyc = Math.floor(t / 3);
    for (let i = 0; i < V8_CS3_TURRETS.length; i++) {
      const [id, defX, defY] = V8_CS3_TURRETS[i]!;
      if (carAlive[i]) {
        const cx = carLiveX[i]!;
        const cy = carLiveY[i]!;
        const ang = carAng1024[i]!;
        const carRot = (ang / 1024) * Math.PI * 2;
        const hpFrac = carHpFrac[i]!;
        const hasInfo = carHasLiveInfo[i]!;
        const isShuttered = Boolean(s.partShutterOpen && !s.partShutterOpen(id));
        const carMoved = hasInfo && (Math.abs(cx - defX) > 2 || Math.abs(cy - defY) > 2 || ang !== 0);
        const hullRot = foldRot(carRot);

        // b8 hook: a live turret whose blast shutter is shut hides under its armoured hood (tracking live car offset!)
        if (isShuttered) {
          pushSprite(out, 'hood', cx, cy, 'top', {
            ...(ang !== 0 ? { rotation: carRot } : {}),
            flashPartId: id,
          });
        }

        if (carMoved || hasInfo) {
          // Determine coupler parent anchor: rear cars link to front car on same side when nearby, else locomotive hitch.
          const parentIdx = i >= 2 ? i - 2 : -1;
          let ax = i < 2 ? (i === 0 ? -12 : 12) : (i === 2 ? -12 : 12);
          let ay = i < 2 ? 10 : -10;
          let parentUncoupled = false;
          if (parentIdx >= 0 && carAlive[parentIdx]) {
            const pDist = Math.hypot(cx - carLiveX[parentIdx]!, cy - carLiveY[parentIdx]!);
            if (pDist <= MAX_COUPLER_LINK_PX) {
              ax = carLiveX[parentIdx]!;
              ay = carLiveY[parentIdx]!;
            } else {
              parentUncoupled = true;
            }
          }
          const ldx = cx - ax;
          const ldy = cy - ay;
          const linkDist = Math.hypot(ldx, ldy);
          const linkRot = Math.atan2(ldy, ldx);
          const crossesBoiler = (cx < -16 && ax > 16) || (cx > 16 && ax < -16);
          const uncoupled = parentUncoupled || linkDist > MAX_COUPLER_LINK_PX || crossesBoiler;

          if (!uncoupled && linkDist > 6) {
            // W2A: armoured knuckle coupler on the drawbar between the locomotive / preceding car and this car (native
            // 1×, turned to the link), with live-wire embers crawling along it
            const ku = Math.max(0, 1 - (CAR_HALF_LEN + 6) / linkDist);
            pushSprite(out, 'coupler', ax + ldx * ku, ay + ldy * ku, 'under', { rotation: foldRot(linkRot), flashPartId: id });
            const nodes = 4;
            for (let n = 1; n <= nodes; n++) {
              const u = n / (nodes + 1);
              const nx = ax + ldx * u;
              const ny = ay + ldy * u;
              if ((cyc + n + i) % 3 === 0) {
                pushSprite(out, `ember_${mod(cyc + n, 3)}`, nx, ny, 'top', { alpha: 0.92 });
              }
            }
            // Travelling coupler spark pulse & open-junction coupler target beacon
            const sparkU = mod(t * 0.04 + i * 0.25, 1);
            pushSprite(out, `spark_${mod(cyc + i, 3)}`, ax + ldx * sparkU, ay + ldy * sparkU, 'top', {
              alpha: 0.88,
              rotation: linkRot,
              tint: COUPLER_SPARK_TINT,
            });
            if (!isShuttered && ang !== 0) {
              const midX = ax + ldx * 0.5;
              const midY = ay + ldy * 0.5;
              pushSprite(out, 'glow_amber', midX, midY, 'top', {
                alpha: 0.24 + 0.16 * pulse,
                additive: true,
              });
              pushSprite(out, 'lamp_white_on', midX, midY, 'top', { alpha: 0.95 });
            }
          } else if (uncoupled) {
            // Uncoupled runaway car: snapped drawbar hanging off the buffer beam toward its lost anchor, alarm beacon
            // + trailing fire/steam burst
            const ux = linkDist > 0 ? -ldx / linkDist : -1;
            const uy = linkDist > 0 ? -ldy / linkDist : 0;
            pushSprite(out, 'coupler_snapped', cx + ux * (CAR_HALF_LEN + 6), cy + uy * (CAR_HALF_LEN + 6), 'under', {
              rotation: foldRot(linkRot),
            });
            pushSprite(out, 'lamp_red_on', cx, cy - 10, 'top');
            pushSprite(out, 'glow_red', cx, cy - 10, 'top', { alpha: 0.5 + 0.25 * pulse, additive: true });
            pushSprite(out, `spark_${mod(cyc + i, 3)}`, cx, cy, 'top', { alpha: 0.92, tint: COUPLER_SPARK_TINT });
            puffs(out, 'steam', 6, cx, cy, t, 2, 5, 150 + i, 'over', 0.72, -0.3, 0.12);
          }

          // Glowing molten slag-trough embers & rail drips tracking live `(cx, cy)` along the curved track
          pushSprite(out, 'glow_vent', cx, cy + 4, 'under', {
            alpha: 0.28 + 0.14 * pulse,
            additive: true,
            rotation: carRot,
          });
          embers(out, cx, cy, t, 2, 160 + i * 7, 16, 0.88);
          const trailDx = -Math.cos(carRot) * (CAR_HALF_LEN + 4);
          const trailDy = -Math.sin(carRot) * (CAR_HALF_LEN + 4);
          pushSprite(out, `drop_${mod(Math.floor(t / 6) + i, 4)}`, cx + trailDx, cy + trailDy, 'under', {
            alpha: 0.8,
            rotation: carRot,
          });

          // Wheel-spark shower under reversing or low-HP articulated car
          const carReversed = ang > 544 && ang < 992;
          if (carReversed || hpFrac < 0.5) {
            if (h01(cyc * 5 + i + 13) < 0.85) {
              pushSprite(out, `spark_${mod(cyc + i + 1, 3)}`, cx + (i & 1 ? 8 : -8), cy + 6, 'top', {
                alpha: 0.92,
                rotation: carRot,
                tint: BRAKE_FLARE_TINT,
                flashPartId: id,
              });
            }
            puffs(out, 'soot', 6, cx, cy - 4, t, 2, 6, 175 + i, 'top', 0.72, -0.22, i & 1 ? 0.16 : -0.16);
          }
        }
        // W2A Boss Rig v2: the railcar hull under this car's turret (rides the rail below the locomotive), its contact
        // shadow, flashing with its part
        const carHull = V8_CS3_CAR_HULLS[i]!;
        pushSprite(out, carHull, cx + 3, cy + 4, 'shadow', { alpha: 0.8, rotation: hullRot });
        pushSprite(out, carHull, cx, cy, 'under', { rotation: hullRot, flashPartId: id });
        continue;
      }

      // Slag wagon (`fr`, i === 1) and railgun car (`rl`, i === 2) are staged to Phase 2 (`activeFromPhase: 1`); never burn while dormant!
      if ((i === 1 || i === 2) && s.phaseIndex < 1) continue;

      // Broken / derailed rail car: dramatic smoking derailed coupler wreckage at `lastPartOffset(id)`!
      const last = s.lastPartOffset?.(id);
      const wx = last ? last[0] : defX;
      const wy = last ? last[1] : defY;
      // W2A: the derailed railcar hull wreck (lying square to the track) with its snapped drawbar coupler
      const wreckHull = `${V8_CS3_CAR_HULLS[i]!}_wreck`;
      pushSprite(out, wreckHull, wx + 3, wy + 4, 'shadow', { alpha: 0.8 });
      pushSprite(out, wreckHull, wx, wy, 'under');
      pushSprite(out, 'coupler_snapped', wx + (i & 1 ? -1 : 1) * (CAR_HALF_LEN + 6), wy + 1, 'under');
      fire(out, wx - 1, wy + 1, t, 60 + i, i < 2, 'top');
      puffs(out, 'bigsoot', 6, wx + 3, wy - 6, t, 2, 8, 70 + i, 'top', 0.85, -0.26, 0.16);
      if (last !== null && last !== undefined) {
        pushSprite(out, 'glow_vent', wx, wy + 2, 'over', {
          alpha: 0.32 + 0.18 * pulse,
          additive: true,
        });
        embers(out, wx, wy, t, 3, 190 + i * 5, 18, 0.92);
        puffs(out, 'steam', 6, wx - 4, wy - 2, t, 2, 6, 210 + i, 'over', 0.65, -0.32, i & 1 ? 0.14 : -0.14);
        if (h01(cyc * 7 + i + 31) < 0.78) {
          pushSprite(
            out,
            `spark_${mod(cyc + i, 3)}`,
            wx + (h01(cyc * 11 + i) - 0.5) * 18,
            wy + (h01(cyc * 13 + i) - 0.5) * 14,
            'top',
            { alpha: 0.9, tint: COUPLER_SPARK_TINT },
          );
        }
      }
    }
  }

  // ── Furnace light: vents and crucibles pulse, the firebox grille and furnace-eye lamps glare at the player
  if (!hulk) {
    const heat = dead ? 0.6 : 1;
    for (let i = 0; i < VENTS.length; i++) {
      const [x, y] = VENTS[i]!;
      pushSprite(out, 'glow_vent', x, y, 'top', {
        alpha: (0.22 + 0.22 * pulse + 0.08 * h01(Math.floor(t / 3) + i)) * heat,
        additive: true,
      });
    }
    for (const [cx, cy] of V8_CS3_CRUCIBLES) {
      pushSprite(out, 'glow_amber', cx, cy, 'top', { alpha: (0.28 + 0.14 * pulse) * heat, additive: true });
    }
    pushSprite(out, 'glow_vent', 0, 74, 'top', { alpha: (0.4 + 0.2 * pulse) * heat, additive: true });
    for (const [x, y] of LAMPS) {
      pushSprite(out, 'glow_eye', x, y - 2, 'top', {
        alpha: (entering ? 0.75 : 0.45 + 0.1 * flicker) * heat,
        additive: true,
      });
    }
    // the hatch seam glows brighter as the furnace heats up phase by phase (the core sprite carries the hatch)
    if (!dead && !furnaceOpen(s)) {
      pushSprite(out, 'glow_vent', 0, 0, 'top', {
        alpha: 0.12 + 0.08 * s.phaseIndex + 0.08 * pulse,
        additive: true,
      });
    }
    if (!dead) {
      embers(out, V8_CS3_CRUCIBLES[0]![0], V8_CS3_CRUCIBLES[0]![1] - 4, t, 3, 1, 14);
      embers(out, V8_CS3_CRUCIBLES[1]![0], V8_CS3_CRUCIBLES[1]![1] - 4, t, 2, 2, 10);
      if (furnaceOpen(s)) embers(out, 0, -6, t, 5, 3, 22);
    }
  }

  // ── Stacks: dark smoke trailing astern (the engine drives north as the ground scrolls), black and heavy with damage;
  //    the cylinders blow steam on every stroke in phase 2+
  if (!dead) {
    const heavy = tier >= 2;
    for (let i = 0; i < V8_CS3_STACKS.length; i++) {
      const [x, y] = V8_CS3_STACKS[i]!;
      puffs(
        out,
        heavy ? 'bigsoot' : 'bigsmoke',
        6,
        x,
        y - 2,
        t,
        heavy ? 5 : 4,
        heavy ? 8 : 9,
        1 + i,
        'top',
        heavy ? 0.92 : 0.85,
        -0.12,
        0.22,
      );
      embers(out, x, y - 4, t, heavy ? 3 : 2, 9 + i, 6, 0.9);
    }
    if (s.phaseIndex >= 1) {
      const stroke = mod(Math.floor(t / V8_CS3_TICKS_PER_DRIVE_FRAME), 4) === 0;
      for (const [i, [x, y]] of CYLINDERS.entries()) {
        if (stroke || (Math.floor(t / 40) + i) % 3 === 0) {
          puffs(out, 'steam', 6, x + (x < 0 ? -6 : 6), y + 8, t, 2, 4, 9 + i, 'over', 0.7, 0.35, x < 0 ? -0.25 : 0.25);
        }
      }
    }
    // Rail sparks under the wheels while sliding across tracks — plus dramatic brake-spark/fire/soot showers when reversing!
    if (Math.abs(vx) > 0.2) {
      const cyc = Math.floor(t / 3);
      for (const side of [-1, 1] as const) {
        if (h01(cyc * 3 + side + 7) < 0.8) {
          pushSprite(
            out,
            `spark_${mod(cyc + side, 3)}`,
            side * V8_CS3_WHEEL_X + (vx > 0 ? -4 : 4),
            -36 + h01(cyc + side * 5) * 60,
            'top',
          );
        }
      }
    }
    if (reversing) {
      const cyc = Math.floor(t / 2);
      for (const side of [-1, 1] as const) {
        const bx = side * V8_CS3_WHEEL_X;
        for (let k = 0; k < 2; k++) {
          const sy = (k === 0 ? -26 : 24) + (h01(cyc * 7 + side * 3 + k * 19) - 0.5) * 18;
          pushSprite(out, `spark_${mod(cyc + k + (side > 0 ? 1 : 0), 3)}`, bx + side * 4, sy, 'top', {
            alpha: 0.95,
            tint: BRAKE_FLARE_TINT,
          });
        }
        pushSprite(out, `fire_${(Math.floor(t / 3) + (side > 0 ? 2 : 0)) & 3}`, bx + side * 3, 28, 'over', {
          alpha: 0.78,
        });
        pushSprite(out, 'glow_amber', bx + side * 3, 24, 'over', {
          alpha: 0.42 + 0.16 * pulse,
          additive: true,
        });
        puffs(out, 'soot', 6, bx + side * 5, 18, t, 2, 6, 230 + (side > 0 ? 1 : 0), 'top', 0.78, 0.28, side * 0.2);
      }
    }
  }

  // ── Defeat: fires across the engine, secondary blasts, black columns; the burst wreck keeps burning as it fades
  if (dead && fade > 0) {
    const spots: readonly (readonly [number, number])[] = !hulk
      ? [[-30, -50], [24, -20], [-4, 40], [-36, 30], [34, 50], [-40, -10], [10, -62], [40, -52]]
      : [[2, 44], [-24, -54], [28, -58], [-30, 24], [36, 30]];
    for (let i = 0; i < spots.length; i++) {
      const [x, y] = spots[i]!;
      fire(out, x, y, t, 90 + i, i % 2 === 0, 'top', fade);
      if (i % 2 === 0) puffs(out, 'bigsoot', 6, x + 4, y - 10, t, 2, 7, 100 + i, 'top', 0.9 * fade, -0.3, 0.18);
    }
    if (hulk) puffs(out, 'steam', 6, 4, 38, t, 3, 5, 120, 'top', 0.75 * fade, -0.45, 0.1); // the burst boiler vents
    embers(out, 0, 30, t, 6, 130, 60, fade);
    if (!hulk) {
      const cyc = Math.floor(t / 6);
      if (h01(cyc + 77) < 0.7) {
        pushSprite(
          out,
          `spark_${mod(Math.floor(t / 3), 3)}`,
          (h01(cyc * 9) - 0.5) * 130,
          (h01(cyc * 11) - 0.5) * 170,
          'top',
          { alpha: fade },
        );
      }
    }
  }
}

// ── Install: v0.8 foundry war-engine data ──────────────────────────────────────────────────────────────────────────

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** Install the v0.8 foundry war-engine art fields onto `spec` (idempotent). */
export function installCoreS3V8Art(spec: BossVisualSpec): void {
  const s = spec as Mutable<BossVisualSpec> & { __k3?: true };
  if (s.__k3) return;
  s.animatedLayers = V8_ANIMATED;
  s.scarLayers = V8_SCARS;
  s.cores = v8Cores(spec.cores);
  s.shadowParts = V8_SHADOWS;
  s.chainBlastPoints = V8_BLASTS;
  s.overlay = v8CoreS3Overlay;
  s.hulkWhole = true;
  s.overlayDrawsShutteredParts = true;
  Object.defineProperty(s, '__k3', { enumerable: false, configurable: true, value: true });
}
