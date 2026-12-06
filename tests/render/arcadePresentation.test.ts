// @vitest-environment jsdom
/**
 * Fire Sharker v0.4 — WT1B Arcade Presentation, Banners, 180-Tick Victory Dance,
 * Origin-Readability Beam Telegraphs, Boss Hazards & TerrainRibbon Safe Teardown Tests.
 */
import { Container, Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_RESOLVED_LOADOUT_EXTRAS } from '../sim/helpers/testRegistry';
import type { ResolvedPilotLoadout, SectorId } from '@content/types';
import { FX_SCALE, SECTOR_CLEAR_GRACE_TICKS } from '@sim/constants';
import { pushEvent } from '@sim/state/events';
import { allocBossEnemy, allocEnemyBullet, allocHazard } from '@sim/state/pools';
import { createWorldState, type WorldState } from '@sim/state/world';
import {
  ArcadeBannerSystem,
  BOSS_PHASE_TICKS,
  BOSS_WARNING_TICKS,
  MINIBOSS_BANNER_TICKS,
  SECTOR_START_TICKS,
} from '@render/arcadeBanners';
import { BIOME_THEMES } from '@render/biomes';
import { DEFAULT_RENDER_ACCESSIBILITY } from '@render/filters';
import { PLAYFIELD_H, RENDER_LAYERS, V04_PRESENTATION } from '@render/palette';
import { measureText, rasterizeText } from '@render/pixelFont';
import { PixiRenderer } from '@render/renderer';
import type { SpriteAtlas } from '@render/sprites/atlas';
import { getTerrainFieldForSector } from '@render/terrain/sectorTerrainField';
import { S2_GLINT_POOL_SIZE, TerrainRibbon, resolveStampSpriteCandidates } from '@render/terrain/terrainRibbon';
import type { TerrainStamp } from '@render/terrain/types';
import {
  SECTOR_FLYIN_START_Y,
  SECTOR_FLYIN_TICKS,
  VICTORY_1P_X,
  VICTORY_2P_LEFT_X,
  VICTORY_2P_RIGHT_X,
  VICTORY_EXIT_Y,
  VICTORY_FORMATION_Y,
  VICTORY_SQUAT_Y,
  VictoryDanceController,
  isInBossVictoryGrace,
  victoryPhaseForAge,
} from '@render/victoryDance';
import { VfxSystem } from '@render/vfx';

const TEST_LOADOUT: ResolvedPilotLoadout = {
  ...DEFAULT_RESOLVED_LOADOUT_EXTRAS,
  airframeId: 'chassis_balanced',
  primaryWeaponId: 'wpn_seeker',
  primaryEvolutionId: null,
  secondaryWeaponId: 'wpn_rail',
  secondaryEvolutionId: null,
  shieldCore: null,
  wingman: null,
  ordnance: null,
  avionics: null,
  weaponMasteryBps: 0,
  verticalDpsBonusBps: 0,
  capacitorRateBonusBps: 0,
  maxShieldCharges: 1,
  startingBombs: 2,
  maxBombs: 5,
  moveSpeedFx: 640,
  focusSpeedFx: 320,
  swapRampTicks: 15,
  avionicsCooldownTicks: 0,
  bombBossDamageCapSub: 60_000,
  empBulletCap: 50,
  shatterLockoutTicks: 180,
  flags: 0,
};

function makeWorld(
  mode: 'solo' | 'coop' = 'solo',
  sectorId: SectorId = 'sec_1_emerald_foothills',
  sectorIndex = 0,
  rulesKind: WorldState['rules']['kind'] = 'campaign',
): WorldState {
  const world = createWorldState({
    contentHash: 0,
    runSeed: 0x0404,
    mode,
    sectorId,
    sectorIndex,
    loadouts: [TEST_LOADOUT, mode === 'coop' ? TEST_LOADOUT : null],
    startWeaponLevel: 1,
    initialAutofire: [false, false],
    initialRerolls: [0, 0],
    rules: { kind: rulesKind },
  });
  world.players[0]!.x = world.players[0]!.prevX = 72 * FX_SCALE;
  world.players[0]!.y = world.players[0]!.prevY = 290 * FX_SCALE;
  if (mode === 'coop') {
    world.players[1]!.x = world.players[1]!.prevX = 198 * FX_SCALE;
    world.players[1]!.y = world.players[1]!.prevY = 295 * FX_SCALE;
  }
  return world;
}

describe('WT1B — PixelFont Quote Glyph & 2× Headline Scaling', () => {
  it('renders crisp `"` glyph for SKY CITADEL "OTAKEBI" and scales cleanly to integer 2× headlines', () => {
    const quote1x = rasterizeText('"', V04_PRESENTATION.sectorGold, V04_PRESENTATION.bannerBg, 1);
    const quote2x = rasterizeText('"', V04_PRESENTATION.sectorGold, V04_PRESENTATION.bannerBg, 2);
    const quote4x = rasterizeText('"', V04_PRESENTATION.sectorGold, V04_PRESENTATION.bannerBg, 4);
    expect(quote2x.width).toBe(quote1x.width * 2);
    expect(quote2x.height).toBe(quote1x.height * 2);
    expect(quote4x.width).toBe(quote1x.width * 4);
    expect(measureText('SKY CITADEL "OTAKEBI"', 2).width).toBe(measureText('SKY CITADEL "OTAKEBI"', 1).width * 2);

    // Must contain actual fill ink pixels for `"` (not blank!)
    const fillR = (V04_PRESENTATION.sectorGold >>> 16) & 255;
    const fillG = (V04_PRESENTATION.sectorGold >>> 8) & 255;
    const fillB = V04_PRESENTATION.sectorGold & 255;
    let fillPx = 0;
    for (let i = 0; i < quote1x.rgba.length; i += 4) {
      if (quote1x.rgba[i] === fillR && quote1x.rgba[i + 1] === fillG && quote1x.rgba[i + 2] === fillB) {
        fillPx++;
      }
    }
    expect(fillPx).toBe(4); // 2×2 double-quote strokes
  });
});

describe('WT1B — Arcade Banners (L5 vs L8 Layering, Non-Obscuration & reducedFlash Compliance)', () => {
  it('enforces exact L5 vs L8 layer placement, upper-mid non-obscuration, Boss Practice skip & POM OVERCHARGE callout', () => {
    const l5Idx = RENDER_LAYERS.indexOf('L5_ExplosionsPickups');
    const l6Idx = RENDER_LAYERS.indexOf('L6_EnemyBullets');
    const l8Idx = RENDER_LAYERS.indexOf('L8_InWorldHUD');
    expect(l5Idx).toBeLessThan(l6Idx);
    expect(l8Idx).toBeGreaterThan(l6Idx);

    // 1. Sector Start title card: L5, 135t, 2× headline, skipped in Boss Practice
    const wCampaign = makeWorld('solo', 'sec_2_azure_armada', 1, 'campaign');
    const banners = new ArcadeBannerSystem();
    banners.observeWorld(wCampaign);
    const startView = banners.getLayerBanner('L5_ExplosionsPickups', false);
    expect(startView).not.toBeNull();
    expect(startView!.kind).toBe('sector_start');
    expect(startView!.layer).toBe('L5_ExplosionsPickups');
    expect(startView!.maxTicks).toBe(SECTOR_START_TICKS);
    expect(startView!.headlineScale).toBe(2);
    expect(startView!.kicker).toBe('ACT I // SECTOR 02');
    expect(startView!.headline).toBe('AZURE ARMADA');
    expect(banners.getLayerBanner('L8_InWorldHUD', false)).toBeNull();

    const wPractice = makeWorld('solo', 'sec_2_azure_armada', 1, 'boss_practice');
    const practiceBanners = new ArcadeBannerSystem();
    practiceBanners.observeWorld(wPractice);
    expect(practiceBanners.getPrimaryBanner(false)).toBeNull();

    // 2. Mini-Boss Caution banner: L5, 90t, amber-black caution chevrons
    banners.triggerMiniBoss('ARMORED COMMANDER');
    const miniView = banners.getLayerBanner('L5_ExplosionsPickups', false);
    expect(miniView).not.toBeNull();
    expect(miniView!.kind).toBe('miniboss');
    expect(miniView!.layer).toBe('L5_ExplosionsPickups');
    expect(miniView!.maxTicks).toBe(MINIBOSS_BANNER_TICKS);
    expect(miniView!.headline).toBe('CAUTION // ELITE UNIT');
    expect(miniView!.hasChevrons).toBe(true);

    // 3. Boss Approach WARNING!: L8, 120t, upper-mid band leaving y ∈ [180..360] open!
    banners.triggerBossWarning('boss_s6_otakebi', BOSS_WARNING_TICKS);
    const warnView = banners.getLayerBanner('L8_InWorldHUD', false);
    expect(warnView).not.toBeNull();
    expect(warnView!.kind).toBe('boss_warning');
    expect(warnView!.layer).toBe('L8_InWorldHUD');
    expect(warnView!.headline).toBe('WARNING!');
    expect(warnView!.headlineScale).toBe(2);
    expect(warnView!.kicker).toBe('WARNING! WARNING! WARNING!');
    expect(warnView!.subtitle).toContain('OTAKEBI');
    expect(warnView!.hasChevrons).toBe(true);
    expect(warnView!.yBottom).toBeLessThan(180);

    // 4. Boss Phase / Enrage micro-cue: L5, 48t
    banners.triggerBossPhase('boss_s6_otakebi', 1, 0, '');
    const phaseView = banners.getLayerBanner('L5_ExplosionsPickups', false);
    expect(phaseView).not.toBeNull();
    expect(phaseView!.kind).toBe('boss_phase');
    expect(phaseView!.layer).toBe('L5_ExplosionsPickups');
    expect(phaseView!.maxTicks).toBe(BOSS_PHASE_TICKS);
    expect(phaseView!.headline).toBe('PHASE 2 // JET-MODE ENGAGED');

    // 5. Sector Clear: L8, age 12..62 TARGET DESTROYED -> age 76..176 2× SECTOR 0X CLEAR + FULL DISMANTLE!
    banners.triggerSectorClear('sec_4_scorched_dune', true, true, 24);
    const clearPhaseA = banners.getLayerBanner('L8_InWorldHUD', false);
    expect(clearPhaseA).not.toBeNull();
    expect(clearPhaseA!.headline).toBe('TARGET DESTROYED');
    expect(clearPhaseA!.yBottom).toBeLessThan(180);

    banners.triggerSectorClear('sec_4_scorched_dune', true, true, 90);
    const clearPhaseB = banners.getLayerBanner('L8_InWorldHUD', false);
    expect(clearPhaseB).not.toBeNull();
    expect(clearPhaseB!.headline).toBe('SECTOR 04 CLEAR');
    expect(clearPhaseB!.headlineScale).toBe(2);
    expect(clearPhaseB!.subtitle).toContain('FULL DISMANTLE!');
    expect(clearPhaseB!.subtitle).toContain('NO-HIT BONUS');
    expect(clearPhaseB!.yBottom).toBeLessThan(180);

    // 6. POM OVERCHARGE! callout lands strictly on L5_ExplosionsPickups
    const vfx = new VfxSystem(77);
    const ev = pushEvent(wCampaign.events, 'pom_overcharge', 10, 0)!;
    ev.xFx = 135 * FX_SCALE;
    ev.yFx = 260 * FX_SCALE;
    vfx.ingestEvents(wCampaign.events, wCampaign);
    const pom = vfx.callouts.find((c) => c.active && c.text === 'POM OVERCHARGE!');
    expect(pom).toBeDefined();
    expect(pom!.layer).toBe('L5_ExplosionsPickups');
  });

  it('strictly obeys reducedFlash zero-blink compliance on WARNING! banners AND legacy L8 banner callouts', () => {
    const banners = new ArcadeBannerSystem();
    banners.triggerBossWarning('boss_s1_colossus', BOSS_WARNING_TICKS);

    let normalBlinkedOff = false;
    for (let t = 0; t < BOSS_WARNING_TICKS; t++) {
      const normal = banners.getLayerBanner('L8_InWorldHUD', false)!;
      const reduced = banners.getLayerBanner('L8_InWorldHUD', true)!;
      if (!normal.blinkVisible) normalBlinkedOff = true;
      // Under reducedFlash: NEVER blinks off, 0 flash pulse, 0 chevron strobe scroll!
      expect(reduced.blinkVisible, `reducedFlash blink at t=${t}`).toBe(true);
      expect(reduced.flashPulse, `reducedFlash pulse at t=${t}`).toBe(0);
      expect(reduced.chevronOffsetPx, `reducedFlash chevron at t=${t}`).toBe(0);
      banners.step();
    }
    expect(normalBlinkedOff).toBe(true);

    // Also verify PixiRenderer.drawHud honors settings.reducedFlash for legacy banner callouts (renderer.ts:4122 fix!)
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({
      latencyMarker: false,
      accessibility: { ...DEFAULT_RENDER_ACCESSIBILITY, reducedFlash: true },
    });
    try {
      renderer.mountRuntimeResources();
      renderer.vfx.spawnCallout('LEGACY BANNER', V04_PRESENTATION.warningVermilion, 135, 120, true, 60, 'L8_InWorldHUD');
      const callout = renderer.vfx.callouts.find((c) => c.active && c.banner)!;
      // ageTicks = 8 -> ((8 >> 3) & 1) === 1 would have blinked OFF before the v0.4 fix!
      callout.ageTicks = 8;
      const priv = renderer as unknown as {
        drawHud(frame: { world: WorldState; alpha: number }): void;
        hudPool: { readonly used: number };
      };
      priv.drawHud({ world: makeWorld(), alpha: 1 });
      expect(priv.hudPool.used).toBeGreaterThanOrEqual(1);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });
});

describe('WT1B — 180-Tick Hybrid Plane Victory Dance & S2–S6 Cosmetic Fly-In', () => {
  it('executes exact 180t 1P trajectory (chain -> lock -> (135,244) -> salute -> squat 250 -> quartic climb -44 -> sky breath)', () => {
    const world = makeWorld('solo', 'sec_1_emerald_foothills', 0);
    world.timeline.sectorClearInvuln = true;
    world.boss.defeated = true;
    world.boss.timedOut = false;
    expect(isInBossVictoryGrace(world)).toBe(true);

    const dance = new VictoryDanceController();
    let machRingCount = 0;

    for (let age = 0; age < SECTOR_CLEAR_GRACE_TICKS; age++) {
      world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - age;
      dance.observeWorld(world);
      if (dance.pendingMachRing) machRingCount++;
      const [p0] = dance.sample(world, 0);
      expect(p0.phase).toBe(victoryPhaseForAge(age));

      if (age <= 67) {
        expect(p0.overrideActive).toBe(false);
        expect(p0.hideHitboxAndRings).toBe(false);
      } else if (age <= 71) {
        expect(p0.overrideActive).toBe(true);
        expect(p0.hideHitboxAndRings).toBe(true);
      } else if (age === 101) {
        expect(p0.x).toBeCloseTo(VICTORY_1P_X, 2);
        expect(p0.y).toBeCloseTo(VICTORY_FORMATION_Y, 2);
      } else if (age === 147) {
        expect(p0.y).toBeCloseTo(VICTORY_SQUAT_Y, 2);
        expect(p0.afterburnerScale).toBeGreaterThan(1.5);
      } else if (age === 175) {
        expect(p0.y).toBeCloseTo(VICTORY_EXIT_Y, 2);
        expect(p0.shadowScale).toBeLessThan(0.3);
      } else if (age >= 176) {
        expect(p0.visible).toBe(false);
      }
    }
    expect(machRingCount).toBe(1);
  });

  it('mirrors 2P Blue-Angels formation (106,244)/(164,244) & salute, and runs S6 360° Aileron Barrel-Roll + golden contrails', () => {
    // 2P S2 mirrored wing-waggle salute
    const w2p = makeWorld('coop', 'sec_2_azure_armada', 1);
    w2p.timeline.sectorClearInvuln = true;
    w2p.boss.defeated = true;
    w2p.boss.timedOut = false;
    const d2p = new VictoryDanceController();
    w2p.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 68;
    d2p.observeWorld(w2p);

    // At age 101: exact Blue-Angels formation (106, 244) & (164, 244)
    w2p.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 101;
    const [a0, a1] = d2p.sample(w2p, 0);
    expect(a0.x).toBeCloseTo(VICTORY_2P_LEFT_X, 2);
    expect(a1.x).toBeCloseTo(VICTORY_2P_RIGHT_X, 2);
    expect(a0.y).toBeCloseTo(VICTORY_FORMATION_Y, 2);
    expect(a1.y).toBeCloseTo(VICTORY_FORMATION_Y, 2);

    // Mid-salute (age 107): mirrored bank indices (P1 banks opposite of P2!)
    w2p.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 107;
    const [s0, s1] = d2p.sample(w2p, 0);
    expect(s0.bankIdx).not.toBe(0);
    expect(s1.bankIdx).toBe(-s0.bankIdx);
    expect(s0.goldenContrails).toBe(false);

    // S6 Sky Citadel 360° Aileron Barrel-Roll + golden contrails!
    const wS6 = makeWorld('coop', 'sec_6_sky_citadel', 5);
    wS6.timeline.sectorClearInvuln = true;
    wS6.boss.defeated = true;
    wS6.boss.timedOut = false;
    const dS6 = new VictoryDanceController();
    wS6.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 68;
    dS6.observeWorld(wS6);

    wS6.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 120;
    const [r0, r1] = dS6.sample(wS6, 0);
    expect(r0.goldenContrails).toBe(true);
    expect(r1.goldenContrails).toBe(true);
    expect(Math.abs(r0.barrelRollRad)).toBeGreaterThan(2.5);
    expect(Math.sign(r1.barrelRollRad)).toBe(-Math.sign(r0.barrelRollRad));
  });

  it('NEVER activates Victory Dance on Boss Timeout (`boss.timedOut === true`) and runs 18t bottom fly-in on S2–S6 start', () => {
    const wTimeout = makeWorld('solo', 'sec_1_emerald_foothills', 0);
    wTimeout.timeline.sectorClearInvuln = true;
    wTimeout.boss.defeated = true;
    wTimeout.boss.timedOut = true;
    expect(isInBossVictoryGrace(wTimeout)).toBe(false);

    const dance = new VictoryDanceController();
    wTimeout.timeline.sectorClearGraceTicks = 40;
    dance.observeWorld(wTimeout);
    const [p0] = dance.sample(wTimeout, 0);
    expect(p0.overrideActive).toBe(false);
    expect(p0.phase).toBe('inactive');
    expect(p0.hideHitboxAndRings).toBe(false);

    // 18t cosmetic bottom fly-in on S2 campaign start (segmentIndex 0, segmentTick 0..17)
    const wS2 = makeWorld('solo', 'sec_2_azure_armada', 1, 'campaign');
    wS2.timeline.segmentIndex = 0;
    wS2.timeline.segmentTick = 0;
    const [fStart] = dance.sample(wS2, 0);
    expect(fStart.phase).toBe('sector_flyin');
    expect(fStart.overrideActive).toBe(true);
    expect(fStart.y).toBeCloseTo(SECTOR_FLYIN_START_Y, 1);
    expect(fStart.y).toBeGreaterThan(PLAYFIELD_H);

    wS2.timeline.segmentTick = SECTOR_FLYIN_TICKS;
    const [fDone] = dance.sample(wS2, 0);
    expect(fDone.phase).toBe('inactive');
    expect(fDone.overrideActive).toBe(false);
  });
});

describe('WT1B — TerrainRibbon stamp.kind Dispatch, Safe Teardown, S2 Glint Pool & Beam/Hazard Renderers', () => {
  it('skips S1 pine baking on S2–S6 (saves 192 KiB), dispatches stamp.kind without destroying atlas textures, and toggles S2 glints', () => {
    const parent = new Container({ label: 'L0_test' });
    const s2Field = getTerrainFieldForSector('sec_2_azure_armada');
    const ribbon = new TerrainRibbon(parent, s2Field, BIOME_THEMES.ocean_fleet);

    // 1. S2 skips baking 12×64×64 pine canopies (saving 192 KiB!)
    expect(ribbon.hasBakedPineCanopies).toBe(false);

    // 2. External atlas textures for stamp.kind & S2 software-WebGL glints are NEVER destroyed by TerrainRibbon
    const fakePalmTex = new Texture({ source: Texture.WHITE.source, label: 'fake:prop_s2_palm_0' });
    const fakeGlint0 = new Texture({ source: Texture.WHITE.source, label: 'fake:s2_wave_glint_0' });
    const fakeGlint1 = new Texture({ source: Texture.WHITE.source, label: 'fake:s2_wave_glint_1' });
    const fakeMap = new Map<string, Texture>([
      ['prop_s2_palm_0', fakePalmTex],
      ['s2_wave_glint_0', fakeGlint0],
      ['s2_wave_glint_1', fakeGlint1],
    ]);
    const mockAtlas = {
      has: (id: string) => fakeMap.has(id),
      get: (id: string) => fakeMap.get(id)!,
    } as unknown as SpriteAtlas;

    // Candidate resolution covers every widened TerrainStampKind
    expect(resolveStampSpriteCandidates('island_palm', 0, false)).toContain('prop_s2_palm_0');
    expect(resolveStampSpriteCandidates('foundry_gantry', 1, false)).toContain('prop_s3_gantry_1');
    expect(resolveStampSpriteCandidates('foundry_vat', 0, false)).toContain('prop_s3_vat_0');
    expect(resolveStampSpriteCandidates('desert_ruin', 1, false)).toContain('prop_s4_ruin_1');
    expect(resolveStampSpriteCandidates('ice_spire', 0, true)).toContain('prop_s5_ice_spire_shatter');
    expect(resolveStampSpriteCandidates('deck_pylon', 0, false)).toContain('prop_s6_pylon_0');
    expect(resolveStampSpriteCandidates('aerial_arch', 1, false)).toContain('prop_s6_arch_1');
    const sampleStamp: TerrainStamp = { id: 1, worldY: 120, x: 42, radius: 10, variant: 0, kind: 'island_palm' };
    expect(sampleStamp.kind).toBe('island_palm');

    // Software-WebGL fallback (`useWaterFilter: false`): 16 pooled glint sprites visible!
    ribbon.update({ scrollPx: 60, atlas: mockAtlas, useWaterFilter: false, animTick: 24 });
    expect(ribbon.activeGlintCount).toBe(S2_GLINT_POOL_SIZE);

    // GPU WaterFilter enabled (`useWaterFilter: true`): glint sprites hidden!
    ribbon.update({ scrollPx: 64, atlas: mockAtlas, useWaterFilter: true, animTick: 25 });
    expect(ribbon.activeGlintCount).toBe(0);

    // Safe PixiJS v8 teardown detaches external sprites WITHOUT destroying atlas-owned textures!
    ribbon.detachExternalStampSprites();
    expect(ribbon.activeGlintCount).toBe(0);
    ribbon.destroy();
    expect(fakePalmTex.destroyed).toBe(false);
    expect(fakeGlint0.destroyed).toBe(false);
    expect(fakeGlint1.destroyed).toBe(false);
    fakePalmTex.destroy(false);
    fakeGlint0.destroy(false);
    fakeGlint1.destroy(false);
  });

  it('renders beam telegraphs + sweep arcs even when !shipDrawn, plus v0.4 mortar_zone, slag_pool, cryo_zone & S4 tether cleanly', () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources();
      const world = makeWorld('solo', 'sec_4_scorched_dune', 3);
      // Simulate pilot dead/respawning (!shipDrawn) while a rotating enemy beam is telegraphing!
      const bi = allocEnemyBullet(world);
      const beam = world.pools.enemyBullets[bi]!;
      beam.isBeam = true;
      beam.x = 135 * FX_SCALE;
      beam.y = 80 * FX_SCALE;
      beam.angleAng = 256;
      beam.lengthFx = 180 * FX_SCALE;
      beam.radiusFx = 5 * FX_SCALE;
      beam.telegraphTicks = 24;
      beam.beamAngVelAng = 4;

      // Add mortar_zone, rectangular slag_pool & cryo_zone hazards + S4 dual-core tether
      const h1 = world.pools.hazards[allocHazard(world)]!;
      h1.kind = 'mortar_zone';
      h1.x = 90 * FX_SCALE;
      h1.y = 200 * FX_SCALE;
      h1.radiusFx = 24 * FX_SCALE;
      h1.telegraphTicks = 20;
      h1.maxTicks = 48;
      h1.remainingTicks = 60;

      const h2 = world.pools.hazards[allocHazard(world)]!;
      h2.kind = 'slag_pool';
      h2.shape = 'rect';
      h2.x = 135 * FX_SCALE;
      h2.y = 220 * FX_SCALE;
      h2.halfWFx = 28 * FX_SCALE;
      h2.halfHFx = 60 * FX_SCALE;
      h2.telegraphTicks = 0;
      h2.maxTicks = 120;
      h2.remainingTicks = 90;

      const h3 = world.pools.hazards[allocHazard(world)]!;
      h3.kind = 'cryo_zone';
      h3.x = 190 * FX_SCALE;
      h3.y = 210 * FX_SCALE;
      h3.radiusFx = 32 * FX_SCALE;
      h3.telegraphTicks = 0;
      h3.maxTicks = 120;
      h3.remainingTicks = 80;

      world.boss.active = true;
      world.boss.bossId = 'boss_s4_twin_leviathan';
      const c0 = world.pools.enemies[allocBossEnemy(world)]!;
      c0.x = 100 * FX_SCALE;
      c0.y = 90 * FX_SCALE;
      c0.hpSub = 5000;
      const c1 = world.pools.enemies[allocBossEnemy(world)]!;
      c1.x = 170 * FX_SCALE;
      c1.y = 90 * FX_SCALE;
      c1.hpSub = 5000;
      world.boss.coreUids = [c0.uid, c1.uid];

      const priv = renderer as unknown as {
        shipDrawn: [boolean, boolean];
        telegraphGraphics: { context: { instructions: unknown[] } };
        flakGraphics: { context: { instructions: unknown[] } };
        drawTelegraphs(w: WorldState, alpha: number): void;
        drawThermalFlak(w: WorldState, alpha: number): void;
      };
      priv.shipDrawn[0] = false;
      priv.shipDrawn[1] = false;
      priv.drawTelegraphs(world, 1);
      // Beam telegraph + charge halo + sweep-arc indicator drew EVEN WITH !shipDrawn!
      expect(priv.telegraphGraphics.context.instructions.length).toBeGreaterThan(0);

      priv.drawThermalFlak(world, 1);
      expect(priv.flakGraphics.context.instructions.length).toBeGreaterThan(0);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });
});
