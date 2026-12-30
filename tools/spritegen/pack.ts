// Shared sheet packer and pack writer for the spritegen builders. Layout is part of each committed sheet: changing the
// order, the 1 px gutter or the shelf rule moves every sprite in every pack.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { encodePng } from '../gfx/png.mjs';
import type { Frame } from './render.ts';

/** One sprite of a boss pack. */
export interface BuildItem {
  readonly id: string;
  readonly frame: Frame;
  readonly anchorX: number;
  readonly anchorY: number;
  readonly layer: string;
  readonly silhouette: boolean;
  readonly tags: string[];
  readonly replaces?: string;
  readonly extra?: Record<string, unknown>;
  /** W2B PixelLab part loaded from `pl_sources/` (Core S4/S5 pack these on their own shelves, see `groups`). */
  readonly pl?: boolean;
}

export interface Placed<T> { readonly it: T; readonly x: number; readonly y: number }

export interface PackOptions<T> {
  /** Sheet width in px (default 1024). */
  readonly width?: number;
  /** `height`: tallest first, ties in input order (default). `none`: input order. */
  readonly sort?: 'height' | 'none';
  /** Shelf groups, packed in turn; each non-empty group starts on a fresh shelf. Together they must cover `items`. */
  readonly groups?: readonly (readonly T[])[];
  /** Gutter in px (default 1). */
  readonly gap?: number;
}

/** Shelf-pack frames into one deterministic PNG sheet. `placed` keeps the order of `items`. */
export function packSheet<T extends { readonly frame: Frame }>(
  items: readonly T[],
  { width = 1024, sort = 'height', groups = [items], gap = 1 }: PackOptions<T> = {},
): { png: Uint8Array; placed: Placed<T>[]; width: number; height: number } {
  let x = 0, y = 0, rowH = 0;
  const newShelf = () => { x = 0; y += rowH + gap; rowH = 0; };
  const at = new Map<T, Placed<T>>();
  for (const group of groups) {
    if (!group.length) continue;
    if (at.size) newShelf();
    // Array.prototype.sort is stable, so equal heights keep their input order.
    for (const it of sort === 'height' ? [...group].sort((a, b) => b.frame.h - a.frame.h) : group) {
      if (it.frame.w > width) throw new Error(`packSheet: frame width ${it.frame.w} exceeds sheet width ${width}`);
      if (x > 0 && x + it.frame.w > width) newShelf();
      at.set(it, { it, x, y });
      x += it.frame.w + gap;
      rowH = Math.max(rowH, it.frame.h);
    }
  }
  const placed = items.map((it) => {
    const p = at.get(it);
    if (!p) throw new Error('packSheet: groups do not cover every item');
    return p;
  });
  const height = y + rowH;
  const data = new Uint8Array(width * height * 4);
  for (const { it: { frame }, x: ox, y: oy } of at.values()) {
    for (let r = 0; r < frame.h; r++) data.set(frame.rgba.subarray(r * frame.w * 4, (r + 1) * frame.w * 4), ((oy + r) * width + ox) * 4);
  }
  return { png: encodePng({ width, height, data }), placed, width, height };
}

/** Core S4/S5 shelves: the Track L sprites keep their layout, the W2B PixelLab parts go below them. */
export const plGroups = (items: readonly BuildItem[]) => [items.filter((it) => !it.pl), items.filter((it) => it.pl)];

/** The `manifest.json` object of a boss pack. */
export const bossManifest = <D>(generator: string, png: Uint8Array, dirSets: D, placed: readonly Placed<BuildItem>[]) => ({
  version: 1,
  generator,
  image: 'sheet.png',
  imageSha256: createHash('sha256').update(png).digest('hex'),
  dirSets,
  sprites: placed.map(({ it, x, y }) => ({
    id: it.id, x, y, w: it.frame.w, h: it.frame.h, anchorX: it.anchorX, anchorY: it.anchorY, layer: it.layer, pixelScale: 1,
    silhouette: it.silhouette, tags: it.tags, ...(it.replaces ? { replaces: it.replaces } : {}), ...(it.extra ?? {}),
  })),
});

export const manifestText = (manifest: object): string => `${JSON.stringify(manifest, null, 1)}\n`;

/** Write `sheet.png` and `manifest.json` into a pack folder. */
export function writePack(dir: string, png: Uint8Array, manifest: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, 'sheet.png'), png);
  writeFileSync(resolve(dir, 'manifest.json'), manifest);
}
