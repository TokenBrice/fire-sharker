/// <reference types="vite/client" />
// v0.8 Phase 1 pilot sprite packs (IMPLEMENTATION_PLAN_V0.8.md §5.2, §6 Phase 1). Only used with `?v8art=1`.
//
// Packs live in `assets/sprites/pilot-{l,s,p}/` (PNG + manifest v1, ids prefixed `v8l_` / `v8s_` / `v8p_`);
// `?v8track=L|S|P` picks one. A missing pack, or a missing id inside it, falls back to the procedural sprite.
// Id mapping: `assets/sprites/PILOT_IDS.md`.

import type { BankIdx } from './bakery/airframes';
import { sliceManifestSprites, type AtlasBakedInput, type SpriteManifestV1 } from './atlas';
import { isV8ArtEnabled, v8SpriteTrack } from '../v8art';

// Lazy globs: nothing is fetched or bundled into the main chunk unless the flag is on.
const MANIFESTS = import.meta.glob<SpriteManifestV1>('../../../assets/sprites/pilot-*/manifest.json', { import: 'default' });
const IMAGES = import.meta.glob<string>('../../../assets/sprites/pilot-*/*.png', { query: '?url', import: 'default' });

export interface V8SpritePack {
  /** Id prefix of the loaded pack (`v8l_`, `v8s_` or `v8p_`). */
  readonly prefix: string;
  readonly sprites: ReadonlyMap<string, AtlasBakedInput>;
}

async function decodePng(url: string): Promise<{ data: Uint8ClampedArray; width: number }> {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(bmp.width, bmp.height)
      : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
  const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
  if (!ctx) throw new Error('v8 sprite pack: no 2D context to decode PNG');
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return { data: ctx.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width };
}

/** Load the selected track's pack, or `null` when the flag is off or the pack is absent/broken. */
export async function loadV8SpritePack(): Promise<V8SpritePack | null> {
  if (!isV8ArtEnabled()) return null;
  const letter = v8SpriteTrack().toLowerCase();
  const dir = `../../../assets/sprites/pilot-${letter}/`;
  const loadManifest = MANIFESTS[`${dir}manifest.json`];
  if (!loadManifest) return null;
  try {
    const manifest = await loadManifest();
    const loadUrl = IMAGES[dir + manifest.image];
    if (manifest.version !== 1 || !loadUrl) return null;
    const png = await decodePng(await loadUrl());
    return { prefix: `v8${letter}_`, sprites: sliceManifestSprites(manifest, png.data, png.width) };
  } catch (err) {
    console.warn('v8 sprite pack failed to load; using procedural sprites', err);
    return null;
  }
}

const BANK_SUFFIX: Readonly<Record<BankIdx, string>> = { [-2]: 'bm2', [-1]: 'bm1', [0]: 'b0', [1]: 'bp1', [2]: 'bp2' };

/** `player_b*` suffix for a bank step. */
export function v8PlayerSuffix(bank: BankIdx): string {
  return `player_${BANK_SUFFIX[bank]}`;
}

const DIR16 = Math.PI / 8;

/** 16-direction frame index for a Pixi rotation (sprite authored facing down): `d00` down, `d04` left. */
export function v8Dir16(rotation: number): number {
  return (((Math.round(rotation / DIR16) % 16) + 16) % 16);
}

/** 9-frame ±90° traverse index for a turret rotation relative to its hull (`d04` = along the bow). */
export function v8Dir9(relRotation: number): number {
  let a = relRotation % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return Math.max(0, Math.min(8, Math.round(a / DIR16) + 4));
}

export const v8Frame = (n: number): string => String(n).padStart(2, '0');

/** Pilot unit geometry the renderer needs beyond the manifest (logical px, hull facing down). */
export const V8_UNITS = {
  tankTurretRing: [0, -2],
  gunboatTurretRing: [0, 9],
  /** Gunboat stern wake offset (bigger hull than today's 22 px boat). */
  gunboatWakeY: -22,
  /** Player propeller spinner (nose up) and wing-socket spread versus today's 20 px hull. */
  playerPropY: -16.5,
  playerSocketScale: 1.75,
} as const;
