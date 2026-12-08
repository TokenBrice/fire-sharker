// Evidence compositing for the C10 boss build (studies, contact sheets): straight-alpha blits over a background image,
// silhouette shadows, value (greyscale) views and nearest-neighbour scaling. Not used by the runtime.

import type { Frame } from '../../render.ts';

export interface Img { width: number; height: number; data: Uint8Array }

export const newImg = (w: number, h: number, rgb: readonly [number, number, number] = [0, 0, 0]): Img => {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([rgb[0], rgb[1], rgb[2], 255], i * 4);
  return { width: w, height: h, data };
};
export const cloneImg = (a: Img): Img => ({ width: a.width, height: a.height, data: Uint8Array.from(a.data) });

/** Draw `f` with its anchor at (x, y); `alpha` multiplies; `tint` replaces colour (silhouette). */
export function blit(dst: Img, f: Frame | Img, x: number, y: number, ax = 0, ay = 0, alpha = 1, tint?: readonly [number, number, number]): void {
  const w = 'w' in f ? f.w : f.width, h = 'h' in f ? f.h : f.height, src = 'rgba' in f ? f.rgba : f.data;
  for (let sy = 0; sy < h; sy++) for (let sx = 0; sx < w; sx++) {
    const i = (sy * w + sx) * 4;
    const a = (src[i + 3]! / 255) * alpha;
    if (a <= 0) continue;
    const dx = Math.round(x - ax + sx), dy = Math.round(y - ay + sy);
    if (dx < 0 || dy < 0 || dx >= dst.width || dy >= dst.height) continue;
    const j = (dy * dst.width + dx) * 4;
    const c = tint ?? [src[i]!, src[i + 1]!, src[i + 2]!];
    for (let k = 0; k < 3; k++) dst.data[j + k] = Math.round(dst.data[j + k]! * (1 - a) + c[k]! * a);
  }
}
/** Additive blit (glows). */
export function blitAdd(dst: Img, f: Frame, x: number, y: number, ax: number, ay: number, alpha: number): void {
  for (let sy = 0; sy < f.h; sy++) for (let sx = 0; sx < f.w; sx++) {
    const i = (sy * f.w + sx) * 4;
    if (!f.rgba[i + 3]) continue;
    const dx = Math.round(x - ax + sx), dy = Math.round(y - ay + sy);
    if (dx < 0 || dy < 0 || dx >= dst.width || dy >= dst.height) continue;
    const j = (dy * dst.width + dx) * 4;
    for (let k = 0; k < 3; k++) dst.data[j + k] = Math.min(255, Math.round(dst.data[j + k]! + f.rgba[i + k]! * alpha));
  }
}
export const shadow = (dst: Img, f: Frame, x: number, y: number, ax: number, ay: number, alpha: number): void =>
  blit(dst, f, x, y, ax, ay, alpha, [0, 0, 0]);

export function greyscale(a: Img): Img {
  const o = cloneImg(a);
  for (let i = 0; i < a.width * a.height; i++) {
    const v = Math.max(a.data[i * 4]!, a.data[i * 4 + 1]!, a.data[i * 4 + 2]!);
    o.data.set([v, v, v], i * 4);
  }
  return o;
}
export function scale(a: Img, k: number): Img {
  const o = newImg(a.width * k, a.height * k);
  for (let y = 0; y < o.height; y++) for (let x = 0; x < o.width; x++) {
    const i = (Math.floor(y / k) * a.width + Math.floor(x / k)) * 4;
    o.data.set(a.data.subarray(i, i + 4), (y * o.width + x) * 4);
  }
  return o;
}
export function crop(a: Img, x0: number, y0: number, w: number, h: number): Img {
  const o = newImg(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = x + x0, sy = y + y0;
    if (sx < 0 || sy < 0 || sx >= a.width || sy >= a.height) continue;
    o.data.set(a.data.subarray((sy * a.width + sx) * 4, (sy * a.width + sx) * 4 + 4), (y * w + x) * 4);
  }
  return o;
}
/** Lay images out left to right with a gap (top-aligned). */
export function row(imgs: readonly Img[], gap = 4, bg: readonly [number, number, number] = [20, 20, 28]): Img {
  const W = imgs.reduce((s, i) => s + i.width, 0) + gap * (imgs.length - 1);
  const H = Math.max(...imgs.map((i) => i.height));
  const o = newImg(W, H, bg);
  let x = 0;
  for (const i of imgs) { blit(o, i, x, 0); x += i.width + gap; }
  return o;
}
export function col(imgs: readonly Img[], gap = 4, bg: readonly [number, number, number] = [20, 20, 28]): Img {
  const W = Math.max(...imgs.map((i) => i.width));
  const H = imgs.reduce((s, i) => s + i.height, 0) + gap * (imgs.length - 1);
  const o = newImg(W, H, bg);
  let y = 0;
  for (const i of imgs) { blit(o, i, 0, y); y += i.height + gap; }
  return o;
}
