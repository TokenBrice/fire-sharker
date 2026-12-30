// Fire Sharker v0.8 — Title Screen Attract Curtain, Hero Key Art, Logo & Plane-Card Sprites.
// Pure presentation: zero sim/controller state changes, respects reduced-motion & reduced-flash.
import { useTouchLayout } from '../useTouchLayout';
import { useCallback, useEffect, useRef, type CSSProperties } from 'react';
import type { WeaponId } from '@content/types';
import { CONTENT_REGISTRY } from '@content/registry';
import { CLASSIC_SECTOR_ORDER } from '@content/classic';
import { PLANE_HULLS } from '@content/planeHulls';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import { FX_SCALE } from '@sim/constants';
import { normalizeNavGamepad, useModalFocusTrap } from '../nav/useFocusNav';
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
  wpn_chakram: {
    p1: new URL('../../../assets/ui/title/planes/wpn_chakram_p1.png', import.meta.url).href,
    p2: new URL('../../../assets/ui/title/planes/wpn_chakram_p2.png', import.meta.url).href,
  },
};

const DECK_PORTRAIT_URLS: Readonly<Record<WeaponId, { readonly p1: string; readonly p2: string }>> = {
  wpn_seeker: {
    p1: new URL('../../../assets/ui/portraits/portrait_wpn_seeker.png', import.meta.url).href,
    p2: new URL('../../../assets/ui/portraits/portrait_wpn_seeker_p2.png', import.meta.url).href,
  },
  wpn_beam: {
    p1: new URL('../../../assets/ui/portraits/portrait_wpn_beam.png', import.meta.url).href,
    p2: new URL('../../../assets/ui/portraits/portrait_wpn_beam_p2.png', import.meta.url).href,
  },
  wpn_spread: {
    p1: new URL('../../../assets/ui/portraits/portrait_wpn_spread.png', import.meta.url).href,
    p2: new URL('../../../assets/ui/portraits/portrait_wpn_spread_p2.png', import.meta.url).href,
  },
  wpn_flamer: {
    p1: new URL('../../../assets/ui/portraits/portrait_wpn_flamer.png', import.meta.url).href,
    p2: new URL('../../../assets/ui/portraits/portrait_wpn_flamer_p2.png', import.meta.url).href,
  },
  wpn_flame: {
    p1: new URL('../../../assets/ui/portraits/portrait_wpn_flame.png', import.meta.url).href,
    p2: new URL('../../../assets/ui/portraits/portrait_wpn_flame_p2.png', import.meta.url).href,
  },
  wpn_chakram: {
    p1: new URL('../../../assets/ui/portraits/portrait_wpn_chakram.png', import.meta.url).href,
    p2: new URL('../../../assets/ui/portraits/portrait_wpn_chakram_p2.png', import.meta.url).href,
  },
};

/** Session latch so returning to the Flight Deck after a sortie does not re-show the Attract curtain. */
let attractDismissedInSession = false;

export function markV8AttractDismissed(): void {
  attractDismissedInSession = true;
}

export function resetV8AttractSessionForTest(): void {
  attractDismissedInSession = false;
}

/**
 * Decide whether the full-screen arcade Attract / PRESS START layer should open in front of the Flight Deck.
 * - `?attract=1`: always true (allows deterministic visual capture & unit/e2e testing of the attract layer).
 * - `?attract=0`: always false.
 * - Automated harnesses (`navigator.webdriver === true` or jsdom UA): skipped by default so existing
 *   Flight Deck UI and Playwright e2e tests land directly on the Flight Deck without blocking.
 * - Real browsers: shown once per session until dismissed by any confirm input.
 */
export function shouldStartV8Attract(
  search: string | null = typeof location === 'undefined' ? null : location.search,
): boolean {
  const param = search !== null ? new URLSearchParams(search).get('attract') : null;
  if (param === '1') return true;
  if (param === '0') return false;
  if (attractDismissedInSession) return false;
  if (typeof navigator !== 'undefined') {
    if ((navigator as { webdriver?: boolean }).webdriver === true) return false;
    if (/jsdom/i.test(navigator.userAgent ?? '')) return false;
  }
  return true;
}

/** Bundled 46×48 integer-scale v0.8 plane sprite URL for Debrief & legacy references (p6). */
export function v8PlaneSpriteUrl(weaponId: WeaponId, livery: 'p1' | 'p2'): string {
  return PLANE_SPRITE_URLS[weaponId][livery];
}

/** Bundled 56×38 integer-scale 3/4 Flight Deck aircraft portrait URL for a weapon and pilot color scheme. */
export function v8DeckPortraitUrl(weaponId: WeaponId, scheme: 'p1' | 'p2'): string {
  return DECK_PORTRAIT_URLS[weaponId][scheme];
}

/**
 * Multi-layer pixel-art Hero Key Art stage (exact 1 art px = 1 `--px` or `--attract-px` integer scale).
 * Layers: (0) seamless coded Stage-2 woven sea + dusk sky (640×400), (1) burning coastline & 3 warships (640×400),
 * (2) round dusk-lit billowing battle smoke plumes (640×400), (3) 35°-banking hero MK-I Fire Shark + P2/P1 wingmen
 * + 3-frame D10 flamethrower (640×220).
 */
function V8HeroLayers() {
  return (
    <div className="fs-v8-hero-stage">
      <img className="fs-v8-layer is-sea" src={HERO_SEA_URL} alt="" width={640} height={400} decoding="async" />
      <img className="fs-v8-layer is-coast" src={HERO_COAST_URL} alt="" width={640} height={400} decoding="async" />
      <img className="fs-v8-layer is-smoke" src={HERO_SMOKE_URL} alt="" width={640} height={400} decoding="async" />
      <div className="fs-v8-layer-planes">
        <img className="fs-v8-flame is-f0" src={HERO_FLAME_URLS[0]} alt="" width={640} height={220} decoding="async" />
        <img className="fs-v8-flame is-f1" src={HERO_FLAME_URLS[1]} alt="" width={640} height={220} decoding="async" />
        <img className="fs-v8-flame is-f2" src={HERO_FLAME_URLS[2]} alt="" width={640} height={220} decoding="async" />
        <img className="fs-v8-planes-img" src={HERO_PLANES_URL} alt="" width={640} height={220} decoding="async" />
      </div>
    </div>
  );
}

/**
 * Multi-layer pixel-art Hero Key Art backdrop inside `.fs-fd-frame` (behind the ≥45% Flight Deck header banner).
 */
export function V8TitleHeroBackdrop() {
  return (
    <div className="fs-v8-hero" data-testid="v8-title-hero" aria-hidden="true">
      <V8HeroLayers />
      <div className="fs-v8-hero-scrim" />
    </div>
  );
}

/** Chunky pixel-art 'FIRE SHARKER' logotype with dark scrim plate & masked metallic glint sweep. */
export function V8TitleLogo({ testId = 'v8-title-logo' }: { readonly testId?: string } = {}) {
  return (
    <div
      className="fs-v8-logo-wrap"
      data-testid={testId}
      style={{ '--v8-logo-mask': `url("${LOGO_URL}")` } as CSSProperties}
      aria-hidden="true"
    >
      <img className="fs-v8-logo-img" src={LOGO_URL} alt="" width={234} height={66} decoding="async" />
      <span className="fs-v8-logo-glint" />
    </div>
  );
}

const ATTRACT_CONFIRM_CODES = new Set(['Enter', 'NumpadEnter', 'Space', 'KeyZ', 'KeyF']);

export interface V8AttractScreenProps {
  readonly onDismiss: () => void;
}

/**
 * Full-screen arcade ATTRACT / PRESS START curtain presented in front of the Flight Deck.
 * Shows the entire key art at integer pixel scale filling the viewport (swept-fin logo + scrim, 35°-banking hero
 * MK-I Fire Shark + P2/P1 wingmen, burning harbour, all 3 burning warships, round smoke, woven sea) with attract
 * animations (layer drift, flame flicker, logo glint, blinking PRESS START; static under reduced motion/flash).
 * Dismisses cleanly on any confirm input (keyboard Enter/Space/Z/F, click/tap, or Gamepad A/X/Start).
 */
export function V8AttractScreen({ onDismiss }: V8AttractScreenProps) {
  const touch = useTouchLayout();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const startBtnRef = useRef<HTMLButtonElement | null>(null);
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;
  useModalFocusTrap(dialogRef, true);
  // One curtain, one dismissal: a click, key and pad press can all land before it unmounts.
  const dismissedRef = useRef(false);
  const dismiss = useCallback((): void => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    onDismissRef.current();
  }, []);

  useEffect(() => {
    startBtnRef.current?.focus({ preventScroll: true });
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      if (!ATTRACT_CONFIRM_CODES.has(e.code)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      dismiss();
    };
    window.addEventListener('keydown', onKeyDown, true);

    // Poll standard gamepad confirm / start buttons (A=0, X=2, Start=9) on rising edge
    let rafId = 0;
    const prevPressed = new Map<number, boolean>();
    const pollGamepad = (): void => {
      const pads = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
        ? navigator.getGamepads()
        : [];
      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i];
        if (!pad?.connected) {
          prevPressed.delete(i);
          continue;
        }
        const { pressed } = normalizeNavGamepad(pad);
        const down = pressed(0) || pressed(2) || pressed(9);
        const wasDown = prevPressed.get(i) ?? true; // ignore buttons held prior to mount
        prevPressed.set(i, down);
        if (down && !wasDown) {
          dismiss();
          return;
        }
      }
      rafId = window.requestAnimationFrame(pollGamepad);
    };
    rafId = window.requestAnimationFrame(pollGamepad);

    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.cancelAnimationFrame(rafId);
    };
  }, [dismiss]);

  return (
    <div
      ref={dialogRef}
      className="fs-v8-attract"
      data-testid="v8-attract-screen"
      role="dialog"
      aria-modal="true"
      aria-label="Fire Sharker"
      onClick={dismiss}
    >
      <div className="fs-v8-attract-art" aria-hidden="true">
        <V8HeroLayers />
      </div>
      <div className="fs-v8-attract-ui">
        <div className="fs-v8-attract-top">
          <V8TitleLogo testId="v8-attract-logo" />
        </div>
        <div className="fs-v8-attract-bottom">
          <button
            ref={startBtnRef}
            type="button"
            className="fs-v8-press-start"
            data-testid="v8-attract-press-start"
            onClick={(e) => {
              e.stopPropagation();
              dismiss();
            }}
          >
            PRESS START
          </button>
          <span className="fs-v8-attract-hint">{touch ? 'TAP TO START' : 'ENTER · SPACE · CLICK OR GAMEPAD A'}</span>
          <span className="fs-v8-attract-meta">
            1P SOLO · 2P CO-OP<span> · </span>
            {CONTENT_REGISTRY.sectorOrder.length}-SECTOR &amp; CLASSIC {CLASSIC_SECTOR_ORDER.length}-STAGE
          </span>
        </div>
      </div>
    </div>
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
 * Heroic 56×38 integer-scaled 3/4 Flight Deck portrait bay for aircraft cards, labelled with the plane name
 * and hitbox radius for assistive tech. Shows P2 white/steel+cyan when P2 selects a card, or both P1 crimson + P2 wingman when both co-op pilots select the same card.
 */
export function V8PlaneBay({ weaponId, coop, p1Here, p2Here, active }: V8PlaneBayProps) {
  const plane = WEAPON_PLANES[weaponId];
  const portraits = DECK_PORTRAIT_URLS[weaponId];
  const showDual = coop && p1Here && p2Here;
  const showP2Only = coop && p2Here && !p1Here;
  const primarySrc = showP2Only ? portraits.p2 : portraits.p1;
  const schemeTag = showDual ? 'p1+p2' : showP2Only ? 'p2' : 'p1';
  return (
    <div
      className={cx('fs-v8-plane-bay', active && 'is-active', showDual && 'is-dual', showP2Only && 'is-p2')}
      data-testid={`plane-sprite-${weaponId}`}
      data-pilot-scheme={schemeTag}
      role="img"
      aria-label={`${plane.displayName} — hitbox ${(plane.hitboxRadiusFx / FX_SCALE).toFixed(2)} px`}
    >
      {showDual && (
        <img
          className="fs-v8-plane-sprite is-deck-portrait is-wingman-p2"
          src={portraits.p2}
          alt=""
          width={56}
          height={38}
          decoding="async"
        />
      )}
      <img
        className="fs-v8-plane-sprite is-deck-portrait is-primary"
        data-testid={`schematic-${weaponId}`}
        data-plane={PLANE_HULLS[weaponId].shortKey}
        src={primarySrc}
        alt=""
        width={56}
        height={38}
        decoding="async"
      />
    </div>
  );
}
