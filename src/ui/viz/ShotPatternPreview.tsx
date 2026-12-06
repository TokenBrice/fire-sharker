// Fire Sharker v0.2 — live weapon firing-pattern preview (integer-scaled Canvas2D, 90×120 logical px).
//
// Draws the player silhouette, live projectiles from the real emitter tables (cyan chevron fan,
// multi-plume Shark Fire with its 250 px sear line, continuous emerald beam column), a dummy target
// row with hit sparks, a right-edge REACH ruler and an optional grey compare ghost.
//
// • Auto-pauses while `document.hidden` · static long-exposure still under `prefers-reduced-motion`.
// • `autoMorph`: while `active` (focused / hovered) the pattern climbs Lv 1 → Lv 4 after 500 ms.
// • `showLevelPills`: pointer-only `[LV 1..4]` toggles (tabIndex −1, outside spatial nav).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { EvolutionId, WeaponId } from '@content/types';
import { STRINGS_EN } from '@content/strings.en';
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
  /** Climb to Lv 4 while active (500 ms delay, then one level every 650 ms). */
  readonly autoMorph?: boolean;
  readonly showLevelPills?: boolean;
  readonly onLevelChange?: (level: PreviewLevel) => void;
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
  wpn_seeker: '#b8f03f',
  wpn_rail: '#3c8cf0',
};

const canAnimateCanvas = (): boolean => typeof navigator === 'undefined' || !/jsdom/i.test(navigator.userAgent);

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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

function drawTargets(ctx: CanvasRenderingContext2D, sim: PatternSim): void {
  const r = L(PREVIEW_TARGET_R);
  for (const t of sim.targets) {
    const x = L(t.x);
    const y = L(t.y);
    ctx.fillStyle = t.flash > 0 ? '#ffffff' : t.burn > 0 ? '#c8400c' : '#3a4d61';
    ctx.fillRect(x - r, y - 1, r * 2 + 1, 3);
    ctx.fillRect(x - 1, y - r + 1, 3, r * 2 - 1);
    ctx.fillStyle = t.flash > 0 ? '#ffd25e' : '#6b8aa6';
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
      ctx.fillRect(x, y, 1, s.kind === 'beam' ? 12 : 1);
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

/** Long-exposure still: several ticks layered with rising opacity (reduced motion). */
function drawLongExposure(ctx: CanvasRenderingContext2D, ref: PatternRef, ghostRef: PatternRef | null): void {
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
  drawTargets(ctx, sim);
  drawSparks(ctx, sim);
  drawShip(ctx);
}

// ─────────────────────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────────────────────

export function ShotPatternPreview(p: ShotPatternPreviewProps) {
  const scale = p.scale ?? 2;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pinned, setPinned] = useState<PreviewLevel | null>(null);
  const [morph, setMorph] = useState<PreviewLevel | null>(null);
  const baseLevel = Math.max(1, Math.min(4, Math.floor(p.level))) as PreviewLevel;
  const level: PreviewLevel = pinned ?? morph ?? baseLevel;
  const evolutionId = p.evolutionId ?? null;
  const compare = p.compare ?? null;
  const compareKey = compare ? `${compare.weaponId}:${compare.level}:${compare.evolutionId ?? ''}` : '';

  // Auto-morph Lv → 4 while active.
  const morphing = p.autoMorph === true && p.active === true && pinned === null;
  useEffect(() => {
    if (!morphing) {
      setMorph(null);
      return;
    }
    let lv = baseLevel;
    let interval: ReturnType<typeof setInterval> | undefined;
    const delay = setTimeout(() => {
      interval = setInterval(() => {
        if (lv >= 4) {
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

    if (prefersReducedMotion()) {
      drawLongExposure(ctx, ref, ghostRef);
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
  }, [ref, ghostRef, scale]);

  const reach = useMemo(() => weaponReach(p.weaponId), [p.weaponId]);
  const topPct = (Math.max(0, PREVIEW_PLAYER_Y - reach.px) * 100) / (PREVIEW_H * PREVIEW_DIV);
  const name = STRINGS_EN.weapons[p.weaponId].name;

  return (
    <div
      className={cx('fs-spp', `is-${p.weaponId}`, p.active === true && 'is-active', p.className)}
      data-testid={p.testId}
      data-level={level}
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
      </div>
      {p.showLevelPills === true && (
        <div className="fs-spp-pills" role="group" aria-label="Preview weapon level">
          {PREVIEW_LEVELS.map((lv) => (
            <button
              key={lv}
              type="button"
              tabIndex={-1}
              className={cx('fs-spp-pill', lv === level && 'is-on')}
              aria-pressed={lv === level}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setPinned((cur) => (cur === lv ? null : lv));
              }}
            >
              LV {lv}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
