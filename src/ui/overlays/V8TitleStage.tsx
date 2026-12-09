// Fire Sharker v0.8 (task g9, D12) — Flag-gated Title Screen Hero Key Art, Logo & Plane-Card Sprites.
// Only mounted when `isV8UiEnabled()` is true (`?v8art=1`); flag off leaves the v0.7 Flight Deck 100% untouched.
// Pure presentation: zero focusable elements, zero flow/nav/testid regressions, respects reduced-motion & reduced-flash.
import type { CSSProperties } from 'react';
import type { WeaponId } from '@content/types';
import { cx } from '../kit';

// Static string-literal `new URL(..., import.meta.url).href` calls so Vite bundles & hashes every PNG cleanly!
const LOGO_URL = new URL('../../../assets/ui/title/logo.png', import.meta.url).href;
const HERO_SEA_URL = new URL('../../../assets/ui/title/hero-sea.png', import.meta.url).href;
const HERO_COAST_URL = new URL('../../../assets/ui/title/hero-coast.png', import.meta.url).href;
const HERO_SMOKE_URL = new URL('../../../assets/ui/title/hero-smoke.png', import.meta.url).href;
const HERO_PLANES_URL = new URL('../../../assets/ui/title/hero-planes.png', import.meta.url).href;
const HERO_FLAME_URLS = [
  new URL('../../../assets/ui/title/hero-flame-0.png', import.meta.url).href,
  new URL('../../../assets/ui/title/hero-flame-1.png', import.meta.url).href,
  new URL('../../../assets/ui/title/hero-flame-2.png', import.meta.url).href,
] as const;

const PLANE_SPRITE_URLS: Readonly<Record<WeaponId, { readonly p1: string; readonly p2: string }>> = {
  wpn_seeker: {
    p1: new URL('../../../assets/ui/title/planes/wpn_seeker_p1.png', import.meta.url).href,
    p2: new URL('../../../assets/ui/title/planes/wpn_seeker_p2.png', import.meta.url).href,
  },
  wpn_beam: {
    p1: new URL('../../../assets/ui/title/planes/wpn_beam_p1.png', import.meta.url).href,
    p2: new URL('../../../assets/ui/title/planes/wpn_beam_p2.png', import.meta.url).href,
  },
  wpn_spread: {
    p1: new URL('../../../assets/ui/title/planes/wpn_spread_p1.png', import.meta.url).href,
    p2: new URL('../../../assets/ui/title/planes/wpn_spread_p2.png', import.meta.url).href,
  },
  wpn_flamer: {
    p1: new URL('../../../assets/ui/title/planes/wpn_flamer_p1.png', import.meta.url).href,
    p2: new URL('../../../assets/ui/title/planes/wpn_flamer_p2.png', import.meta.url).href,
  },
  wpn_flame: {
    p1: new URL('../../../assets/ui/title/planes/wpn_flame_p1.png', import.meta.url).href,
    p2: new URL('../../../assets/ui/title/planes/wpn_flame_p2.png', import.meta.url).href,
  },
};

/** Bundled 46×48 integer-scale v0.8 plane sprite URL for a weapon and pilot livery (p6). */
export function v8PlaneSpriteUrl(weaponId: WeaponId, livery: 'p1' | 'p2'): string {
  return PLANE_SPRITE_URLS[weaponId][livery];
}

/**
 * Multi-layer pixel-art Hero Key Art backdrop inside `.fs-fd-frame` (exact 1 art px = 1 `--px` integer scale).
 * Layers: (0) coded Stage-2 dark woven sea + dusk sky, (1) burning coastline & enemy warships,
 * (2) drifting battle smoke plumes, (3) hand-authored hero MK-I Fire Shark + wingmen + 3-frame D10 flamethrower.
 */
export function V8TitleHeroBackdrop() {
  return (
    <div className="fs-v8-hero" data-testid="v8-title-hero" aria-hidden="true">
      <div className="fs-v8-hero-stage">
        <img className="fs-v8-layer is-sea" src={HERO_SEA_URL} alt="" width={640} height={352} decoding="async" />
        <img className="fs-v8-layer is-coast" src={HERO_COAST_URL} alt="" width={640} height={352} decoding="async" />
        <img className="fs-v8-layer is-smoke" src={HERO_SMOKE_URL} alt="" width={640} height={352} decoding="async" />
        <div className="fs-v8-layer-planes">
          <img className="fs-v8-flame is-f0" src={HERO_FLAME_URLS[0]} alt="" width={640} height={180} decoding="async" />
          <img className="fs-v8-flame is-f1" src={HERO_FLAME_URLS[1]} alt="" width={640} height={180} decoding="async" />
          <img className="fs-v8-flame is-f2" src={HERO_FLAME_URLS[2]} alt="" width={640} height={180} decoding="async" />
          <img className="fs-v8-planes-img" src={HERO_PLANES_URL} alt="" width={640} height={180} decoding="async" />
        </div>
      </div>
      <div className="fs-v8-hero-scrim" />
    </div>
  );
}

/** Chunky pixel-art 'FIRE SHARKER' logotype with masked metallic glint sweep. */
export function V8TitleLogo() {
  return (
    <div
      className="fs-v8-logo-wrap"
      data-testid="v8-title-logo"
      style={{ '--v8-logo-mask': `url("${LOGO_URL}")` } as CSSProperties}
      aria-hidden="true"
    >
      <img className="fs-v8-logo-img" src={LOGO_URL} alt="" width={234} height={66} decoding="async" />
      <span className="fs-v8-logo-glint" />
    </div>
  );
}

/** Blinking arcade 'PRESS START' pixel-font attract callout (static when reduced-motion or reduced-flash). */
export function V8PressStartPrompt() {
  return (
    <span className="fs-v8-press-start" data-testid="v8-press-start" aria-hidden="true">
      PRESS START
    </span>
  );
}

export interface V8PlaneBayProps {
  readonly weaponId: WeaponId;
  readonly coop: boolean;
  readonly p1Here: boolean;
  readonly p2Here: boolean;
  readonly active: boolean;
}

/**
 * Real v0.8 integer-scaled plane sprite bay for Flight Deck cards (replaces legacy wireframe schematic visually
 * under `?v8art=1` while preserving the DOM schematic element & testids). Shows P2 amber when P2 selects a card,
 * or both P1 crimson + P2 amber wingman when both co-op pilots select the same card.
 */
export function V8PlaneBay({ weaponId, coop, p1Here, p2Here, active }: V8PlaneBayProps) {
  const sprites = PLANE_SPRITE_URLS[weaponId];
  const showDual = coop && p1Here && p2Here;
  const showP2Only = coop && p2Here && !p1Here;
  const primarySrc = showP2Only ? sprites.p2 : sprites.p1;
  const liveryTag = showDual ? 'p1+p2' : showP2Only ? 'p2' : 'p1';
  return (
    <div
      className={cx('fs-v8-plane-bay', active && 'is-active', showDual && 'is-dual', showP2Only && 'is-p2')}
      data-testid={`plane-sprite-${weaponId}`}
      data-livery={liveryTag}
      aria-hidden="true"
    >
      {showDual && (
        <img
          className="fs-v8-plane-sprite is-wingman-p2"
          src={sprites.p2}
          alt=""
          width={46}
          height={48}
          decoding="async"
        />
      )}
      <img
        className="fs-v8-plane-sprite is-primary"
        src={primarySrc}
        alt=""
        width={46}
        height={48}
        decoding="async"
      />
    </div>
  );
}
