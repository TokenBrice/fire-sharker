// @vitest-environment jsdom
/**
 * Fire Sharker v0.7 Phase 5A — Overhaul ghost previews, ShipSchematic / StatBar craftsmanship & render polish.
 *
 *  1. `patternModel` Overhaul preview layer. Refit v2 Wave 1 gate: no card is modeled yet (every legal mask
 *     previews the bare tier); highest-rank family picks and card-level before/after deltas still hold.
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
import { WEAPONS as WEAPONS_TABLE } from '@content/weapons';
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
import { V7_JET_EXHAUST } from '@render/sprites/v7PlanesJets';
import { dashTrailNozzles } from '@render/vfx';
import {
  OVERHAUL_CARD_VISUALS,
  OVERHAUL_FEATURE,
  PREVIEW_DIV,
  PREVIEW_PLAYER_X,
  PREVIEW_PLAYER_Y,
  PatternSim,
  beamCoreHalfWidth,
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
  // Refit v2 Wave 1 gate: the sim fires the bare tier for every card, so the preview models no card yet
  // (`src/ui/viz/overhauls/<weapon>.ts` hooks return an empty modeled mask; each weapon seat fills its own in W2).
  // Overhauls v3 Cyan Shrike: the preview models Wall-Bank's two side-wall bounces (Slipstream II / III, bits 4–5) and nothing else.
  const spreadWallBank = (w: WeaponId, mask: number): boolean => w === 'wpn_spread' && (mask & (1 << 4)) !== 0;
  it('Refit v2: bare-tier previews hold for unmodeled cards while modeled signatures match OVERHAUL_CARD_VISUALS', () => {
    // Modeled primitive visuals: Iron Bastion Drop Mines / Rolling Barrage (N2 anchor) & Aegis Flak Ring (N3 orbit),
    // Wasp Wingmate Link (N3 orbit), and Chakram Slipstream Wake (N2 anchor) & Wingmate Relay (N3 orbit).
    expect(Object.keys(OVERHAUL_CARD_VISUALS)).toEqual([
      'wu_flame_napalm_2',
      'wu_flame_napalm_3',
      'wu_flame_backdraft_3',
      'wu_seeker_escort_3',
      'wu_chakram_aegis_2',
      'wu_chakram_aegis_3',
    ]);
    for (const w of WEAPONS.filter((id) => id !== 'wpn_flame' && id !== 'wpn_flamer' && id !== 'wpn_seeker' && id !== 'wpn_chakram')) {
      const bare = patternFrameAt({ weaponId: w, level: 6 }, 90);
      for (let mask = 1; mask <= 0x1ff; mask++) {
        if (!isLegalUpgradeMask(mask)) continue;
        // W2 PL-7 models Prism Split / Mirror Walls (asserted below).
        if (w === 'wpn_beam' && (mask & (fam(1, 3) & ~fam(1, 1))) !== 0) continue;
        const spec = overhaulPreviewSpec(w, mask);
        const bounces = spreadWallBank(w, mask) ? { familyIndex: 1, count: 2 } : null;
        expect([spec.coneBps, spec.speedBps, spec.fuse, spec.anchor, spec.orbit, spec.surge, spec.extraLanes, spec.wallBounces], `${w} ${mask}`).toEqual([
          10_000, 10_000, null, null, null, null, null, bounces,
        ]);
        expect(spec.mask).toBe(mask);
        expect(overhaulSignatures(w, mask)).toEqual([]);
        expect(previewBehaviorsForMask(w, mask)).toEqual([]);
      }
      for (const mask of [fam(0, 3), fam(1, 3) | fam(2, 1), fam(2, 3) | fam(0, 2)]) {
        if (w === 'wpn_beam' && (mask & (fam(1, 3) & ~fam(1, 1))) !== 0) continue;
        const frame = patternFrameAt({ weaponId: w, level: 6, upgradeMask: mask }, 90);
        if (spreadWallBank(w, mask)) expect(frame, `${w} ${mask}`).not.toEqual(bare);
        else expect(frame, `${w} ${mask}`).toEqual(bare);
      }
    }
  });

  it('Roster v2 VX-5 Volt Wing-Pods: preserves cumulative Rank I params across II/III, alternates mixed windows, and models Wingmate Link (4 pods 40 px out)', () => {
    const ring = cardBit('wu_seeker_escort_3');
    const bare = patternFrameAt({ weaponId: 'wpn_seeker', level: 6 }, 90);
    for (let mask = 1; mask <= 0x1ff; mask++) {
      if (!isLegalUpgradeMask(mask)) continue;
      const spec = overhaulPreviewSpec('wpn_seeker', mask);
      const orbit = (mask & ring) !== 0;
      const hasVector1 = (mask & fam(0, 1)) !== 0;
      const hasWhip1 = (mask & fam(1, 1)) !== 0;
      const hasWhip2 = (mask & cardBit('wu_seeker_whip_2')) !== 0;
      expect([spec.coneBps, spec.speedBps, spec.fuse, spec.anchor, spec.surge, spec.extraLanes, spec.wallBounces], `${mask}`).toEqual([
        10_000, hasWhip1 ? 11_500 : 10_000, null, null, null, null, null,
      ]);
      expect(spec.orbit === null ? null : [spec.orbit.variant, spec.orbit.familyIndex, spec.orbit.radiusPx, spec.orbit.cap], `${mask}`).toEqual(
        orbit ? ['escort', 2, 40, 4] : null,
      );
      expect(overhaulSignatures('wpn_seeker', mask).map((sig) => sig.variant), `${mask}`).toEqual(orbit ? ['escort'] : []);
      const behaviors = previewBehaviorsForMask('wpn_seeker', mask).map((b) => b.kind);
      expect(behaviors.includes('pierce'), `${mask}`).toBe(hasVector1);
      expect(behaviors.includes('splash'), `${mask}`).toBe(hasWhip2);
    }
    // VECTOR and WHIP actively reshape Wing-Pod preview lanes relative to bare Lv 6.
    expect(patternFrameAt({ weaponId: 'wpn_seeker', level: 6, upgradeMask: fam(0, 3) }, 90)).not.toEqual(bare);
    expect(patternFrameAt({ weaponId: 'wpn_seeker', level: 6, upgradeMask: fam(1, 1) }, 90)).not.toEqual(bare);
    // Mixed VECTOR + WHIP build alternates focused and unfocused preview windows (never overlaps mutually exclusive states).
    const mixed = new PatternSim({ weaponId: 'wpn_seeker', level: 6, upgradeMask: fam(0, 2) | fam(1, 2) });
    expect(mixed.isFocusedPreview(10)).toBe(true);
    expect(mixed.isFocusedPreview(70)).toBe(false);
    // D-097 Option 1 Focus Lock: focused pods hold rigid relative offsets as the plane weaves.
    const focusLock = new PatternSim({ weaponId: 'wpn_seeker', level: 6, upgradeMask: fam(0, 1) });
    focusLock.advance(10);
    const offsetsA = focusLock.pods.map((pod) => pod.x - focusLock.playerX);
    focusLock.advance(15);
    const offsetsB = focusLock.pods.map((pod) => pod.x - focusLock.playerX);
    for (let k = 0; k < offsetsA.length; k++) expect(offsetsB[k]).toBeCloseTo(offsetsA[k]!, 5);
    // Wingmate Link (ESCORT III) adds 4 orbiting pods around the plane.
    expect(new PatternSim({ weaponId: 'wpn_seeker', level: 6, upgradeMask: fam(2, 3) | fam(0, 2) }).advance(120).orbiters()).toHaveLength(4);
    expect(new PatternSim({ weaponId: 'wpn_seeker', level: 6, upgradeMask: fam(2, 2) | fam(0, 3) }).advance(120).orbiters()).toEqual([]);
  });

  it('Roster v2 KX-6 Kinetic Chakram: preserves SAWLANCE I cone at II/III, keeps outbound 11 px/t & return bonuses sim-accurate, and models Wake + Relay', () => {
    const wake = cardBit('wu_chakram_aegis_2');
    const relay = cardBit('wu_chakram_aegis_3');
    const ricochet = cardBit('wu_chakram_slingshot_3');
    const bare = patternFrameAt({ weaponId: 'wpn_chakram', level: 6 }, 90);
    for (let mask = 1; mask <= 0x1ff; mask++) {
      if (!isLegalUpgradeMask(mask)) continue;
      const spec = overhaulPreviewSpec('wpn_chakram', mask);
      const hasSawlance1 = (mask & fam(0, 1)) !== 0;
      const hasWake = (mask & wake) !== 0;
      const hasRelay = (mask & relay) !== 0;
      const hasRicochet = (mask & ricochet) !== 0;
      expect(spec.coneBps, `${mask}`).toBe(hasSawlance1 ? 5_000 : 10_000);
      // Chakram outbound throws never inherit return-only or catch-conditional speedBps at rest.
      expect(spec.speedBps, `${mask}`).toBe(10_000);
      expect(spec.wallBounces, `${mask}`).toEqual(hasRicochet ? { familyIndex: 1, count: 2 } : null);
      expect(spec.anchor === null ? null : [spec.anchor.variant, spec.anchor.familyIndex, spec.anchor.radiusPx, spec.anchor.cap], `${mask}`).toEqual(
        hasWake ? ['vortex', 2, 28, 4] : null,
      );
      expect(spec.orbit === null ? null : [spec.orbit.variant, spec.orbit.familyIndex, spec.orbit.radiusPx, spec.orbit.cap], `${mask}`).toEqual(
        hasRelay ? ['relay', 2, 44, 4] : null,
      );
      const expectedSigs: string[] = [];
      if (hasWake) expectedSigs.push('vortex');
      if (hasRelay) expectedSigs.push('relay');
      expect(overhaulSignatures('wpn_chakram', mask).map((sig) => sig.variant), `${mask}`).toEqual(expectedSigs);
    }
    // Verify exact Chakram speeds: SAWLANCE I throws at 11 px/t (0 catches) and returns at 8.5 * 1.15 = 9.775 px/t;
    // SAWLANCE II/III keep the halved focused fan; SLINGSHOT II/III throw at 11 px/t with 0 catches.
    const lanceSim = new PatternSim({ weaponId: 'wpn_chakram', level: 6, upgradeMask: fam(0, 1) }).advance(1);
    expect(lanceSim.shots.length).toBeGreaterThan(0);
    expect(lanceSim.shots[0]!.speed).toBeCloseTo(11, 5);
    const lanceRet = new PatternSim({ weaponId: 'wpn_chakram', level: 6, upgradeMask: fam(0, 1) });
    let measuredReturnSpeed = 0;
    for (let t = 0; t < 60 && measuredReturnSpeed === 0; t++) {
      lanceRet.step();
      const returning = lanceRet.shots.find((s) => s.returnPhase === 2);
      if (returning) measuredReturnSpeed = Math.hypot(returning.vx, returning.vy);
    }
    expect(measuredReturnSpeed).toBeCloseTo(8.5 * 1.15, 2);

    const chainSim = new PatternSim({ weaponId: 'wpn_chakram', level: 6, upgradeMask: fam(1, 2) }).advance(1);
    expect(chainSim.shots[0]!.speed).toBeCloseTo(11, 5);
    const ricoSim = new PatternSim({ weaponId: 'wpn_chakram', level: 6, upgradeMask: fam(1, 3) }).advance(1);
    expect(ricoSim.shots[0]!.speed).toBeCloseTo(11, 5);

    // Base hover is 3 ticks (sim parity).
    const baseSim = new PatternSim({ weaponId: 'wpn_chakram', level: 1 });
    let hoverTicksObserved = 0;
    for (let t = 0; t < 60; t++) {
      baseSim.step();
      const s0 = baseSim.shots[0];
      if (s0 && s0.returnPhase === 1) {
        hoverTicksObserved = s0.apexTicks;
        break;
      }
    }
    expect(hoverTicksObserved).toBe(3);

    // Mixed SAWLANCE + SLINGSHOT alternates focused and unfocused windows cleanly.
    const mixed = new PatternSim({ weaponId: 'wpn_chakram', level: 6, upgradeMask: fam(0, 2) | fam(1, 2) });
    expect(mixed.isFocusedPreview(10)).toBe(true);
    expect(mixed.isFocusedPreview(70)).toBe(false);

    expect(patternFrameAt({ weaponId: 'wpn_chakram', level: 6, upgradeMask: fam(0, 1) }, 90)).not.toEqual(bare);
    expect(patternFrameAt({ weaponId: 'wpn_chakram', level: 6, upgradeMask: fam(1, 3) }, 90)).not.toEqual(bare);
    expect(new PatternSim({ weaponId: 'wpn_chakram', level: 6, upgradeMask: fam(2, 3) | fam(0, 2) }).advance(120).orbiters()).toHaveLength(4);
    expect(new PatternSim({ weaponId: 'wpn_chakram', level: 6, upgradeMask: fam(2, 2) | fam(0, 3) }).advance(120).orbiters()).toEqual([]);
  });

  it('Kinetic Chakram PatternSim parity: fractional Tempo cadence at Lv 6, 10t catch cooldown, core-drop -1 penalty, and 24t stepped decay', () => {
    // 0. Natural preview weave catches returning core discs at Lv 1..6 and holds live Tempo stacks for Lv 6 SLINGSHOT I–III by tick 110.
    for (const lv of [1, 2, 3, 4, 5, 6] as const) {
      const sim = new PatternSim({ weaponId: 'wpn_chakram', level: lv });
      let sawCatch = false;
      for (let t = 0; t < 120; t++) {
        sim.step();
        if (sim.sparks.some((sp) => sp.kind === 'catch_glint')) sawCatch = true;
      }
      expect(sawCatch, `wpn_chakram Lv ${lv} catch_glint`).toBe(true);
    }
    expect(new PatternSim({ weaponId: 'wpn_chakram', level: 6, upgradeMask: fam(1, 3) }).advance(110).catchChainStacks).toBeGreaterThan(0);

    // 1. Fractional base Tempo cadence (+2% per stack): at Lv 6 (base cd 8), 1 stack must shorten some volleys (never truncate to 0).
    const baseCdSim = new PatternSim({ weaponId: 'wpn_chakram', level: 6 });
    const tempoCdSim = new PatternSim({ weaponId: 'wpn_chakram', level: 6 });
    let baseVolleys = 0;
    let tempoVolleys = 0;
    for (let t = 0; t < 80; t++) {
      // Keep tempoCdSim at 1 stack without letting discs interfere with the cadence check.
      tempoCdSim.shots.length = 0;
      baseCdSim.shots.length = 0;
      tempoCdSim.catchChainStacks = 1;
      (tempoCdSim as unknown as { catchChainTicks: number }).catchChainTicks = 75;
      baseCdSim.step();
      tempoCdSim.step();
      if (baseCdSim.shots.length > 0) baseVolleys++;
      if (tempoCdSim.shots.length > 0) tempoVolleys++;
    }
    expect(tempoVolleys).toBeGreaterThan(baseVolleys);

    // 2. Twin returning core discs caught on the same tick respect the 10t gain cooldown (+1 stack, not +2).
    const twinSim = new PatternSim({ weaponId: 'wpn_chakram', level: 6 });
    twinSim.shots.length = 0;
    const makeReturningCore = (x: number, y: number, vx: number, vy: number) => ({
      x,
      y,
      vx,
      vy,
      speed: 8.5,
      baseSpeed: 11,
      firedFocused: false,
      age: 30,
      maxAge: 200,
      radius: 5,
      kind: 'chakram_disc' as const,
      lane: 0,
      shotClass: 1,
      tendrilIdx: -1,
      sweepSide: 0 as const,
      pierce: 99,
      homingTargetIdx: -1,
      trail: [],
      hit: new Set<number>(),
      family: -1,
      feature: OVERHAUL_FEATURE.lanes,
      fused: false,
      bounces: 0,
      returnPhase: 2 as const,
      apexTicks: 10,
      carrier: false,
    });
    twinSim.shots.push(
      makeReturningCore(twinSim.playerX, twinSim.playerY - 4, 0, 4),
      makeReturningCore(twinSim.playerX, twinSim.playerY - 4, 0, 4),
    );
    twinSim.step();
    expect(twinSim.catchChainStacks).toBe(1);

    // 3. Dropped core disc sailing past the bottom border deducts -1 Tempo stack (with 10t miss rate limit).
    const dropSim = new PatternSim({ weaponId: 'wpn_chakram', level: 6 });
    dropSim.shots.length = 0;
    dropSim.catchChainStacks = 3;
    (dropSim as unknown as { catchChainTicks: number }).catchChainTicks = 75;
    dropSim.shots.push(
      makeReturningCore(10, 366, 0, 8),
      makeReturningCore(20, 366, 0, 8),
    );
    dropSim.step();
    // Rate-limited to -1 per 10t (so twin dropped cores deduct 1, not 2).
    expect(dropSim.catchChainStacks).toBe(2);

    // 4. Stepped decay: after hold expires (75t base), stacks step down -1 every 24t instead of clearing all at once.
    const decaySim = new PatternSim({ weaponId: 'wpn_chakram', level: 6 });
    decaySim.catchChainStacks = 3;
    (decaySim as unknown as { catchChainTicks: number }).catchChainTicks = 75;
    for (let t = 0; t < 74; t++) {
      decaySim.shots.length = 0;
      decaySim.step();
    }
    expect(decaySim.catchChainStacks).toBe(3);
    decaySim.shots.length = 0;
    decaySim.step(); // tick 75: 3 -> 2, decay timer resets to 24t
    expect(decaySim.catchChainStacks).toBe(2);
    for (let t = 0; t < 23; t++) {
      decaySim.shots.length = 0;
      decaySim.step();
    }
    expect(decaySim.catchChainStacks).toBe(2);
    decaySim.shots.length = 0;
    decaySim.step(); // +24t: 2 -> 1
    expect(decaySim.catchChainStacks).toBe(1);
    for (let t = 0; t < 24; t++) {
      decaySim.shots.length = 0;
      decaySim.step();
    }
    expect(decaySim.catchChainStacks).toBe(0);
  });

  it('Shrike preview: Choke, Breach, Kinetic Fan and Flak preview the bare tier; Wall-Bank previews two bounces from Slipstream II on', () => {
    expect(overhaulPreviewSpec('wpn_spread', fam(1, 1)).wallBounces).toBeNull();
    for (const mask of [fam(1, 2), fam(1, 3), fam(1, 2) | fam(0, 3), fam(1, 2) | fam(2, 2)]) {
      expect(overhaulPreviewSpec('wpn_spread', mask).wallBounces, `${mask}`).toEqual({ familyIndex: 1, count: 2 });
      expect(overhaulPreviewSpec('wpn_spread', mask).speedBps, `${mask}`).toBe(10_000);
    }
    const d = overhaulDelta('wpn_spread', fam(1, 1), fam(1, 2));
    expect(d.addedCards.map((c) => c.id)).toEqual(['wu_spread_slipstream_2']);
  });

  it('Overhauls v4 HG-9 Iron Bastion (wpn_flame): targets flash Lv 1–6 inside hard cap, FLAK WALL widens/shoves/smokes, BARRAGE weaves/leans/drops 60t mines & links curtain, BASTION orbits 6 Aegis shields', () => {
    // 1. Dedicated target row sits inside every tier's hard flak wall (150–180 px) so shells flash targets at Lv 1–6.
    for (const lv of [1, 2, 3, 4, 5, 6] as const) {
      const sim = new PatternSim({ weaponId: 'wpn_flame', level: lv });
      let sawFlash = false;
      for (let t = 0; t < 40; t++) {
        sim.step();
        if (sim.targets.some((tgt) => tgt.flash > 0)) {
          sawFlash = true;
          break;
        }
      }
      expect(sawFlash, `wpn_flame Lv ${lv} target flash inside ${sim.hardRangeCapPx} px cap`).toBe(true);
    }

    // 2. Spec & primitive signatures across all legal Iron Bastion masks (slag signature reads DROP MINE).
    const dropMineBit = cardBit('wu_flame_napalm_2');
    const curtainBit = cardBit('wu_flame_napalm_3');
    const aegisBit = cardBit('wu_flame_backdraft_3');
    const bare = patternFrameAt({ weaponId: 'wpn_flame', level: 6 }, 90);
    for (let mask = 1; mask <= 0x1ff; mask++) {
      if (!isLegalUpgradeMask(mask)) continue;
      const spec = overhaulPreviewSpec('wpn_flame', mask);
      const flakWall = (mask & fam(0, 3)) !== 0;
      const hasMines = (mask & (dropMineBit | curtainBit)) !== 0;
      const hasAegis = (mask & aegisBit) !== 0;
      expect([spec.coneBps, spec.speedBps, spec.fuse, spec.surge, spec.extraLanes, spec.wallBounces], `${mask}`).toEqual([
        flakWall ? 13_500 : 10_000, 10_000, null, null, null, null,
      ]);
      expect(spec.reshapeFamily).toBe(flakWall ? 0 : -1);
      expect(spec.anchor === null ? null : [spec.anchor.variant, spec.anchor.familyIndex, spec.anchor.cap], `${mask}`).toEqual(
        hasMines ? ['slag', 1, 4] : null,
      );
      expect(spec.orbit === null ? null : [spec.orbit.variant, spec.orbit.familyIndex, spec.orbit.radiusPx, spec.orbit.cap], `${mask}`).toEqual(
        hasAegis ? ['aegis', 2, 56, 6] : null,
      );
      const sigs = overhaulSignatures('wpn_flame', mask);
      const expectedSigs: string[] = [];
      if (hasMines) expectedSigs.push('slag');
      if (hasAegis) expectedSigs.push('aegis');
      expect(sigs.map((s) => s.variant), `${mask}`).toEqual(expectedSigs);
      if (hasMines) {
        const mineSig = sigs.find((s) => s.variant === 'slag')!;
        expect(mineSig.label).toBe('N2 ANCHOR · DROP MINE');
        expect(mineSig.short).toBe('N2 DROP MINE');
      }
      const kinds = previewBehaviorsForMask('wpn_flame', mask).map((b) => b.kind);
      expect(kinds.includes('pierce'), `${mask}`).toBe(flakWall);
      const burns = (mask & fam(1, 3)) !== 0 || (mask & cardBit('wu_flame_lance_3')) !== 0 || hasAegis;
      expect(kinds.includes('burn'), `${mask}`).toBe(burns);
      const splashes = burns || (mask & fam(2, 3)) !== 0;
      expect(kinds.includes('splash'), `${mask}`).toBe(splashes);
    }

    // 3. FLAK WALL I widens focused cone; FLAK WALL II emits focused shove wave cue; FLAK WALL III emits 30 px smoke puff at wallY + 30 px.
    expect(patternFrameAt({ weaponId: 'wpn_flame', level: 6, upgradeMask: fam(0, 1) }, 90)).not.toEqual(bare);
    const shoveSim = new PatternSim({ weaponId: 'wpn_flame', level: 6, upgradeMask: fam(0, 2) });
    let sawShoveCue = false;
    for (let t = 0; t < 40; t++) {
      shoveSim.step();
      if (shoveSim.sparks.some((sp) => sp.kind === 'flak_wall' && sp.family === 0 && sp.r === 14)) sawShoveCue = true;
    }
    expect(sawShoveCue).toBe(true);

    const smokeSim = new PatternSim({ weaponId: 'wpn_flame', level: 6, upgradeMask: fam(0, 3) });
    const smokeWallY = PREVIEW_PLAYER_Y - smokeSim.hardRangeCapPx;
    let smokeSparkY: number | null = null;
    for (let t = 0; t < 30; t++) {
      smokeSim.step();
      const smoke = smokeSim.sparks.find((sp) => sp.kind === 'plume' && sp.family === 0 && sp.r === 30);
      if (smoke) smokeSparkY = smoke.y;
    }
    expect(smokeSparkY).toBe(smokeWallY + 30);

    // 4. BARRAGE I Recoil Strafe weaves playerX during unfocused flight, leans strafe-side flank shells proportionally,
    // keeps center 0° and trailing-side flank shells unleaned, and never applies moving +15% cadence while focused.
    expect(patternFrameAt({ weaponId: 'wpn_flame', level: 6, upgradeMask: fam(1, 1) }, 90)).not.toEqual(bare);
    const strafeSim = new PatternSim({ weaponId: 'wpn_flame', level: 6, upgradeMask: fam(1, 1) });
    let minX = strafeSim.playerX;
    let maxX = strafeSim.playerX;
    let sawStraightCenter = false;
    let sawStrafeSideLeanOnly = false;
    for (let t = 0; t < 160; t++) {
      strafeSim.step();
      minX = Math.min(minX, strafeSim.playerX);
      maxX = Math.max(maxX, strafeSim.playerX);
      const fresh = strafeSim.shots.filter((s) => s.kind === 'flame' && s.age === 1);
      if (fresh.length >= 3) {
        const center = fresh.find((s) => s.lane === 0);
        if (center && Math.abs(center.vx) < 1e-6) sawStraightCenter = true;
        const flanks = fresh.filter((s) => s.lane > 0);
        const minVx = Math.min(...flanks.map((s) => s.vx));
        const maxVx = Math.max(...flanks.map((s) => s.vx));
        // When leaning one side only, |maxVx| and |minVx| diverge asymmetrically while the trailing side stays anchored.
        if (Math.abs(Math.abs(maxVx) - Math.abs(minVx)) > 1.2) sawStrafeSideLeanOnly = true;
      }
    }
    expect(minX).toBeLessThan(PREVIEW_PLAYER_X - 20);
    expect(maxX).toBeGreaterThan(PREVIEW_PLAYER_X + 20);
    expect(sawStraightCenter).toBe(true);
    expect(sawStrafeSideLeanOnly).toBe(true);

    // Mixed FLAK WALL + BARRAGE build stays stationary during focused windows (ticks 0..59) with bare cooldown (no +15% cadence).
    const mixedFlame = new PatternSim({ weaponId: 'wpn_flame', level: 6, upgradeMask: fam(0, 1) | fam(1, 1) });
    const bareFlame = new PatternSim({ weaponId: 'wpn_flame', level: 6, upgradeMask: fam(0, 1) });
    let mixedVolleys = 0;
    let bareVolleys = 0;
    for (let t = 0; t < 55; t++) {
      mixedFlame.step();
      bareFlame.step();
      if (mixedFlame.shots.some((s) => s.age === 1)) mixedVolleys++;
      if (bareFlame.shots.some((s) => s.age === 1)) bareVolleys++;
    }
    expect(mixedVolleys).toBe(bareVolleys);

    // 5. Drop Mines (BARRAGE II) deploys mines at a 60t cadence along the weaving path at wallY + 24 px (never 4 stacked by tick 18!).
    const minesSim = new PatternSim({ weaponId: 'wpn_flame', level: 6, upgradeMask: fam(1, 2) });
    const mineWallY = PREVIEW_PLAYER_Y - minesSim.hardRangeCapPx;
    minesSim.advance(18);
    expect(minesSim.anchors).toHaveLength(0);
    minesSim.advance(122); // tick 140
    expect(minesSim.anchors.length).toBeGreaterThanOrEqual(2);
    for (const a of minesSim.anchors) expect(a.y).toBe(mineWallY + 24);
    const xs = minesSim.anchors.map((a) => a.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(24);
    expect(minesSim.ironCurtainLinks).toEqual([]);
    // Advancing past 5×60t recycles oldest mines cleanly while staying within cap 4.
    minesSim.advance(220);
    expect(minesSim.anchors.length).toBeLessThanOrEqual(4);

    // 6. Rolling Barrage (BARRAGE III) links deployed Drop Mines into a flak curtain.
    const curtainSim = new PatternSim({ weaponId: 'wpn_flame', level: 6, upgradeMask: fam(1, 3) });
    let sawCurtainLinkSpark = false;
    for (let t = 0; t < 150; t++) {
      curtainSim.step();
      if (curtainSim.sparks.some((sp) => sp.kind === 'leap' && sp.family === 1)) sawCurtainLinkSpark = true;
    }
    expect(curtainSim.anchors.length).toBeGreaterThanOrEqual(2);
    expect(curtainSim.ironCurtainLinks.length).toBe(curtainSim.anchors.length - 1);
    expect(sawCurtainLinkSpark).toBe(true);

    // 7. Aegis Flak Ring (BASTION III) spawns 6 orbiting flak shields.
    const aegisSim = new PatternSim({ weaponId: 'wpn_flame', level: 6, upgradeMask: fam(2, 3) }).advance(90);
    expect(aegisSim.orbiters()).toHaveLength(6);
    expect(new PatternSim({ weaponId: 'wpn_flame', level: 6, upgradeMask: fam(2, 2) }).advance(90).orbiters()).toEqual([]);
  });

  it('Overhauls v3 PL-7: Prism Split previews its two ±25° rays and Mirror Walls two wall bounces; rail and arc cards stay bare', () => {
    const split = cardBit('wu_beam_refr_2');
    const walls = cardBit('wu_beam_refr_3');
    expect(previewBehaviorsForMask('wpn_beam', fam(1, 2))).toEqual([{ kind: 'shrapnel', count: 2, spreadAng: 142 }]);
    const spec = overhaulPreviewSpec('wpn_beam', fam(1, 3) | fam(0, 1));
    expect(spec.wallBounces).toEqual({ familyIndex: 1, count: 2 });
    expect([spec.coneBps, spec.speedBps, spec.fuse, spec.anchor, spec.orbit, spec.surge, spec.extraLanes]).toEqual([10_000, 10_000, null, null, null, null, null]);
    for (const mask of [fam(0, 3), fam(1, 1), fam(2, 3), fam(0, 2) | fam(2, 2) | fam(1, 1)]) {
      expect(mask & (split | walls)).toBe(0);
      expect(previewBehaviorsForMask('wpn_beam', mask), `${mask}`).toEqual([]);
      expect(overhaulPreviewSpec('wpn_beam', mask).wallBounces, `${mask}`).toBeNull();
    }
  });

  // Overhauls v3: the preview flies a still, unfocused plane with no bomb, so it models the HYDRA family: Hydra
  // Steering's 50% wider flank sweep, and Wide Wings / Fire-Ring Whirls' burn flourish. Dragon and Nova preview the bare tier.
  it('Fire Shark models the Hydra family: a 50% wider flank sweep (+47 Ang) and the Wide Wings / Whirls burn flourish', () => {
    const hydra = cardBit('wu_flamer_hydra_1') | cardBit('wu_flamer_hydra_2') | cardBit('wu_flamer_hydra_3');
    const wideWings = cardBit('wu_flamer_hydra_2') | cardBit('wu_flamer_hydra_3');
    const bare = patternFrameAt({ weaponId: 'wpn_flamer', level: 6 }, 90);
    for (let mask = 1; mask <= 0x1ff; mask++) {
      if (!isLegalUpgradeMask(mask)) continue;
      const spec = overhaulPreviewSpec('wpn_flamer', mask);
      expect([spec.coneBps, spec.speedBps, spec.fuse, spec.anchor, spec.orbit, spec.surge, spec.extraLanes, spec.wallBounces], `${mask}`).toEqual([
        10_000, 10_000, null, null, null, null, null, null,
      ]);
      expect(spec.sweepArcBonusAng, `${mask}`).toBe((mask & hydra) !== 0 ? 47 : 0);
      expect(overhaulSignatures('wpn_flamer', mask)).toEqual([]);
      expect(previewBehaviorsForMask('wpn_flamer', mask), `${mask}`).toEqual((mask & wideWings) !== 0 ? [{ kind: 'burn' }] : []);
    }
    for (const mask of [fam(0, 3), fam(2, 3) | fam(0, 2)]) {
      expect(patternFrameAt({ weaponId: 'wpn_flamer', level: 6, upgradeMask: mask }, 90), `${mask}`).toEqual(bare);
    }
    // Hydra's flanks sweep out to 147 Ang (bare 100): the sweep lanes fan wider across the frame; the core lanes are unchanged.
    const spread = (mask: number): number => {
      let widest = 0;
      for (let t = 30; t <= 120; t += 3) {
        const xs = patternFrameAt({ weaponId: 'wpn_flamer', level: 6, upgradeMask: mask }, t)
          .filter((lane) => lane.kind === 'flamer_sweep')
          .map((lane) => lane.x);
        if (xs.length > 0) widest = Math.max(widest, Math.max(...xs) - Math.min(...xs));
      }
      return widest;
    };
    // (lanes leaving the 270 px playfield are culled, so the fan widens by tens of px, not by the full 47%).
    expect(spread(fam(1, 1) | fam(2, 2))).toBeGreaterThan(spread(0) + 10);
    const cores = (mask: number) => patternFrameAt({ weaponId: 'wpn_flamer', level: 6, upgradeMask: mask }, 90).filter((lane) => lane.kind === 'flamer_core');
    expect(cores(fam(1, 1))).toEqual(cores(0));
    expect(overhaulDelta('wpn_flamer', 0, fam(1, 1)).newFeatures & OVERHAUL_FEATURE.lanes).not.toBe(0);
  });

  it('family picks still read the highest owned rank per family (new Refit v2 ids) and ignore bits outside 0..8', () => {
    const picks = overhaulFamilyPicks('wpn_spread', fam(0, 2) | fam(2, 3) | (1 << 12));
    expect(picks.map((p) => p.card.id)).toEqual(['wu_spread_buckshot_2', 'wu_spread_flak_3']);
    expect(overhaulFamilyPicks('wpn_beam', 0)).toEqual([]);
    for (const w of WEAPONS) expect(overhaulFamilyPicks(w, 0x1ff).map((p) => p.card.id)).toEqual(WEAPON_UPGRADES_BY_WEAPON[w].filter((_, bit) => bit % 3 === 2));
  });

  it('before/after deltas still name the added cards but highlight no preview feature while cards are gated', () => {
    const d = overhaulDelta('wpn_spread', fam(0, 1), fam(0, 2));
    expect(d.changedFamilies).toBe(0b001);
    expect(d.addedMask).toBe(cardBit('wu_spread_buckshot_2'));
    expect(d.addedCards.map((c) => c.id)).toEqual(['wu_spread_buckshot_2']);
    expect(d.newFeatures).toBe(0);
    expect(d.addedSignatures).toEqual([]);
    expect(UPGRADE_CAPSTONE_MASK & d.addedMask).toBe(0);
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

    // Refit v2 Wave 1: cards preview the bare tier (no signature), so the chip falls back to the added card's title.
    const ba = renderToStaticMarkup(
      createElement(ShotPatternPreview, { weaponId: 'wpn_spread', level: 6, upgradeMask: fam(0, 1), previewUpgradeMask: fam(0, 2), testId: 'ba' }),
    );
    expect(ba).toContain('data-overhaul="before-after"');
    expect(ba).toContain('data-overhaul-new="STANDARD"');
    expect(ba).toContain('data-testid="ba-ovh"');
    expect(ba).toContain(WEAPON_UPGRADES.wu_spread_buckshot_2.title.toUpperCase());
    const cap = renderToStaticMarkup(
      createElement(ShotPatternPreview, { weaponId: 'wpn_flamer', level: 6, upgradeMask: 0, baseUpgradeMask: fam(2, 2), previewUpgradeMask: fam(2, 3) }),
    );
    expect(cap).toContain('data-overhaul-new="STANDARD"');
    expect(cap).not.toContain('data-tag="CAPSTONE"');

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
    // D-100 signature hull hues: Iron Bastion wears gunmetal + solar brass with zero cyan.
    const bastionSvg = renderToStaticMarkup(createElement(ShipSchematic, { weaponId: 'wpn_flame' }));
    expect(bastionSvg).toContain('stroke="#f2ca38"');
    expect(bastionSvg).not.toContain('#3fd6f0');
    expect(bastionSvg).not.toContain('#7fe6f7');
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
    const names = ['circle', 'arc', 'rect', 'poly', 'fill', 'stroke', 'moveTo', 'lineTo', 'closePath'] as const;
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

  it('draws one Fire-Ring guide at rest and tightens it behind the eased velocity', () => {
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      const world = makeWorld('wpn_flamer', null);
      const pilot = world.players[0];
      for (const offset of [-64, 32]) {
        Object.assign(world.pools.playerShots[allocPlayerShot(world)]!, {
          weaponId: 'wpn_flamer', pilot: 0, shotBehavior: SHOT_BEHAVIOR.ORBIT,
          x: pilot.x + offset * FX_SCALE, y: pilot.y, orbitRadiusFx: 48 * FX_SCALE,
        });
      }
      const priv = renderer as unknown as Priv;
      const speed = WEAPON_PLANES.wpn_flamer.moveSpeedFx;
      for (const [vx, center, radius] of [[0, 90, 48], [speed * 0.9, 61, 37.2], [speed, 58, 36]] as const) {
        pilot.overhaulRegs[2] = vx === 0 ? 0 : vx + 4_096 + 4_096 * 8_192;
        const spy = spyAll(priv.fxGraphics);
        priv.drawOverhaulPrimitives(world, 1);
        const arcs = spy.calls('arc');
        spy.restore();
        expect(arcs).toHaveLength(12);
        for (const [x, y, r] of arcs) {
          expect([x, y]).toEqual([center * RS, 300 * RS]);
          expect((r as number) / RS).toBeCloseTo(radius, 2);
        }
      }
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
      // Shrike draws its own dedicated live blade track in overhauls/spread.ts; use wpn_flame for the generic N3 ring.
      Object.assign(orb, {
        weaponId: 'wpn_flame',
        pilot: 0,
        x: pilot.x + 5_632,
        y: pilot.y,
        prevX: pilot.x + 5_632,
        prevY: pilot.y,
        shotBehavior: SHOT_BEHAVIOR.ORBIT,
        anchorState: ANCHOR_STATE.FLYING,
        orbitRadiusFx: 5_632,
      });
      const priv = renderer as unknown as Priv;
      const s = spyAll(priv.fxGraphics);
      priv.drawOverhaulPrimitives(world, 1);
      const lineTos = s.calls('lineTo');
      const closePaths = s.calls('closePath');
      const arcs = s.calls('arc');
      s.restore();
      expect(closePaths).toHaveLength(1);
      expect(lineTos.length).toBeGreaterThanOrEqual(3); // 4-vertex closed diamond (+ optional fuse tail)
      expect(arcs).toHaveLength(12);
      for (const [x, y, r] of arcs) expect([x, y, r]).toEqual([90 * RS, 300 * RS, (5_632 / FX_SCALE) * RS]);
      // Shrike orbiters skip the generic dashed track (dedicated track lives in overhauls/spread.ts).
      orb.weaponId = 'wpn_spread';
      const sSpread = spyAll(priv.fxGraphics);
      priv.drawOverhaulPrimitives(world, 1);
      expect(sSpread.calls('arc')).toHaveLength(0);
      sSpread.restore();
      // The per-frame orbit accumulator resets: no orbiters → no track next frame.
      orb.weaponId = 'wpn_flame';
      orb.active = false;
      const s2 = spyAll(priv.fxGraphics);
      priv.drawOverhaulPrimitives(world, 1);
      expect(s2.calls('arc')).toHaveLength(0);
      s2.restore();
    } finally {
      renderer.dispose();
    }
  });

  it('tracks the real exhaust in every bank and splits single-nozzle trails symmetrically', () => {
    for (const w of WEAPONS) {
      for (const bank of [-2, -1, 0, 1, 2] as const) {
        const [a, b] = dashTrailNozzles(w, bank);
        const nozzles = V7_JET_EXHAUST[w]?.nozzles[bank];
        if (nozzles?.length === 2) {
          expect([a, b]).toEqual(nozzles);
        } else {
          expect((a[0] + b[0]) / 2).toBe(nozzles?.[0]?.[0] ?? 0);
          expect(b[0] - a[0]).toBe(3);
          expect(a[1]).toBe(nozzles?.[0]?.[1] ?? (PLANE_HULLS[w].size2x[1] >> 2) - 1);
        }
        expect(a[1]).toBe(b[1]);
        expect(a[1]).toBeGreaterThan(0);
      }
    }
  });
});

describe('BUG-72: preview geometry matches the weapon tables', () => {
  it('Chakram discs reach their exact table range at every level', () => {
    for (const { level, emitters } of WEAPONS_TABLE.wpn_chakram.tiers) {
      const core = emitters.find((e) => (e.shotClass ?? 1) <= 1)!;
      const sim = new PatternSim({ weaponId: 'wpn_chakram', level });
      while (sim.shots.length === 0) sim.advance(1);
      const disc = sim.shots.find((s) => s.shotClass <= 1)!;
      let travelled = disc.age * disc.speed;
      let { x, y } = disc;
      for (let t = 0; t < 200 && disc.returnPhase === 0; t++) {
        sim.advance(1);
        travelled += Math.hypot(disc.x - x, disc.y - y);
        ({ x, y } = disc);
      }
      expect(disc.returnPhase, `Lv ${level}`).toBe(1);
      expect(y, `Lv ${level}`).toBeGreaterThan(12);
      // The preview converts fixed-point angles once, so allow sub-pixel rounding only.
      expect(Math.abs(travelled - core.rangeFx / FX_SCALE), `Lv ${level}`).toBeLessThan(0.25);
    }
  });

  it('turns a disc around at the same 12 px ceiling as the sim', () => {
    const sim = new PatternSim({ weaponId: 'wpn_chakram', level: 6 });
    while (sim.shots.length === 0) sim.advance(1);
    const disc = sim.shots[0]!;
    const place = (y: number) => {
      Object.assign(disc, { y: y + 1, vx: 0, vy: -1, age: 0, apexTicks: 100, returnPhase: 0, outboundRemPx: 0 });
      sim.advance(1);
      return disc.returnPhase;
    };
    expect(place(13)).toBe(0);
    expect(place(12)).toBe(1);
  });

  it('beam cores are as wide as the beam that hits', () => {
    for (const { level, emitters } of WEAPONS_TABLE.wpn_beam.tiers) {
      const radiusPx = emitters.find((e) => e.shotClass === 1)!.hitboxRadiusFx / FX_SCALE;
      const drawnPx = beamCoreHalfWidth(radiusPx) * PREVIEW_DIV;
      expect(Math.abs(drawnPx - radiusPx), `Lv ${level}`).toBeLessThanOrEqual(PREVIEW_DIV / 2);
    }
  });
});
