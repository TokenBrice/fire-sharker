import { GraphicsPath, type Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { FX_SCALE as F } from '@sim/constants';
import { getColorMatrixForMode, type ColorBlindMode } from '@render/filters';
import {
  drawStageHazard,
  drawSubmergedRippleCue,
  FRIENDLY_HAZARD_PALETTE as FRIENDLY,
  isFriendlyStageHazard,
  STAGE_HAZARD_PALETTE as STAGE,
  type V8HazardZoneRead,
} from '@render/hazardCues';
import {
  applyColorMatrix,
  COLOR_BLIND_MODES,
  CVD_SIMULATION,
  ENEMY_BULLET,
  hexToRgb,
  isInForbiddenBulletBand,
  PLAYFIELD_H,
  RENDER_SCALE as S,
} from '@render/palette';
import { applyChromaGateRgb } from '@render/shaders/chromaGate';

// columnHazard centres the box on the playfield and gives it a full screen *half* height.
const column: V8HazardZoneRead = {
  active: true, uid: 7, kind: 'lightning_column', shape: 'rect', ownerUid: -1,
  x: 135 * F, y: PLAYFIELD_H * F / 2, halfWFx: 12 * F, halfHFx: PLAYFIELD_H * F, radiusFx: 12 * F,
  remainingTicks: 15, maxTicks: 15, tickInterval: 1, telegraphTicks: 0,
};

interface Paint {
  color: number;
  alpha: number;
}

function record(h: V8HazardZoneRead, reducedFlash = false) {
  const draws: (Paint & { action: 'fill' | 'stroke'; path: GraphicsPath })[] = [];
  let path = new GraphicsPath();
  const g = {
    path(p: GraphicsPath) { path = p.clone(); return this; },
    rect(x: number, y: number, w: number, height: number) { path = new GraphicsPath().rect(x, y, w, height); return this; },
    circle(x: number, y: number, r: number) { path = new GraphicsPath().circle(x, y, r); return this; },
    moveTo(x: number, y: number) { path = new GraphicsPath().moveTo(x, y); return this; },
    lineTo(x: number, y: number) { path.lineTo(x, y); return this; },
    stroke(style: Paint) { draws.push({ action: 'stroke', path, ...style }); return this; },
    fill(style: Paint) { draws.push({ action: 'fill', path, ...style }); return this; },
  };
  drawStageHazard(g as unknown as Graphics, h, h.maxTicks - h.remainingTicks + 1, 0.5, false, reducedFlash);
  return draws;
}

function verticalDashXs({ instructions }: GraphicsPath): Set<number> {
  const xs = new Set<number>();
  for (const [i, start] of instructions.entries()) {
    const end = instructions[i + 1];
    if (start.action === 'moveTo' && end?.action === 'lineTo' && start.data[0] === end.data[0]) {
      xs.add(start.data[0]);
    }
  }
  return xs;
}

describe('stage columns (D-090)', () => {
  for (const kind of ['slag_jet', 'lightning_column']) {
    it(`recognises player-triggered ${kind} without masking positive contact damage`, () => {
      const zone = { ...column, kind };
      expect(isFriendlyStageHazard({ ...zone, pilot: -1, damageSub: 150 })).toBe(false);
      expect(isFriendlyStageHazard({ ...zone, pilot: 0, damageSub: 0 })).toBe(true);
      expect(isFriendlyStageHazard({ ...zone, pilot: 1, damageSub: 0 })).toBe(true);
      expect(isFriendlyStageHazard({ ...zone, pilot: 0, damageSub: 150 })).toBe(false);
      expect(isFriendlyStageHazard({ ...zone, pilot: 0 })).toBe(true);
      expect(isFriendlyStageHazard({ ...zone, damageSub: 0 })).toBe(true);
      expect(isFriendlyStageHazard(zone)).toBe(false);
    });

    it(`uses teal double dashes only for friendly ${kind}, during warning and live ticks`, () => {
      const hw = kind === 'slag_jet' ? 48 : 10;
      for (const telegraphTicks of [1, 0]) {
        const zone = { ...column, kind, halfWFx: hw * F, telegraphTicks };
        const friendly = record({ ...zone, pilot: 0, damageSub: 0 });
        const lethal = record({ ...zone, pilot: -1, damageSub: 150 });
        for (const { color } of friendly) expect(Object.values(FRIENDLY)).toContain(color);
        for (const { color } of lethal) expect(Object.values(FRIENDLY)).not.toContain(color);
        const edge = friendly.find(d => d.color === FRIENDLY.edge && verticalDashXs(d.path).size === 4);
        expect(edge?.alpha).toBeGreaterThan(0.9);
        const expected = [135 - hw, 135 + hw, 135 - hw + 3, 135 + hw - 3].map(x => x * S);
        expect(verticalDashXs(edge!.path)).toEqual(new Set(expected));
        expect(lethal.some(d => verticalDashXs(d.path).size === 4)).toBe(false);
      }
    });
  }

  it('does not classify unrelated zero-damage hazards as friendly columns', () => {
    expect(isFriendlyStageHazard({ ...column, kind: 'trench_wall', damageSub: 0 })).toBe(false);
  });

  it('clamps S7 slag_jet to [0, PLAYFIELD_H * S] with stronger warning floor and dark keylines', () => {
    const warnDraws = record({ ...column, kind: 'slag_jet', pilot: -1, damageSub: 150, telegraphTicks: 20 });
    const warnFloor = warnDraws.find((d) => d.action === 'fill' && d.color === STAGE.slagDark)!;
    expect(warnFloor.alpha).toBeGreaterThanOrEqual(0.34);
    const [, wy, , wh] = warnFloor.path.instructions[0]!.data;
    expect(wy).toBe(0);
    expect(wh).toBe(PLAYFIELD_H * S);

    const liveDraws = record({ ...column, kind: 'slag_jet', pilot: -1, damageSub: 150, telegraphTicks: 0 });
    const liveBody = liveDraws.find((d) => d.action === 'fill' && d.color === STAGE.slagBase)!;
    const [, ly, , lh] = liveBody.path.instructions[0]!.data;
    expect(ly).toBe(0);
    expect(lh).toBe(PLAYFIELD_H * S);
  });

  it('adds dark ink keyline + bright rim chevrons to S8 vortex_field, lethal chevrons inside S10 trench_wall, and broken crust cues to lava burrowers', () => {
    const vortexDraws = record({
      ...column,
      kind: 'vortex_field',
      shape: 'circle',
      radiusFx: 36 * F,
      halfWFx: 0,
      halfHFx: 0,
      telegraphTicks: 0,
    });
    expect(vortexDraws.some((d) => d.action === 'stroke' && d.color === STAGE.lightningOutline)).toBe(true);
    expect(vortexDraws.some((d) => d.action === 'stroke' && d.color === STAGE.vortexRim && d.alpha >= 0.8)).toBe(true);

    const wallDraws = record({
      ...column,
      kind: 'trench_wall',
      x: 20 * F,
      halfWFx: 20 * F,
      halfHFx: 180 * F,
      telegraphTicks: 0,
    });
    const chevStroke = wallDraws.find((d) => d.action === 'stroke' && d.color === STAGE.wallHazardYellow);
    expect(chevStroke).toBeDefined();
    // Every chevron vertex stays strictly inside the wall's [0, 40 * S] hitbox X extent
    for (const instr of chevStroke!.path.instructions) {
      if (instr.action === 'moveTo' || instr.action === 'lineTo') {
        expect(instr.data[0]).toBeGreaterThanOrEqual(0);
        expect(instr.data[0]).toBeLessThanOrEqual(40 * S);
      }
    }

    const lavaDraws: (Paint & { action: 'fill' | 'stroke' })[] = [];
    const lg = {
      path() { return this; },
      rect() { return this; },
      circle() { return this; },
      moveTo() { return this; },
      lineTo() { return this; },
      stroke(style: Paint) { lavaDraws.push({ action: 'stroke', ...style }); return this; },
      fill(style: Paint) { lavaDraws.push({ action: 'fill', ...style }); return this; },
    };
    drawSubmergedRippleCue(lg as unknown as Graphics, 135, 180, 14, 'warning', 'lava', 12, false);
    expect(lavaDraws.some((d) => d.action === 'stroke' && d.color === STAGE.slagDark)).toBe(true);
    expect(lavaDraws.some((d) => d.action === 'stroke' && d.color === STAGE.slagHot)).toBe(true);
  });

  it.each([false, true])('keeps the 24 px S8 contact box visible and splash on screen (reducedFlash=%s)', reduced => {
    const expectedBox = [123 * S, -PLAYFIELD_H * S / 2, 24 * S, 2 * PLAYFIELD_H * S];
    for (const remainingTicks of [15, 1]) {
      const draws = record({ ...column, pilot: -1, damageSub: 150, remainingTicks }, reduced);
      const box = draws.filter(d => d.path.instructions[0]?.action === 'rect' && d.color === STAGE.lightningOuter);
      expect(box.map(d => d.action)).toEqual(['fill', 'stroke']);
      for (const d of box) expect(d.path.instructions[0]!.data.slice(0, 4)).toEqual(expectedBox);
      expect(box[0]!.alpha).toBeGreaterThanOrEqual(reduced ? 0.14 : 0.22);
      expect(box[1]!.alpha).toBeGreaterThan(0.9);
      const arcs = draws.flatMap(d => d.path.instructions.filter(i => i.action === 'arc'));
      expect(arcs).toHaveLength(2);
      for (const { data: [, y, radius] } of arcs) {
        expect(y - radius).toBeGreaterThan(0);
        expect(y).toBeLessThan(PLAYFIELD_H * S);
      }
    }
  });
});

// Match bulletContrast.test.ts — L5 is filtered before Machado simulation, L6 bullets bypass the filter.
type Rgb = readonly [number, number, number];
const lin = (c: number) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
function oklab([r, g, b]: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s),
    100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s),
    100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s),
  ];
}

function displayed(hex: number, mode: ColorBlindMode): Rgb {
  const rgb = hexToRgb(hex);
  const matrix = getColorMatrixForMode(mode);
  if (!matrix) return rgb;
  const [r, g, b] = applyColorMatrix(matrix, ...rgb);
  return [r, g, b];
}

function perceive([r, g, b]: Rgb, mode: ColorBlindMode): Rgb {
  const v: Rgb = [lin(r), lin(g), lin(b)];
  if (mode === 'off' || mode === 'high_contrast') return oklab(v);
  const m = CVD_SIMULATION[mode];
  const channel = (i: number) => Math.min(1, Math.max(0, m[i]! * v[0] + m[i + 1]! * v[1] + m[i + 2]! * v[2]));
  return oklab([channel(0), channel(3), channel(6)]);
}

const deltaE = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('friendly hazard contrast', () => {
  for (const mode of ['off', ...COLOR_BLIND_MODES, 'high_contrast'] as const) {
    it(`clears the chroma gate and separates friendly cues from bullets and lethal edges (${mode})`, () => {
      for (const [name, hex] of Object.entries(FRIENDLY)) {
        const rgb = displayed(hex, mode);
        expect(isInForbiddenBulletBand(...rgb), name).toBe(false);
        const unit = rgb.map(c => c / 255);
        expect(applyChromaGateRgb(unit[0]!, unit[1]!, unit[2]!), name).toEqual(unit);
        for (const bullet of [ENEMY_BULLET.body, ENEMY_BULLET.outerGlow]) {
          expect(deltaE(perceive(rgb, mode), perceive(hexToRgb(bullet), mode)), name).toBeGreaterThanOrEqual(12);
        }
      }
      const edge = perceive(displayed(FRIENDLY.edge, mode), mode);
      for (const lethal of [STAGE.slagWarning, STAGE.lightningOuter]) {
        expect(deltaE(edge, perceive(displayed(lethal, mode), mode))).toBeGreaterThanOrEqual(12);
      }
    });
  }
});
