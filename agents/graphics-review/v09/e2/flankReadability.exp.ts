// v09 e2: bullet-vs-flame contrast on frames from flankCapture.mjs (CAP_DIRS=comma list of capture dirs).
// Conventions from tests/render/bulletContrast.test.ts: OKLab ΔE ×100, bullet body = bullet-band pixels (H 285-335°,
// S/V > 0.55; white core and dark rim excluded), viewer paths raw + the three CVD simulations, floor 12.
// Per enemy bullet (positions from the frame's world state, canvas at 2×): body = bullet-like pixels inside its
// radius; surround = ring 1.5..4 logical px outside it. A bullet is "on flame" when >= 50% of its ring is flame
// pixels (H 0-60°, S > 0.45, V > 0.55) (FLAME_SHARE overrides 0.5); ZONE=flank keeps only the "flank zone" = ahead of the pilot and 12-110 px to its side.
// Also: the renderer's own L4 coverage readout and the share of the playfield that is flame pixels.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { COLOR_BLIND_MODES, CVD_SIMULATION, ENEMY_BULLET_HUE_BAND, FORBIDDEN_BULLET_BAND, rgbToHsv } from '@render/palette';
import { decodePng } from '../../../../tools/gfx/png.mjs';

type Rgb = readonly [number, number, number];
const lin = (c: number): number => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
function oklab([r, g, b]: Rgb): Rgb {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s), 100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s), 100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)];
}
const PATHS = ['raw', ...COLOR_BLIND_MODES] as const;
function perceive(rgb: Rgb, path: (typeof PATHS)[number]): Rgb {
  const l: Rgb = [lin(rgb[0]), lin(rgb[1]), lin(rgb[2])];
  if (path === 'raw') return oklab(l);
  const m = CVD_SIMULATION[path];
  const c = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
  return oklab([c(m[0] * l[0] + m[1] * l[1] + m[2] * l[2]), c(m[3] * l[0] + m[4] * l[1] + m[5] * l[2]), c(m[6] * l[0] + m[7] * l[1] + m[8] * l[2])]);
}
const isBullet = (r: number, g: number, b: number): boolean => { const { h, s, v } = rgbToHsv(r, g, b); return h >= ENEMY_BULLET_HUE_BAND.min && h <= ENEMY_BULLET_HUE_BAND.max && s > FORBIDDEN_BULLET_BAND.minS && v > FORBIDDEN_BULLET_BAND.minV; };
const isFlame = (r: number, g: number, b: number): boolean => { const { h, s, v } = rgbToHsv(r, g, b); return (h <= 60 || h >= 355) && s > 0.45 && v > 0.55; };
const mean = (xs: Rgb[]): Rgb => { const n = xs.length || 1; let r = 0, g = 0, b = 0; for (const x of xs) { r += x[0]; g += x[1]; b += x[2]; } return [r / n, g / n, b / n]; };
const pct = (xs: number[], q: number): number => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]!; };
const r1 = (x: number): number => Math.round(x * 10) / 10;

it('flank readability', () => {
  const out: any[] = [];
  for (const dir of (process.env.CAP_DIRS ?? '').split(',').filter(Boolean)) {
    const frames = JSON.parse(readFileSync(join(dir, 'frames.json'), 'utf8'));
    const cov: number[] = [], flamePx: number[] = [], dE: Record<string, number[]> = {}, dL: number[] = [], bodyN: number[] = [], bodyNOff: number[] = [];
    let onFlame = 0, total = 0, flankZone = 0;
    const worst: string[] = [];
    for (const f of frames) {
      const img = decodePng(readFileSync(join(dir, `${f.name}.png`)));
      const k = img.width / 270;
      cov.push(f.coverageRatio);
      let fp = 0;
      for (let i = 0; i < img.width * img.height; i++) if (isFlame(img.data[i * 4]!, img.data[i * 4 + 1]!, img.data[i * 4 + 2]!)) fp++;
      flamePx.push(fp / (img.width * img.height));
      for (const bl of f.bullets) {
        const cx = bl.x * k, cy = bl.y * k, rr = Math.max(2, bl.r) * k;
        if (cx < 0 || cy < 0 || cx >= img.width || cy >= img.height) continue;
        total++;
        const body: Rgb[] = [], ring: Rgb[] = [];
        let ringN = 0;
        const R = rr + 4 * k;
        for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
          if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
          const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
          const i = (y * img.width + x) * 4;
          const c: Rgb = [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!];
          if (d <= rr && isBullet(c[0], c[1], c[2])) body.push(c);
          else if (d >= rr + 1.5 * k && d <= R) { ringN++; if (isFlame(c[0], c[1], c[2])) ring.push(c); }
        }
        const share = ringN ? ring.length / ringN : 0;
        const inFlank = bl.y < f.py - 8 && Math.abs(bl.x - f.px) >= 12 && Math.abs(bl.x - f.px) <= 110;
        if (process.env.ZONE === 'flank' && !inFlank) continue;
        if (share < Number(process.env.FLAME_SHARE ?? 0.5)) { if (body.length) bodyNOff.push(body.length); continue; }
        onFlame++;
        if (inFlank) flankZone++;
        bodyN.push(body.length);
        if (!body.length) { for (const p of PATHS) (dE[p] ??= []).push(0); worst.push(`${f.name}@${Math.round(bl.x)},${Math.round(bl.y)}:nobody`); continue; }
        const bm = mean(body), fm = mean(ring);
        for (const p of PATHS) (dE[p] ??= []).push(Math.hypot(...([0, 1, 2].map((j) => perceive(bm, p)[j]! - perceive(fm, p)[j]!)) as [number, number, number]));
        if (PATHS.some((p) => dE[p]!.at(-1)! < 12)) worst.push(`${f.name}@${Math.round(bl.x)},${Math.round(bl.y)}:` + PATHS.map((p) => r1(dE[p]!.at(-1)!)).join('/'));
        dL.push(Math.abs(oklab([lin(bm[0]), lin(bm[1]), lin(bm[2])])[0] - oklab([lin(fm[0]), lin(fm[1]), lin(fm[2])])[0]));
      }
    }
    const row: any = { dir: dir.split('/').pop(), frames: frames.length, bullets: total, onFlame, onFlameInFlankZone: flankZone,
      l4CoverageMeanPct: r1(100 * cov.reduce((a, b) => a + b, 0) / cov.length), l4CoveragePeakPct: r1(100 * Math.max(...cov)),
      flamePixelsMeanPct: r1(100 * flamePx.reduce((a, b) => a + b, 0) / flamePx.length), flamePixelsPeakPct: r1(100 * Math.max(...flamePx)),
      bodyPxOnFlameMedian: pct(bodyN, 0.5), bodyPxOffFlameMedian: pct(bodyNOff, 0.5), dLMedian: r1(pct(dL, 0.5)), dLMin: r1(pct(dL, 0)) };
    for (const p of PATHS) { row[`dE_${p}_min`] = r1(pct(dE[p] ?? [], 0)); row[`dE_${p}_p10`] = r1(pct(dE[p] ?? [], 0.1)); row[`dE_${p}_med`] = r1(pct(dE[p] ?? [], 0.5)); }
    row.below12 = (dE.raw ?? []).map((_, i) => PATHS.some((p) => dE[p]![i]! < 12)).filter(Boolean).length;
    row.worst = worst.slice(0, 12);
    out.push(row);
  }
  writeFileSync(process.env.EXP_OUT!, out.map((r) => JSON.stringify(r)).join('\n') + '\n');
});
