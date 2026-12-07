// Fire Sharker v0.4 — live 5-weapon 6-level firing-pattern preview (integer-scaled Canvas2D, 90×120 logical px).
//
// Draws the player silhouette, live projectiles from the real 6-tier emitter tables:
//   - wpn_spread : cyan chevron fan
//   - wpn_flame  : multi-plume Shark Fire with its 250 px sear line
//   - wpn_beam   : continuous emerald prism laser column
//   - wpn_seeker : straight volt-lime needles + curving homing seekers steering toward targets
//   - wpn_rail   : supersonic electric-cobalt sabots + escort darts + periodic glowing Hyper-Sabot Mach ring
//
// • Auto-pauses while `document.hidden` · static long-exposure still under `prefers-reduced-motion`.
// • `autoMorph`: while `active` (focused / hovered) the pattern climbs Lv 1 → Lv 6 after 500 ms.
// • `showLevelPills`: compact pointer-only `1..6` toggles (tabIndex −1, outside spatial nav).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EvolutionId, WeaponId } from '@content/types';
import { STRINGS_EN } from '@content/strings.en';
import { MAX_WEAPON_LEVEL } from '@sim/constants';
import {
  PREVIEW_DIV,
  PREVIEW_H,
  PREVIEW_LEVELS,
  PREVIEW_PLAYER_X,
  PREVIEW_PLAYER_Y,
  PREVIEW_TARGET_R,
  PREVIEW_W,
  PatternSim,
  SPARK_LIFE,
  weaponReach,
  type PreviewLevel,
} from './patternModel';
import { cx } from '../kit';

export interface PatternRef {
  readonly weaponId: WeaponId;
  readonly level: number;
  readonly evolutionId?: EvolutionId | null;
}

export interface ShotPatternPreviewProps {
  readonly weaponId: WeaponId;
  readonly level: number;
  readonly evolutionId?: EvolutionId | null;
  /** Grey ghost of another weapon / evolution / level for side-by-side comparison. */
  readonly compare?: PatternRef | null;
  /** Card is focused / hovered (drives `autoMorph`). */
  readonly active?: boolean;
  /** Climb to Lv 6 while active (500 ms delay, then one level every 650 ms). */
  readonly autoMorph?: boolean;
  readonly showLevelPills?: boolean;
  /** Controlled pinned level (`null` = auto-morph, `1..6` = pinned). When omitted, managed internally. */
  readonly pinnedLevel?: PreviewLevel | null | undefined;
  readonly onPinnedLevelChange?: (level: PreviewLevel | null) => void;
  readonly onLevelChange?: (level: PreviewLevel) => void;
  /** In-game Reduced Flash setting: switches to static long-exposure without hit flashes or rAF strobes. */
  readonly reducedFlash?: boolean;
  /** Optional inline cue displayed on the focused preview card (e.g. `Q/E · LB/RB: AUTO`). */
  readonly levelCue?: string | null;
  /** Integer CSS scale of the 90×120 logical canvas (default 2 → 180×240). */
  readonly scale?: 1 | 2 | 3;
  readonly className?: string;
  readonly testId?: string;
}

const MORPH_DELAY_MS = 500;
const MORPH_STEP_MS = 650;
const PREWARM_TICKS = 72;

const HUE: Readonly<Record<WeaponId, string>> = {
  wpn_spread: '#3fd6f0',
  wpn_flame: '#f5b324',
  wpn_beam: '#2ee58d',
  wpn_seeker: '#b8ef3a',
  wpn_rail: '#4294ff',
};

const canAnimateCanvas = (): boolean => typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent);

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Pure static-preview predicate: true when either in-game `reducedFlash` or OS reduced-motion is enabled. */
export function shouldRenderStaticPreview(reducedFlash?: boolean, osReducedMotion = prefersReducedMotion()): boolean {
  return Boolean(reducedFlash) || osReducedMotion;
}

const L = (v: number): number => Math.round(v / PREVIEW_DIV);

function makeSim(ref: PatternRef): PatternSim {
  return new PatternSim({ weaponId: ref.weaponId, level: ref.level, evolutionId: ref.evolutionId ?? null }).advance(PREWARM_TICKS);
}

// ─────────────────────────────────────────────────────────────────────────────
// Drawing (logical 90×120 space; the context is integer-scaled)
// ─────────────────────────────────────────────────────────────────────────────

function drawBackdrop(ctx: CanvasRenderingContext2D, sim: PatternSim): void {
  ctx.fillStyle = '#05090e';
  ctx.fillRect(0, 0, PREVIEW_W, PREVIEW_H);
  ctx.fillStyle = '#0c1620';
  for (let x = 5; x < PREVIEW_W; x += 10) ctx.fillRect(x, 0, 1, PREVIEW_H);
  for (let y = 0; y < PREVIEW_H; y += 10) ctx.fillRect(0, y, PREVIEW_W, 1);

  // Out-of-reach dead zone (Shark Fire): crisp hatch above the sear line.
  const reachTop = L(PREVIEW_PLAYER_Y - sim.reach.px);
  if (reachTop > 0) {
    ctx.fillStyle = 'rgba(224, 60, 60, 0.07)';
    ctx.fillRect(0, 0, PREVIEW_W - 5, reachTop);
    ctx.fillStyle = 'rgba(224, 60, 60, 0.16)';
    for (let y = 0; y < reachTop; y++) {
      for (let x = (6 - (y % 6)) % 6; x < PREVIEW_W - 5; x += 6) ctx.fillRect(x, y, 1, 1);
    }
  }
}

function drawTargets(ctx: CanvasRenderingContext2D, sim: PatternSim, suppressFlash = false): void {
  const r = L(PREVIEW_TARGET_R);
  for (const t of sim.targets) {
    const x = L(t.x);
    const y = L(t.y);
    const flash = !suppressFlash && t.flash > 0;
    ctx.fillStyle = flash ? '#ffffff' : t.burn > 0 ? '#c8400c' : '#3a4d61';
    ctx.fillRect(x - r, y - 1, r * 2 + 1, 3);
    ctx.fillRect(x - 1, y - r + 1, 3, r * 2 - 1);
    ctx.fillStyle = flash ? '#ffd25e' : '#6b8aa6';
    ctx.fillRect(x, y, 1, 1);
  }
}

function drawShots(ctx: CanvasRenderingContext2D, sim: PatternSim, ghost: boolean): void {
  const hue = HUE[sim.weaponId];
  for (const s of sim.shots) {
    const x = L(s.x);
    const y = L(s.y);
    if (ghost) {
      ctx.fillStyle = 'rgba(135, 150, 168, 0.45)';
      ctx.fillRect(x, y, 1, s.kind === 'beam' || s.kind === 'rail' || s.kind === 'rail_hyper' ? 10 : 1);
      continue;
    }
    switch (s.kind) {
      case 'spread': {
        const heavy = s.lane === 0;
        ctx.fillStyle = hue;
        ctx.fillRect(x - 1, y + 1, 1, 1);
        ctx.fillRect(x + 1, y + 1, 1, 1);
        if (heavy) {
          ctx.fillRect(x - 2, y + 2, 1, 1);
          ctx.fillRect(x + 2, y + 2, 1, 1);
        }
        ctx.fillStyle = '#e6fbff';
        ctx.fillRect(x, y, 1, heavy ? 2 : 1);
        break;
      }
      case 'flame': {
        const t = s.age / Math.max(1, s.maxAge);
        const size = Math.max(1, Math.round(L(s.radius) + t * 2.2));
        ctx.fillStyle = t < 0.25 ? '#fff3c4' : t < 0.5 ? '#ffd25e' : t < 0.78 ? '#f5a312' : '#c8400c';
        ctx.fillRect(x - (size >> 1), y - (size >> 1), size, size);
        if (t < 0.5) {
          ctx.fillStyle = '#fffbe8';
          ctx.fillRect(x, y, 1, 1);
        }
        break;
      }
      case 'beam': {
        const w = Math.max(1, Math.round((s.radius * 2) / PREVIEW_DIV / 2));
        ctx.fillStyle = '#0a5a2a';
        ctx.fillRect(x - w, y, w * 2 + 1, 13);
        ctx.fillStyle = hue;
        ctx.fillRect(x - w + 1, y, Math.max(1, w * 2 - 1), 13);
        ctx.fillStyle = '#e8fff0';
        ctx.fillRect(x, y, 1, 13);
        break;
      }
      case 'seeker_needle': {
        ctx.fillStyle = '#6da61c';
        ctx.fillRect(x, y + 2, 1, 3);
        ctx.fillStyle = hue;
        ctx.fillRect(x, y, 1, 2);
        ctx.fillStyle = '#f2ffd4';
        ctx.fillRect(x, y, 1, 1);
        break;
      }
      case 'seeker_homing': {
        const tx = L(s.x - s.vx * 0.85);
        const ty = L(s.y - s.vy * 0.85);
        const tx2 = L(s.x - s.vx * 1.6);
        const ty2 = L(s.y - s.vy * 1.6);
        ctx.fillStyle = 'rgba(184, 239, 58, 0.35)';
        ctx.fillRect(tx2, ty2, 1, 1);
        ctx.fillStyle = 'rgba(184, 239, 58, 0.7)';
        ctx.fillRect(tx, ty, 1, 1);
        ctx.fillStyle = hue;
        ctx.fillRect(x - 1, y, 3, 1);
        ctx.fillRect(x, y - 1, 1, 3);
        ctx.fillStyle = '#f6ffe0';
        ctx.fillRect(x, y, 1, 1);
        break;
      }
      case 'rail': {
        const isCenter = s.lane === 0;
        ctx.fillStyle = 'rgba(66, 148, 255, 0.4)';
        ctx.fillRect(x, y + 4, 1, isCenter ? 8 : 5);
        ctx.fillStyle = hue;
        ctx.fillRect(x - (isCenter ? 1 : 0), y, isCenter ? 3 : 1, isCenter ? 5 : 4);
        ctx.fillStyle = '#e6f4ff';
        ctx.fillRect(x, y, 1, isCenter ? 4 : 2);
        break;
      }
      case 'rail_hyper': {
        // Supercharged 4th-shot Hyper-Sabot + glowing Mach shock collar
        ctx.fillStyle = 'rgba(66, 148, 255, 0.45)';
        ctx.fillRect(x - 1, y + 5, 3, 10);
        ctx.fillStyle = '#4294ff';
        ctx.fillRect(x - 1, y - 1, 3, 7);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y - 2, 1, 7);
        // Trailing Mach ring around the sabot nose
        ctx.fillStyle = '#9dd0ff';
        ctx.fillRect(x - 3, y + 2, 7, 1);
        ctx.fillRect(x - 2, y + 1, 1, 3);
        ctx.fillRect(x + 2, y + 1, 1, 3);
        break;
      }
      case 'shrapnel':
        ctx.fillStyle = '#e6fbff';
        ctx.fillRect(x, y, 1, 1);
        break;
    }
  }
}

function drawSparks(ctx: CanvasRenderingContext2D, sim: PatternSim): void {
  for (const sp of sim.sparks) {
    const k = 1 - sp.age / SPARK_LIFE;
    const x = L(sp.x);
    const y = L(sp.y);
    switch (sp.kind) {
      case 'hit':
        ctx.fillStyle = k > 0.5 ? '#ffffff' : HUE[sim.weaponId];
        ctx.fillRect(x - 1, y, 3, 1);
        ctx.fillRect(x, y - 1, 1, 3);
        break;
      case 'splash': {
        const r = 2 + Math.round((1 - k) * 4);
        ctx.fillStyle = 'rgba(63, 214, 240, 0.6)';
        ctx.fillRect(x - r, y, 1, 1);
        ctx.fillRect(x + r, y, 1, 1);
        ctx.fillRect(x, y - r, 1, 1);
        ctx.fillRect(x, y + r, 1, 1);
        break;
      }
      case 'mach_ring': {
        const rx = 2 + Math.round((1 - k) * 6);
        const ry = Math.max(1, Math.round(rx * 0.45));
        ctx.fillStyle = k > 0.45 ? '#d8efff' : '#4294ff';
        ctx.fillRect(x - rx, y - ry, rx * 2 + 1, 1);
        ctx.fillRect(x - rx, y + ry, rx * 2 + 1, 1);
        ctx.fillRect(x - rx, y - ry, 1, ry * 2 + 1);
        ctx.fillRect(x + rx, y - ry, 1, ry * 2 + 1);
        break;
      }
      case 'arc': {
        const x2 = L(sp.x2);
        ctx.fillStyle = '#b8f6ff';
        const lo = Math.min(x, x2);
        const hi = Math.max(x, x2);
        for (let px = lo; px <= hi; px++) ctx.fillRect(px, y + ((px & 2) === 0 ? 0 : -1), 1, 1);
        break;
      }
      case 'burn':
        break;
    }
  }
}

function drawShip(ctx: CanvasRenderingContext2D): void {
  const x = L(PREVIEW_PLAYER_X);
  const y = L(PREVIEW_PLAYER_Y);
  ctx.fillStyle = '#c9d6e3';
  ctx.fillRect(x, y - 3, 1, 7); // fuselage
  ctx.fillRect(x - 1, y - 1, 3, 4);
  ctx.fillRect(x - 3, y + 1, 7, 2); // wings
  ctx.fillRect(x - 2, y + 4, 5, 1); // tail
  ctx.fillStyle = '#e03c3c';
  ctx.fillRect(x, y - 1, 1, 2); // canopy
}

function drawRuler(ctx: CanvasRenderingContext2D, sim: PatternSim): void {
  const hue = HUE[sim.weaponId];
  const x = PREVIEW_W - 3;
  const bottom = L(PREVIEW_PLAYER_Y);
  const top = Math.max(0, L(PREVIEW_PLAYER_Y - sim.reach.px));
  ctx.fillStyle = '#1a2431';
  ctx.fillRect(x - 1, 0, 4, PREVIEW_H);
  ctx.fillStyle = hue;
  ctx.fillRect(x, top, 2, bottom - top + 1);
  // 10% ticks of the full 360 px playfield height
  ctx.fillStyle = '#05090e';
  for (let i = 1; i < 10; i++) {
    const ty = PREVIEW_H - Math.round((PREVIEW_H * i) / 10);
    if (ty > top && ty < bottom) ctx.fillRect(x, ty, 2, 1);
  }
  // Reach cap bracket + sear line across the field
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x - 2, top, 5, 1);
  if (top > 0) {
    ctx.fillStyle = hue;
    for (let px = 0; px < PREVIEW_W - 5; px += 3) ctx.fillRect(px, top, 2, 1);
  }
}

function drawFrame(ctx: CanvasRenderingContext2D, sim: PatternSim, ghost: PatternSim | null, alpha = 1): void {
  if (alpha >= 1) {
    drawBackdrop(ctx, sim);
    drawRuler(ctx, sim);
  }
  ctx.globalAlpha = alpha;
  if (ghost) drawShots(ctx, ghost, true);
  drawTargets(ctx, sim);
  drawShots(ctx, sim, false);
  drawSparks(ctx, sim);
  ctx.globalAlpha = 1;
  if (alpha >= 1) drawShip(ctx);
}

/** Long-exposure still: several ticks layered with rising opacity (reduced motion / reduced flash). */
function drawLongExposure(ctx: CanvasRenderingContext2D, ref: PatternRef, ghostRef: PatternRef | null, suppressFlash = false): void {
  const sim = makeSim(ref);
  const ghost = ghostRef ? makeSim(ghostRef) : null;
  drawBackdrop(ctx, sim);
  drawRuler(ctx, sim);
  const exposures = 5;
  for (let i = 0; i < exposures; i++) {
    sim.advance(4);
    ghost?.advance(4);
    ctx.globalAlpha = 0.3 + (0.7 * (i + 1)) / exposures;
    if (ghost) drawShots(ctx, ghost, true);
    drawShots(ctx, sim, false);
  }
  ctx.globalAlpha = 1;
  drawTargets(ctx, sim, suppressFlash);
  if (!suppressFlash) drawSparks(ctx, sim);
  drawShip(ctx);
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

export function ShotPatternPreview(p: ShotPatternPreviewProps) {
  const scale = p.scale ?? 2;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [internalPinned, setInternalPinned] = useState<PreviewLevel | null>(null);
  const pinned = p.pinnedLevel !== undefined ? p.pinnedLevel : internalPinned;
  const setPinnedLevel = (next: PreviewLevel | null): void => {
    if (p.pinnedLevel === undefined) setInternalPinned(next);
    p.onPinnedLevelChange?.(next);
  };
  const [morph, setMorph] = useState<PreviewLevel | null>(null);
  const baseLevel = Math.max(1, Math.min(MAX_WEAPON_LEVEL, Math.floor(p.level))) as PreviewLevel;
  const level: PreviewLevel = pinned ?? morph ?? baseLevel;
  const evolutionId = p.evolutionId ?? null;
  const compare = p.compare ?? null;
  const compareKey = compare ? `${compare.weaponId}:${compare.level}:${compare.evolutionId ?? ''}` : '';
  const staticMode = shouldRenderStaticPreview(p.reducedFlash);

  // Auto-morph Lv → 6 while active (paused when pinned or static/reducedFlash).
  const morphing = p.autoMorph === true && p.active === true && pinned === null && !staticMode;
  useEffect(() => {
    if (!morphing) {
      setMorph(null);
      return;
    }
    let lv = baseLevel;
    let interval: ReturnType<typeof setInterval> | undefined;
    const delay = setTimeout(() => {
      interval = setInterval(() => {
        if (lv >= MAX_WEAPON_LEVEL) {
          if (interval !== undefined) clearInterval(interval);
          return;
        }
        lv = (lv + 1) as PreviewLevel;
        setMorph(lv);
      }, MORPH_STEP_MS);
    }, MORPH_DELAY_MS);
    return () => {
      clearTimeout(delay);
      if (interval !== undefined) clearInterval(interval);
    };
  }, [morphing, baseLevel]);

  const onLevelChange = p.onLevelChange;
  useEffect(() => {
    onLevelChange?.(level);
  }, [level, onLevelChange]);

  const ref = useMemo<PatternRef>(() => ({ weaponId: p.weaponId, level, evolutionId }), [p.weaponId, level, evolutionId]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- compareKey captures `compare` structurally
  const ghostRef = useMemo<PatternRef | null>(() => compare, [compareKey]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canAnimateCanvas()) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.imageSmoothingEnabled = false;

    if (staticMode) {
      drawLongExposure(ctx, ref, ghostRef, Boolean(p.reducedFlash));
      return;
    }

    const sim = makeSim(ref);
    const ghost = ghostRef ? makeSim(ghostRef) : null;
    drawFrame(ctx, sim, ghost);
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const tickMs = 1000 / 60;
    const frame = (now: number): void => {
      raf = requestAnimationFrame(frame);
      if (typeof document !== 'undefined' && document.hidden) {
        last = now;
        return;
      }
      acc += Math.min(100, now - last);
      last = now;
      let steps = 0;
      while (acc >= tickMs && steps < 4) {
        sim.step();
        ghost?.step();
        acc -= tickMs;
        steps++;
      }
      if (steps > 0) drawFrame(ctx, sim, ghost);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [ref, ghostRef, scale, staticMode, p.reducedFlash]);

  const reach = useMemo(() => weaponReach(p.weaponId), [p.weaponId]);
  const topPct = (Math.max(0, PREVIEW_PLAYER_Y - reach.px) * 100) / (PREVIEW_H * PREVIEW_DIV);
  const name = STRINGS_EN.weapons[p.weaponId].name;

  return (
    <div
      className={cx('fs-spp', `is-${p.weaponId}`, p.active === true && 'is-active', p.className)}
      data-testid={p.testId}
      data-level={level}
      data-pinned={pinned === null ? 'auto' : String(pinned)}
      data-static={staticMode ? 'true' : 'false'}
      data-reach={reach.pct}
      style={{ ['--spp-w' as string]: `${PREVIEW_W * scale}px`, ['--spp-h' as string]: `${PREVIEW_H * scale}px` }}
    >
      <div className="fs-spp-view">
        <canvas
          ref={canvasRef}
          className="fs-pixel"
          width={PREVIEW_W * scale}
          height={PREVIEW_H * scale}
          role="img"
          aria-label={`${name} level ${level} firing pattern, reach ${reach.pct}% of the screen`}
        />
        <span className="fs-spp-reach" style={{ top: `${topPct}%` }} aria-hidden="true">
          REACH {reach.pct}%
        </span>
        <span className="fs-spp-lv" aria-hidden="true">
          LV {level}
        </span>
        {p.levelCue != null && p.levelCue.length > 0 && (
          <span className="fs-spp-cue" data-testid={p.testId ? `${p.testId}-cue` : undefined}>
            {p.levelCue}
          </span>
        )}
      </div>
      {p.showLevelPills === true && (
        <div className="fs-spp-pills" role="group" aria-label={`${name} preview weapon level`}>
          {PREVIEW_LEVELS.map((lv) => {
            const isPinnedHere = pinned === lv;
            return (
              <button
                key={lv}
                type="button"
                tabIndex={-1}
                className={cx('fs-spp-pill', lv === level && 'is-on', isPinnedHere && 'is-pinned')}
                aria-pressed={lv === level}
                aria-label={`Preview ${name} level ${lv}${isPinnedHere ? ' (pinned, activate to return to auto)' : ''}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  setPinnedLevel(pinned === lv ? null : lv);
                }}
              >
                {lv}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
