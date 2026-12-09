// Boss-only code-painted frames for `boss_s4_twin_leviathan` (v0.8 k4): long cast ground shadows (projected from the
// meshes along the key light), sand plumes thrown off the tracks, and the shared boss FX set (smoke, soot, fire,
// glows, lamps, sparks, debris, scorch) from the Stage 5 boss kit under this pack's own ids. Integer hash only.

import type { Mesh, V3 } from '../../mesh.ts';
import { CASTER, render, type Frame, type RenderSpec } from '../../render.ts';
import { fxFrames as c5FxFrames } from '../bossC5/fx.ts';
import { blank, hash, setPx } from './lib.ts';

/** Ground shadow length per model px of height (key light ~45° elevation, top-left): x and y. */
export const SHADOW_K = 0.8;

/**
 * Hard ground shadow of `mesh`: every vertex pushed down the light onto the ground (lower-right by SHADOW_K * z) and
 * rendered flat. Same anchor as `spec`, frame grown to the lower-right to hold the shadow. Drawn by the runtime as a
 * black silhouette in the shadow layer.
 */
export function shadowFrame(mesh: Mesh, spec: RenderSpec, grow = 40): Frame {
  const flat: Mesh = mesh.filter((t) => t.mat !== CASTER).map((t) => ({
    mat: 'dark_metal', bias: -3,
    p: t.p.map(([x, y, z]) => [x + z * SHADOW_K, y + z * SHADOW_K, 0.01]) as [V3, V3, V3],
  }));
  const f = render(flat, { w: spec.w + grow, h: spec.h + grow, ax: spec.ax, ay: spec.ay, coverage: 8, oblique: 0 });
  // flatten to one tone (the runtime only uses the silhouette)
  for (let i = 0; i < f.w * f.h; i++) if (f.rgba[i * 4 + 3]) setPx(f, i % f.w, Math.floor(i / f.w), 'dark_metal', 0);
  return f;
}

// ── Sand plumes thrown back off the track sprockets ──────────────────────────────────────────────────────────────

export const PLUME = { w: 30, h: 40, ax: 15, ay: 4, frames: 6 } as const;
/**
 * Plume frame `k` (of 6): grit clumps streaming south off a track end, spreading and fading as they fall behind; bright
 * dust tones that read over the dark tarmac and stay lighter than the sand.
 */
export function plumeFrames(): Frame[] {
  const out: Frame[] = [];
  for (let k = 0; k < PLUME.frames; k++) {
    const f = blank(PLUME.w, PLUME.h);
    for (let j = 0; j < 16; j++) {
      const ph = (Math.floor(hash(j, 0, 11) * 36) + k * 6) % 36; // 0..35 px down the plume
      const spread = (hash(j, 1, 12) - 0.5) * (4 + ph * 0.55);
      const cx = PLUME.ax + spread, cy = PLUME.ay + ph;
      const fade = ph / 36;
      const r = 3.1 - fade * 1.9;
      if (hash(j, 2, 13) < fade * 0.5) continue;
      for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        if (Math.hypot(x - cx, y - cy) > r || x < 0 || y < 0 || x >= f.w || y >= f.h) continue;
        const lit = (cx - x) + (cy - y) > r * 0.4;
        setPx(f, x, y, 'desert_tan', fade < 0.35 ? (lit ? 4 : 3) : lit ? 3 : 2);
      }
    }
    out.push(f);
  }
  return out;
}

/** Plough spray: a low bow wave of sand rolling off the dead hull's ploughing bow (4 frames). */
export function sprayFrames(): Frame[] {
  const out: Frame[] = [];
  for (let k = 0; k < 4; k++) {
    const f = blank(56, 18);
    for (let j = 0; j < 30; j++) {
      const u = hash(j, k >> 1, 21);
      const cx = 3 + u * 50, cy = 4 + ((hash(j, 3, 22) * 12 + k * 3) % 12);
      const r = 1.6 + hash(j, 4, 23) * 1.8 - (cy - 4) * 0.08;
      for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        if (Math.hypot(x - cx, y - cy) > r || x < 0 || y < 0 || x >= f.w || y >= f.h) continue;
        setPx(f, x, y, 'desert_tan', (cx - x) + (cy - y) > 0 ? 4 : 3);
      }
    }
    out.push(f);
  }
  return out;
}

/** [id, frame, anchorX, anchorY] — the shared boss FX set under `v8b_s4_` ids. */
export function fxFrames(): [string, Frame, number, number][] {
  return c5FxFrames()
    .filter(([id]) => !id.startsWith('v8b_c5_exhaust'))
    .map(([id, f, ax, ay]) => [id.replace('v8b_c5_', 'v8b_s4_'), f, ax, ay]);
}
