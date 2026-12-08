// @vitest-environment jsdom
/**
 * Fire Sharker v0.7 Phase 5A — Overhaul ghost previews, ShipSchematic / StatBar craftsmanship & render polish.
 *
 *  1. `patternModel` Overhaul preview layer: card → N1 `FUSE` / N2 `ANCHOR` / N3 `ORBIT` / Capstone surge
 *     table parity with the 45-card catalog, highest-rank family picks, signatures, feature-level
 *     before/after deltas, and live `PatternSim` entities for every signature (deterministic, capped).
 *  2. `ShotPatternPreview` before/after ghost (`baseUpgradeMask` → `previewUpgradeMask`): DOM chip + data
 *     attributes, fillRect-only drawing, and zero change for legacy callers.
 *  3. `ShipSchematic` variants (full / deck / compact) keep the exact viewBox + DOM contract; `StatBar`
 *     clamped deltas.
 *  4. Render L7 / L5 polish: shield charge pips, graze under-track, calibration ticks, N1 fuse diamonds,
 *     N3 orbit ring tracks, nozzle-anchored afterburner dash trail.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Graphics } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLANE_HULLS } from '@content/planeHulls';
import type { WeaponId } from '@content/types';
import { ANCHOR_STATE, FUSE_MODE, SHOT_BEHAVIOR } from '@content/v07SimTypes';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import {
  UPGRADE_CAPSTONE_MASK,
  WEAPON_UPGRADES,
  WEAPON_UPGRADES_BY_WEAPON,
  isLegalUpgradeMask,
  type WeaponUpgradeId,
} from '@content/weaponUpgrades';
import { FX_SCALE } from '@sim/constants';
import { allocPlayerShot } from '@sim/state/pools';
import { INPUT_BIT, createWorldState, type WorldState } from '@sim/state/world';
import { effectiveGrazeRadiusFx } from '@sim/state/pilotStats';
import { PixiRenderer } from '@render/renderer';
import { dashTrailNozzles } from '@render/vfx';
import {
  BREACH_SURGE_PX,
  DRAGON_BREATH_FIRST_TICK,
  OVERHAUL_CARD_VISUALS,
  OVERHAUL_FEATURE,
  PREVIEW_PLAYER_X,
  PREVIEW_PLAYER_Y,
  PatternSim,
  RAIL_CANNON_FIRST_TICK,
  overhaulDelta,
  overhaulFamilyPicks,
  overhaulPreviewSpec,
  overhaulSignatures,
  patternFrameAt,
  previewBehaviorsForMask,
} from '@ui/viz/patternModel';
import { ShipSchematic, SCHEMATIC_VIEWBOX, fxToSchematicUnits, schematicVariant } from '@ui/viz/ShipSchematic';
import { ShotPatternPreview } from '@ui/viz/ShotPatternPreview';
import { StatBar, statDelta, statSegments } from '@ui/viz/StatBar';
import { createV07WorldInit } from '../sim/bots/campaignBots';

const WEAPONS: readonly WeaponId[] = WEAPON_PLANE_ORDER;
/** Rank bits: family `fi`, ranks I..`rank` (cumulative, legal progression). */
const fam = (fi: number, rank: number): number => ((1 << rank) - 1) << (fi * 3);
const cardBit = (id: WeaponUpgradeId): number => 1 << WEAPON_UPGRADES[id].bit;

// ─────────────────────────────────────────────────────────────────────────────
// 1. patternModel Overhaul preview layer
// ─────────────────────────────────────────────────────────────────────────────

describe('patternModel Overhaul preview layer (N1 FUSE · N2 ANCHOR · N3 ORBIT · Capstone surges)', () => {
  it('maps every fuse / anchor / orbit card of the 45-card catalog to its matching signature', () => {
    let cards = 0;
    for (const w of WEAPONS) {
      for (const id of WEAPON_UPGRADES_BY_WEAPON[w]) {
        cards++;
        const def = WEAPON_UPGRADES[id];
        const vis = OVERHAUL_CARD_VISUALS[id];
        if (def.primitive === 'fuse') expect(vis?.fuse, id).toBeDefined();
        if (def.primitive === 'anchor') expect(vis?.anchor, id).toBeDefined();
        if (def.primitive === 'orbit') expect(vis?.orbit, id).toBeDefined();
        if (def.primitive === 'standard') {
          expect(vis?.anchor, id).toBeUndefined();
          expect(vis?.orbit, id).toBeUndefined();
        }
        if (vis?.surge !== undefined) expect(def.isCapstone, `${id} surge must be a Capstone`).toBe(true);
      }
    }
    expect(cards).toBe(45);
    const surges = Object.entries(OVERHAUL_CARD_VISUALS)
      .filter(([, v]) => v?.surge !== undefined)
      .map(([id, v]) => [id, v!.surge]);
    expect(Object.fromEntries(surges)).toEqual({
      wu_spread_buckshot_3: 'breach_cannon',
      wu_flame_lance_3: 'sunspear',
      wu_beam_rail_3: 'rail_cannon',
      wu_seeker_macross_3: 'mirv_circus',
      wu_flamer_dragon_3: 'dragon_breath',
    });
  });

  it('reads the highest owned rank per family (params are cumulative) and ignores bits outside 0..8', () => {
    const picks = overhaulFamilyPicks('wpn_spread', fam(0, 2) | fam(2, 3) | (1 << 12));
    expect(picks.map((p) => p.card.id)).toEqual(['wu_spread_flak_2', 'wu_spread_ricochet_3']);
    expect(overhaulFamilyPicks('wpn_beam', 0)).toEqual([]);
    // Pierce is no longer double-counted across cumulative ranks.
    const pierce = previewBehaviorsForMask('wpn_spread', fam(1, 2)).filter((b) => b.kind === 'pierce');
    expect(pierce).toEqual([{ kind: 'pierce', extraTargets: 1 }]);
    // Fuse families draw their own children: no generic shrapnel for FLAK.
    expect(previewBehaviorsForMask('wpn_spread', fam(0, 1)).some((b) => b.kind === 'shrapnel')).toBe(false);
    // Non-fuse kill bursts (Cinder Burst) keep the generic shrapnel flourish.
    expect(previewBehaviorsForMask('wpn_flame', fam(1, 2)).some((b) => b.kind === 'shrapnel')).toBe(true);
  });

  it('labels signatures N1 → N2 → N3 → CAPSTONE with ≤ 17-char compact chips', () => {
    const sigs = overhaulSignatures('wpn_flamer', fam(0, 3) | fam(1, 3));
    expect(sigs.map((s) => s.tag)).toEqual(['N1_FUSE', 'N2_ANCHOR', 'N3_ORBIT']);
    expect(sigs.map((s) => s.label)).toEqual(['N1 FUSE · SUPERNOVA', 'N2 ANCHOR · FLARE', 'N3 ORBIT · WHIRLS']);
    for (const w of WEAPONS) {
      for (let mask = 0; mask <= 0x1ff; mask++) {
        if (!isLegalUpgradeMask(mask)) continue;
        for (const s of overhaulSignatures(w, mask)) expect(s.short.length, `${w} ${s.short}`).toBeLessThanOrEqual(17);
      }
    }
    expect(overhaulSignatures('wpn_beam', fam(0, 3)).map((s) => s.short)).toEqual(['CAP RAIL CANNON']);
  });

  it('before/after deltas are feature-level: a rank step only highlights what actually changes', () => {
    // FLAK I → II: fuse variant burst → airburst.
    const flak = overhaulDelta('wpn_spread', fam(0, 1), fam(0, 2));
    expect(flak.changedFamilies).toBe(0b001);
    expect(flak.addedMask).toBe(cardBit('wu_spread_flak_2'));
    expect(flak.newFeatures).toBe(OVERHAUL_FEATURE.fuse);
    expect(flak.addedSignatures.map((s) => s.label)).toEqual(['N1 FUSE · AIRBURST']);
    // RICOCHET II → III: orbit blades + 2nd wall bounce; the +2 outer darts are unchanged (not re-highlighted).
    const blades = overhaulDelta('wpn_spread', fam(2, 2), fam(2, 3));
    expect(blades.newFeatures & OVERHAUL_FEATURE.orbit).not.toBe(0);
    expect(blades.newFeatures & OVERHAUL_FEATURE.lanes).not.toBe(0);
    expect(blades.newFeatures & OVERHAUL_FEATURE.extra).toBe(0);
    // Standard card with no visual signature: family changes, chip falls back to the card title.
    const ramp = overhaulDelta('wpn_beam', fam(0, 1), fam(0, 2));
    expect(ramp.changedFamilies).toBe(0b001);
    expect(ramp.addedSignatures).toEqual([]);
    expect(ramp.addedCards.map((c) => c.id)).toEqual(['wu_beam_rail_2']);
    // Identity
    const none = overhaulDelta('wpn_seeker', fam(1, 2), fam(1, 2));
    expect([none.changedFamilies, none.newFeatures, none.addedMask]).toEqual([0, 0, 0]);
    // Capstone surge
    const sun = overhaulDelta('wpn_flame', fam(2, 2), fam(2, 3));
    expect(sun.newFeatures & OVERHAUL_FEATURE.surge).not.toBe(0);
    expect(sun.addedSignatures.map((s) => s.tag)).toEqual(['CAPSTONE']);
  });

  it('mask 0 is the exact identity of the legacy emitter (no Overhaul entities, base-lane features only)', () => {
    for (const w of WEAPONS) {
      const spec = overhaulPreviewSpec(w, 0);
      expect([spec.coneBps, spec.speedBps, spec.fuse, spec.anchor, spec.orbit, spec.surge]).toEqual([10_000, 10_000, null, null, null, null]);
      const a = new PatternSim({ weaponId: w, level: 6 }).advance(120);
      const b = new PatternSim({ weaponId: w, level: 6, upgradeMask: 0 }).advance(120);
      expect(patternFrameAt({ weaponId: w, level: 6 }, 120)).toEqual(patternFrameAt({ weaponId: w, level: 6, upgradeMask: 0 }, 120));
      expect(a.shots.map((s) => [s.x, s.y, s.kind])).toEqual(b.shots.map((s) => [s.x, s.y, s.kind]));
      expect(a.anchors).toEqual([]);
      expect(a.orbiters()).toEqual([]);
      for (const s of a.shots) {
        expect(['fuse_child', 'fuse_orb', 'rail_slug', 'overhaul_dart']).not.toContain(s.kind);
        expect(s.feature === OVERHAUL_FEATURE.lanes || s.feature === OVERHAUL_FEATURE.behavior, w).toBe(true);
      }
    }
  });

  /** Run a sim, returning every shot kind / spark kind seen and the peak anchor & orbiter counts. */
  const observe = (weaponId: WeaponId, upgradeMask: number, ticks = 240) => {
    const sim = new PatternSim({ weaponId, level: 6, upgradeMask });
    const shotKinds = new Set<string>();
    const sparkKinds = new Set<string>();
    let maxAnchors = 0;
    let maxOrbiters = 0;
    let maxChildren = 0;
    for (let t = 0; t < ticks; t++) {
      sim.step();
      for (const s of sim.shots) shotKinds.add(s.kind);
      for (const sp of sim.sparks) sparkKinds.add(sp.kind);
      maxAnchors = Math.max(maxAnchors, sim.anchors.length);
      maxOrbiters = Math.max(maxOrbiters, sim.orbiters().length);
      maxChildren = Math.max(maxChildren, sim.shots.filter((s) => s.kind === 'fuse_child').length);
    }
    return { sim, shotKinds, sparkKinds, maxAnchors, maxOrbiters, maxChildren };
  };

  it('N1 FUSE: burst / airburst / cluster nodes, plume & split fans, MIRV and supernova all spawn capped children', () => {
    const cases: readonly (readonly [WeaponId, number, string])[] = [
      ['wpn_spread', fam(0, 1), 'fuse_pop'],
      ['wpn_spread', fam(0, 2), 'fuse_pop'],
      ['wpn_spread', fam(0, 3), 'cluster_blast'],
      ['wpn_flame', fam(2, 2), 'plume'],
      ['wpn_beam', fam(2, 2), 'fuse_pop'],
      ['wpn_seeker', fam(0, 3), 'fuse_pop'],
      ['wpn_flamer', fam(1, 2), 'fuse_pop'],
    ];
    for (const [w, mask, spark] of cases) {
      const o = observe(w, mask);
      const tag = `${w} ${mask.toString(2)}`;
      expect(o.sparkKinds.has(spark), tag).toBe(true);
      expect(o.shotKinds.has('fuse_child'), tag).toBe(true);
      const cap = overhaulPreviewSpec(w, mask).fuse!.card.params.subShotCap ?? 24;
      expect(o.maxChildren, tag).toBeLessThanOrEqual(cap);
      // Children never re-fuse (genDepth = 1).
      for (const s of o.sim.shots) if (s.kind === 'fuse_child') expect(s.fused).toBe(true);
    }
    // Plasma Bolt / Supernova fire a dedicated fuse orb on their everyNth volley.
    expect(observe('wpn_flame', fam(2, 2)).shotKinds.has('fuse_orb')).toBe(true);
    expect(observe('wpn_flamer', fam(1, 2)).shotKinds.has('fuse_orb')).toBe(true);
  });

  it('N2 ANCHOR: slag / tesla / beacon / flare zones plant, pulse and respect the 4-anchor cap', () => {
    const cases: readonly (readonly [WeaponId, number, string])[] = [
      ['wpn_flame', fam(0, 2), 'slag'],
      ['wpn_flame', fam(0, 3), 'slag'],
      ['wpn_beam', fam(1, 3), 'tesla'],
      ['wpn_seeker', fam(1, 3), 'beacon'],
      ['wpn_flamer', fam(1, 3), 'flare'],
    ];
    for (const [w, mask, variant] of cases) {
      const o = observe(w, mask, 360);
      const spec = overhaulPreviewSpec(w, mask).anchor!;
      expect(spec.variant).toBe(variant);
      expect(o.maxAnchors, `${w} ${variant}`).toBeGreaterThan(0);
      expect(o.maxAnchors, `${w} ${variant}`).toBeLessThanOrEqual(spec.cap);
      expect(o.sparkKinds.has('anchor_plant'), `${w} ${variant}`).toBe(true);
    }
    expect(observe('wpn_beam', fam(1, 3), 360).sparkKinds.has('tesla')).toBe(true);
    // Wildfire Furnace grows the slag zone 20 → 24 px and adds a 44 px burn leap.
    expect(overhaulPreviewSpec('wpn_flame', fam(0, 2)).anchor!.radiusPx).toBe(20);
    expect(overhaulPreviewSpec('wpn_flame', fam(0, 3)).anchor).toMatchObject({ radiusPx: 24, leapPx: 44 });
  });

  it('N3 ORBIT: orbiters spin up to the 6-pip cap on the exact orbit radius around the ship', () => {
    const cases: readonly (readonly [WeaponId, number, string, number])[] = [
      ['wpn_spread', fam(2, 3), 'blades', 22],
      ['wpn_flame', fam(1, 3), 'aegis', 24],
      ['wpn_seeker', fam(2, 3), 'escort', 24],
      ['wpn_flamer', fam(0, 3), 'whirls', 28],
    ];
    for (const [w, mask, variant, rPx] of cases) {
      const o = observe(w, mask, 120);
      expect(o.sim.spec.orbit).toMatchObject({ variant, radiusPx: rPx, cap: 6 });
      expect(o.maxOrbiters).toBe(6);
      for (const orb of o.sim.orbiters()) {
        expect(Math.hypot(orb.x - PREVIEW_PLAYER_X, orb.y - PREVIEW_PLAYER_Y)).toBeCloseTo(rPx, 0);
      }
    }
  });

  it('Capstone surges: Sunspear lance, Rail Cannon slug, Dragon Breath wall, Breach Cannon cone', () => {
    // Sunspear trades the widest outer nozzle pair.
    const lance2 = new PatternSim({ weaponId: 'wpn_flame', level: 6, upgradeMask: fam(2, 2) }).advance(1);
    const sun = new PatternSim({ weaponId: 'wpn_flame', level: 6, upgradeMask: fam(2, 3) }).advance(1);
    expect(sun.sunspear).toBe(true);
    expect(lance2.shots.filter((s) => s.kind === 'flame').length - sun.shots.filter((s) => s.kind === 'flame').length).toBe(2);

    // Rail Cannon: 28 px/tick slug from RAIL_CANNON_FIRST_TICK, every 90 ticks, with a charge glint before.
    const rail = new PatternSim({ weaponId: 'wpn_beam', level: 6, upgradeMask: fam(0, 3) });
    rail.advance(RAIL_CANNON_FIRST_TICK - 6);
    expect(rail.railCharge).toBeGreaterThan(0);
    rail.advance(7);
    const slug = rail.shots.find((s) => s.kind === 'rail_slug');
    expect(slug?.vy).toBe(-28);
    expect(slug?.feature).toBe(OVERHAUL_FEATURE.surge);

    // Dragon Breath: locked-forward tendrils during [48, 120) mod 300.
    const dragon = new PatternSim({ weaponId: 'wpn_flamer', level: 6, upgradeMask: fam(2, 3) });
    dragon.advance(DRAGON_BREATH_FIRST_TICK - 1);
    expect(dragon.surgeActive).toBe(false);
    dragon.advance(2);
    expect(dragon.surgeActive).toBe(true);
    dragon.advance(20);
    const locked = dragon.shots.filter((s) => s.kind === 'flamer_sweep' && s.age < 10);
    expect(locked.length).toBeGreaterThan(0);
    for (const s of locked) {
      expect(s.feature).toBe(OVERHAUL_FEATURE.surge);
      expect(Math.abs(s.vx / s.vy)).toBeLessThan(0.07);
    }
    dragon.advance(72);
    expect(dragon.surgeActive).toBe(false);

    // Breach Cannon: cone tightens to 78% (outermost lane slope shrinks) and lanes are tagged reshaped.
    const slope = (mask: number) => {
      const sim = new PatternSim({ weaponId: 'wpn_spread', level: 6, upgradeMask: mask }).advance(1);
      return Math.max(...sim.shots.map((s) => Math.abs(s.vx / s.vy)));
    };
    expect(slope(fam(1, 3))).toBeLessThan(slope(fam(1, 2)) * 0.85);
    expect(BREACH_SURGE_PX).toBe(96);
  });

  it('extra lanes, wall bounces & determinism', () => {
    const base = new PatternSim({ weaponId: 'wpn_beam', level: 6 }).advance(1).shots.length;
    const refr = new PatternSim({ weaponId: 'wpn_beam', level: 6, upgradeMask: fam(2, 1) }).advance(1);
    expect(refr.shots.length).toBe(base + 2);
    expect(refr.shots.filter((s) => s.feature === OVERHAUL_FEATURE.extra)).toHaveLength(2);
    const bounce = new PatternSim({ weaponId: 'wpn_spread', level: 6, upgradeMask: fam(2, 1) });
    let banked = false;
    for (let t = 0; t < 90 && !banked; t++) {
      bounce.step();
      banked = bounce.shots.some((s) => s.bounces === 0 && s.lane < 98 && s.vx !== 0 && s.feature === OVERHAUL_FEATURE.lanes);
    }
    expect(banked).toBe(true);
    for (const w of WEAPONS) {
      const legal = [0x1ff & ~UPGRADE_CAPSTONE_MASK, fam(0, 3) | fam(1, 2), fam(2, 3) | fam(0, 2)];
      for (const mask of legal) {
        const a = new PatternSim({ weaponId: w, level: 6, upgradeMask: mask }).advance(200);
        const b = new PatternSim({ weaponId: w, level: 6, upgradeMask: mask }).advance(200);
        expect(a.shots.map((s) => [s.x, s.y, s.kind])).toEqual(b.shots.map((s) => [s.x, s.y, s.kind]));
        expect(a.anchors).toEqual(b.anchors);
      }
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. ShotPatternPreview before/after ghost
// ─────────────────────────────────────────────────────────────────────────────

describe('ShotPatternPreview before/after Overhaul ghost', () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
    root = null;
    host = null;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('marks before/after mode with compact ≥ 11 px chips and keeps legacy callers untouched', () => {
    const legacy = renderToStaticMarkup(createElement(ShotPatternPreview, { weaponId: 'wpn_spread', level: 3, upgradeMask: fam(0, 1), testId: 'x' }));
    expect(legacy).not.toContain('data-overhaul');
    expect(legacy).not.toContain('fs-spp-ovh');

    const ba = renderToStaticMarkup(
      createElement(ShotPatternPreview, { weaponId: 'wpn_spread', level: 6, upgradeMask: fam(0, 1), previewUpgradeMask: fam(0, 2), testId: 'ba' }),
    );
    expect(ba).toContain('data-overhaul="before-after"');
    expect(ba).toContain('data-overhaul-new="N1_FUSE"');
    expect(ba).toContain('data-testid="ba-ovh"');
    expect(ba).toContain('>+ N1 AIRBURST</i>');
    expect(ba).toContain('overhaul preview adds N1 FUSE · AIRBURST');

    // baseUpgradeMask wins over upgradeMask; capstones render a CAPSTONE chip.
    const cap = renderToStaticMarkup(
      createElement(ShotPatternPreview, { weaponId: 'wpn_flamer', level: 6, upgradeMask: 0, baseUpgradeMask: fam(2, 2), previewUpgradeMask: fam(2, 3) }),
    );
    expect(cap).toContain('data-tag="CAPSTONE"');
    expect(cap).toContain('CAP DRAGON BREATH');

    // Identity preview: before-after mode but no chip.
    const same = renderToStaticMarkup(createElement(ShotPatternPreview, { weaponId: 'wpn_beam', level: 6, baseUpgradeMask: 0b011, previewUpgradeMask: 0b011 }));
    expect(same).toContain('data-overhaul="before-after"');
    expect(same).not.toContain('fs-spp-ovh');
  });

  it('draws every weapon × signature with fillRect only (live + static) on a minimal Canvas2D stub', () => {
    const fillRect = vi.fn();
    const fakeCtx = { setTransform: vi.fn(), fillRect, imageSmoothingEnabled: false, fillStyle: '', globalAlpha: 1 } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(fakeCtx as never);
    const raf = vi.fn(() => 1);
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const origUa = navigator.userAgent;
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Chromium' });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    try {
      for (const w of WEAPONS) {
        for (const [base, prev] of [
          [0, fam(0, 3)],
          [fam(1, 2), fam(1, 3)],
          [fam(2, 2), fam(2, 3)],
        ] as const) {
          for (const reducedFlash of [false, true]) {
            fillRect.mockClear();
            act(() =>
              root!.render(createElement(ShotPatternPreview, { weaponId: w, level: 6, baseUpgradeMask: base, previewUpgradeMask: prev, reducedFlash })),
            );
            expect(fillRect, `${w} ${prev.toString(2)} rf=${reducedFlash}`).toHaveBeenCalled();
          }
        }
      }
    } finally {
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: origUa });
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. ShipSchematic & StatBar craftsmanship
// ─────────────────────────────────────────────────────────────────────────────

describe('ShipSchematic variants & StatBar clamped deltas', () => {
  it('full / deck / compact share the exact viewBox and true-scale hitbox; deck is socket-less with no grid or callouts', () => {
    for (const weaponId of WEAPONS) {
      const r = `r="${fxToSchematicUnits(WEAPON_PLANES[weaponId].hitboxRadiusFx)}"`;
      const full = renderToStaticMarkup(createElement(ShipSchematic, { weaponId }));
      const deck = renderToStaticMarkup(createElement(ShipSchematic, { weaponId, variant: 'deck' }));
      const compact = renderToStaticMarkup(createElement(ShipSchematic, { weaponId, compact: true }));
      for (const html of [full, deck, compact]) {
        expect(html).toContain(`viewBox="${SCHEMATIC_VIEWBOX}"`);
        expect(html).toContain('data-part="hitbox"');
        expect(html).toContain(r);
        expect(html).not.toContain('<text');
        expect(html).not.toMatch(/socket|hardpoint/i);
      }
      expect(full).toContain('data-variant="full"');
      expect(full).toContain('data-callout="propulsion"');
      expect(full).toContain('data-callout="pods"');
      expect(full).toContain('data-part="hitbox-reticle"');
      expect(deck).toContain('data-variant="deck"');
      expect(deck).not.toContain('data-callout');
      expect(deck).not.toContain('fs-bp-grid');
      for (const part of ['graze', 'propulsion', 'wing-pods', 'muzzle', 'canopy']) expect(deck).toContain(`data-part="${part}"`);
      expect(compact).toContain('data-variant="compact"');
      expect(compact).not.toContain('data-part="graze"');
      expect(compact).not.toContain('data-part="hitbox-reticle"');
    }
    expect(schematicVariant({ compact: true, variant: 'deck' })).toBe('compact');
    expect(schematicVariant({})).toBe('full');
  });

  it('StatBar deltas are computed on clamped segments (a preview past the cap never reads as a gain)', () => {
    expect(statDelta(1, 2, 2)).toEqual({ value: 1, preview: 2, delta: 1, clamped: false });
    expect(statDelta(2, 3, 2)).toEqual({ value: 2, preview: 2, delta: 0, clamped: true });
    expect(statDelta(1, -4, 5)).toEqual({ value: 1, preview: 0, delta: -1, clamped: true });
    expect(statDelta(3, null, 5)).toEqual({ value: 3, preview: 3, delta: 0, clamped: false });
    expect(statDelta(Number.NaN, 2, 5).value).toBe(0);
    expect(statSegments(2, 3, 2)).toEqual(['on', 'on']);

    const capped = renderToStaticMarkup(createElement(StatBar, { label: 'SHIELD', value: 2, preview: 3, segments: 2 }));
    expect(capped).toContain('is-clamped');
    expect(capped).not.toContain('has-gain');
    expect(capped).not.toContain('data-delta');
    expect(capped).toContain('data-value="2"');
    expect(capped).toContain('data-preview="3"');

    const gain = renderToStaticMarkup(createElement(StatBar, { label: 'SHIELD', value: 1, preview: 2, segments: 2, valueText: '+1' }));
    expect(gain).toContain('has-gain');
    expect(gain).toContain('data-delta="+1"');
    expect(gain).toContain('aria-valuetext="1 → 2"');
    const loss = renderToStaticMarkup(createElement(StatBar, { label: 'CAP RATE', value: 3, preview: 2 }));
    expect(loss).toContain('has-loss');
    expect(loss).toContain('data-delta="-1"');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Render L7 / L5 polish
// ─────────────────────────────────────────────────────────────────────────────

describe('Render polish: L7 shield pips / graze under-track / calibration ticks, L5 N1 diamonds & N3 orbit tracks', () => {
  const RS = 2;
  const makeWorld = (p1: WeaponId, p2: WeaponId | null): WorldState => {
    const world = createWorldState({
      ...createV07WorldInit({
        contentHash: 1,
        seed: 0x5a5a,
        mode: p2 ? 'coop' : 'solo',
        sectorId: 'sec_1_emerald_foothills',
        weapons: [p1, p2],
        startWeaponLevel: 1,
        initialAutofire: [true, true],
      }),
      sectorIndex: 0,
    });
    world.timeline.takeoffTicksRemaining = 0;
    world.players.forEach((p, i) => {
      if (!p.active) return;
      p.status = 'Alive';
      p.x = p.prevX = (90 + i * 90) * FX_SCALE;
      p.y = p.prevY = 300 * FX_SCALE;
      p.prevInputMask = 0;
      p.iFrames = 0;
    });
    return world;
  };

  interface Priv {
    hitboxGraphics: Graphics;
    fxGraphics: Graphics;
    drawHitboxes(world: Readonly<WorldState>, alpha: number): void;
    drawOverhaulPrimitives(world: Readonly<WorldState>, alpha: number): void;
  }

  const spyAll = (g: Graphics) => {
    const names = ['circle', 'arc', 'rect', 'poly', 'fill', 'stroke', 'moveTo', 'lineTo'] as const;
    type Spy = { mock: { calls: unknown[][] }; mockRestore(): void };
    const host = g as unknown as Record<string, (...args: unknown[]) => unknown>;
    const spies = new Map<string, Spy>(names.map((n) => [n, vi.spyOn(host, n) as unknown as Spy]));
    return {
      calls: (n: (typeof names)[number]) => spies.get(n)!.mock.calls,
      restore: () => spies.forEach((s) => s.mockRestore()),
    };
  };

  it('1 vs 2 shield charges read at a glance: one crisp charge pip per held charge on the ring apex', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeWorld('wpn_flame', 'wpn_seeker');
      world.players[0]!.shieldCharges = 2;
      world.players[1]!.shieldCharges = 1;
      const priv = renderer as unknown as Priv;
      const s = spyAll(priv.hitboxGraphics);
      priv.drawHitboxes(world, 1);
      const rects = s.calls('rect');
      s.restore();
      expect(rects).toHaveLength(3);
      for (const [, , w, h] of rects) expect([w, h]).toEqual([2 * RS, 2 * RS]);
      const ring = (wid: WeaponId) => Math.max(13, PLANE_HULLS[wid].halfSpanPx + 3);
      // Bulwark pips sit above ring 2, the Wasp pip above ring 1 — always on the 12 o'clock apex.
      expect(rects[0]![1]).toBe(300 * RS - (ring('wpn_flame') + 2) * RS - RS);
      expect(rects[2]![1]).toBe(300 * RS - ring('wpn_seeker') * RS - RS);
    } finally {
      renderer.dispose();
    }
  });

  it('FOCUS graze ring gets a dark under-track circle beneath its 16 dashes; the calibration pulse adds 4 converging ticks', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeWorld('wpn_beam', null);
      const p = world.players[0]!;
      p.shieldCharges = 0;
      p.prevInputMask = INPUT_BIT.FOCUS;
      const priv = renderer as unknown as Priv;
      let s = spyAll(priv.hitboxGraphics);
      priv.drawHitboxes(world, 1);
      const grazeR = (effectiveGrazeRadiusFx(p) / FX_SCALE) * RS;
      expect(s.calls('circle').some(([, , r]) => r === grazeR)).toBe(true);
      expect(s.calls('arc')).toHaveLength(16);
      s.restore();

      p.prevInputMask = 0;
      renderer.vfx.triggerHitboxCalibration(0);
      s = spyAll(priv.hitboxGraphics);
      priv.drawHitboxes(world, 1);
      // 4 calibration ticks (+ 0 focus bracket strokes while unfocused).
      expect(s.calls('moveTo')).toHaveLength(4);
      expect(s.calls('lineTo')).toHaveLength(4);
      s.restore();
    } finally {
      renderer.dispose();
    }
  });

  it('N1 fuse primaries draw a diamond + fuse spark; N3 orbiters draw a dashed ring track at their orbit radius', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeWorld('wpn_spread', null);
      const pilot = world.players[0]!;
      const fuseIdx = allocPlayerShot(world);
      const fuse = world.pools.playerShots[fuseIdx]!;
      Object.assign(fuse, {
        weaponId: 'wpn_spread',
        pilot: 0,
        x: 120 * FX_SCALE,
        y: 150 * FX_SCALE,
        vx: 0,
        vy: -2_048,
        shotBehavior: SHOT_BEHAVIOR.FUSE,
        genDepth: 0,
        fuseMode: FUSE_MODE.TIMER,
      });
      const orbIdx = allocPlayerShot(world);
      const orb = world.pools.playerShots[orbIdx]!;
      Object.assign(orb, {
        weaponId: 'wpn_spread',
        pilot: 0,
        x: pilot.x + 5_632,
        y: pilot.y,
        shotBehavior: SHOT_BEHAVIOR.ORBIT,
        anchorState: ANCHOR_STATE.FLYING,
        orbitRadiusFx: 5_632,
      });
      const priv = renderer as unknown as Priv;
      const s = spyAll(priv.fxGraphics);
      priv.drawOverhaulPrimitives(world, 1);
      const polys = s.calls('poly');
      const arcs = s.calls('arc');
      s.restore();
      expect(polys).toHaveLength(1);
      expect((polys[0]![0] as number[]).length).toBe(8); // 4-vertex diamond
      expect(arcs).toHaveLength(12);
      for (const [x, y, r] of arcs) expect([x, y, r]).toEqual([90 * RS, 300 * RS, (5_632 / FX_SCALE) * RS]);
      // The per-frame orbit accumulator resets: no orbiters → no track next frame.
      orb.active = false;
      const s2 = spyAll(priv.fxGraphics);
      priv.drawOverhaulPrimitives(world, 1);
      expect(s2.calls('arc')).toHaveLength(0);
      s2.restore();
    } finally {
      renderer.dispose();
    }
  });

  it('afterburner dash trail anchors on each plane’s real nozzles (mirror-symmetric, aft of the hitbox, inside the sprite)', () => {
    for (const w of WEAPONS) {
      const [a, b] = dashTrailNozzles(w);
      const hull = PLANE_HULLS[w];
      expect(a[0], w).toBeCloseTo(-b[0], 6);
      expect(a[1], w).toBe(b[1]);
      expect(a[1], w).toBeGreaterThan(0);
      expect(Math.abs(a[0]), w).toBeLessThanOrEqual(hull.halfSpanPx);
      expect(a[1], w).toBeLessThanOrEqual(hull.size2x[1] / 4 + 1);
    }
  });
});
