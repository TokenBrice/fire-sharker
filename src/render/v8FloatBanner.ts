// Fire Sharker v0.8 (task h1, D12) — floating stencil arcade banners.
//
// Replaces the v0.4 full-width band (`PixiRenderer.drawArcadeBanner`) with text that floats over the
// playfield: shaded two-tone pixel lettering with a dark drop edge (pixelFont.ts under the flag), a short
// brass rule under the headline, and — for WARNING! only — short hazard tapes the width of the text block.
// Pure drawing helper: the view (incl. slide offsets) comes from `ArcadeBannerSystem` (arcadeBanners.ts).
import type { Graphics, Sprite, Texture } from 'pixi.js';
import { RENDER_SCALE } from '@content/display';
import { PLAYFIELD_W } from './palette';
import type { ActiveBannerView } from './arcadeBanners';

export interface FloatBannerPool {
  next(texture: Texture): Sprite;
}
export type FloatBannerTextTexture = (text: string, color: number, scale: 1 | 2) => Texture;

const OUTLINE = 0x0b0d1a;
const BRASS_HI = 0xf2d482;
const BRASS = 0xc99c46;
const BRASS_LO = 0x5c431e;

/** Hazard tape strip clipped to [x0, x1) (render px). */
function tape(g: Graphics, x0: number, x1: number, y: number, h: number, primary: number, secondary: number, offset: number, alpha: number): void {
  g.rect(x0, y, x1 - x0, h).fill({ color: secondary, alpha: 0.95 * alpha });
  const stripe = 6 * RENDER_SCALE;
  const period = stripe * 2;
  for (let x = x0 - period * 2 + (offset % period); x < x1; x += period) {
    const a = Math.max(x0, x);
    const b = Math.min(x1, x + stripe);
    if (b <= a) continue;
    // stepped (pixel-art) diagonal: one RENDER_SCALE row at a time
    for (let r = 0; r < h; r += RENDER_SCALE) {
      const sx = Math.max(x0, x + (h - r) - RENDER_SCALE * 2);
      const ex = Math.min(x1, sx + stripe);
      if (ex > sx) g.rect(sx, y + r, ex - sx, RENDER_SCALE).fill({ color: primary, alpha: alpha });
    }
  }
  g.rect(x0, y - RENDER_SCALE, x1 - x0, RENDER_SCALE).fill({ color: OUTLINE, alpha: 0.9 * alpha });
  g.rect(x0, y + h, x1 - x0, RENDER_SCALE).fill({ color: OUTLINE, alpha: 0.9 * alpha });
}

export function drawV8FloatBanner(view: ActiveBannerView, g: Graphics, pool: FloatBannerPool, tex: FloatBannerTextTexture): void {
  const a = view.alpha;
  if (a <= 0.01) return;
  const S = RENDER_SCALE;
  const midX = Math.round(PLAYFIELD_W * 0.5 * S);
  const slide = Math.round((view.slideX ?? 0) * S);
  const kSlide = Math.round((view.kickerSlideX ?? 0) * S);
  // a6: keep floating banners safely clear of the top in-playfield boss bar
  const rawMid = Math.round(((view.yTop + view.yBottom) * 0.5) * S);
  const minMid = view.kind === 'boss_phase' ? 62 * S : view.kind === 'miniboss' ? 56 * S : 0;
  const mid = Math.max(rawMid, minMid);
  // end a6

  const head = view.headline && view.blinkVisible ? pool.next(tex(view.headline, view.headlineColor, view.headlineScale)) : null;
  const headH = head ? head.height : 9 * S;
  const headW = head ? head.width : 0;
  let headY = mid;
  if (view.kicker && !view.subtitle) headY = mid + 4 * S;
  else if (!view.kicker && view.subtitle) headY = mid - 4 * S;

  if (head) {
    head.anchor.set(0.5, 0.5);
    head.position.set(midX + slide, headY);
    head.alpha = a;
  }

  // brass rule under the headline (lit top row, dark lower edge, outline below); skipped when caution tape replaces it
  const ruleW = Math.max(headW, 40 * S);
  const ruleX = Math.round(midX + slide - ruleW / 2);
  const ruleY = Math.round(headY + headH / 2 + 1 * S);
  const isCautionTape = view.hasChevrons && view.kind !== 'boss_warning';
  if (view.kind !== 'boss_warning' && !isCautionTape) {
    g.rect(ruleX, ruleY, ruleW, S).fill({ color: BRASS_HI, alpha: a });
    g.rect(ruleX, ruleY + S, ruleW, S).fill({ color: BRASS, alpha: a });
    g.rect(ruleX + S, ruleY + 2 * S, ruleW, S).fill({ color: BRASS_LO, alpha: a });
    g.rect(ruleX + S, ruleY + 3 * S, ruleW, S).fill({ color: OUTLINE, alpha: 0.8 * a });
  }

  let kickerSprite: Sprite | null = null;
  let kickerY = 0;
  if (view.kicker) {
    const k = pool.next(tex(view.kicker, view.kickerColor, 1));
    kickerY = Math.round(headY - headH / 2 - 7 * S);
    k.anchor.set(0.5, 0.5);
    k.position.set(midX + kSlide, kickerY);
    k.alpha = a;
    kickerSprite = k;
  }
  let subSprite: Sprite | null = null;
  let subY = 0;
  if (view.subtitle) {
    const sub = pool.next(tex(view.subtitle, view.subtitleColor, 1));
    subY = Math.round(ruleY + (isCautionTape ? 12 : 10) * S);
    sub.anchor.set(0.5, 0.5);
    // Keep clean breathing room below the caution chevron tape so the subtitle never overlaps it.
    sub.position.set(midX + slide, subY);
    sub.alpha = a;
    subSprite = sub;
  }

  // Compact dark backing plate behind caution/elite and boss warning banners so cream stencil text stays readable over bright snow (Classic S9).
  if (isCautionTape || view.kind === 'boss_warning') {
    const isBossWarn = view.kind === 'boss_warning';
    const contentW = Math.max(
      headW,
      subSprite ? subSprite.width : 0,
      kickerSprite ? kickerSprite.width : 0,
      (isBossWarn ? 120 : 80) * S,
    );
    const padX = (isBossWarn ? 12 : 8) * S;
    const padY = 4 * S;
    const plateW = Math.min(PLAYFIELD_W * S - 8 * S, contentW + padX * 2);
    const plateTop = isBossWarn
      ? Math.round(view.yTop * S)
      : (kickerSprite ? kickerY - Math.round(kickerSprite.height / 2) : headY - Math.round(headH / 2)) - padY;
    const plateBot = isBossWarn
      ? Math.round(view.yBottom * S)
      : (subSprite ? subY + Math.round(subSprite.height / 2) : ruleY + 5 * S) + padY;
    const plateX = Math.round(midX + (isBossWarn ? 0 : slide) - plateW / 2);
    const plateH = Math.max(12 * S, plateBot - plateTop);
    g.rect(plateX, plateTop, plateW, plateH).fill({ color: OUTLINE, alpha: 0.62 * a });
  }

  if (view.hasChevrons && view.kind === 'boss_warning') {
    const w = Math.min(PLAYFIELD_W * S - 8 * S, Math.max(headW, 120 * S) + 24 * S);
    const x0 = Math.round(midX - w / 2);
    const off = Math.round(view.chevronOffsetPx * S);
    tape(g, x0, x0 + w, Math.round(view.yTop * S), 5 * S, view.chevronPrimaryColor, view.chevronSecondaryColor, off, a);
    tape(g, x0, x0 + w, Math.round(view.yBottom * S - 5 * S), 5 * S, view.chevronPrimaryColor, view.chevronSecondaryColor, -off, a);
  } else if (isCautionTape) {
    // caution: short tape directly under the headline (replaces the brass rule, above the subtitle)
    const w = Math.max(headW, 80 * S);
    const x0 = Math.round(midX + slide - w / 2);
    tape(g, x0, x0 + w, ruleY + 1 * S, 3 * S, view.chevronPrimaryColor, view.chevronSecondaryColor, Math.round(view.chevronOffsetPx * S), a);
  }
}
