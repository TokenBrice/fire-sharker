// @vitest-environment jsdom
/**
 * Fire Sharker v0.4 — WT1B Arcade Presentation, Banners, 180-Tick Victory Dance,
 * Origin-Readability Beam Telegraphs, Boss Hazards & TerrainRibbon Safe Teardown Tests.
 */
import { describe, expect, it, vi } from 'vitest';
import { createV07WorldInit } from '../sim/bots/campaignBots';
import type { SectorId } from '@content/types';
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
  hasActiveEnemyBullets,
} from '@render/arcadeBanners';
import { DEFAULT_RENDER_ACCESSIBILITY } from '@render/filters';
import { PLAYFIELD_H, RENDER_LAYERS, V04_PRESENTATION } from '@render/palette';
import { measureText, rasterizeText, v8ShadeTones } from '@render/pixelFont';
import { PixiRenderer } from '@render/renderer';
import { planeSpriteId } from '@render/sprites/bakery/weaponPlanes';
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

function makeWorld(
  mode: 'solo' | 'coop' = 'solo',
  sectorId: SectorId = 'sec_1_emerald_foothills',
  sectorIndex = 0,
  rulesKind: WorldState['rules']['runKind'] = 'campaign',
): WorldState {
  const world = createWorldState({
    ...createV07WorldInit({
      contentHash: 0,
      seed: 0x0404,
      mode,
      sectorId,
      weapons: ['wpn_seeker', mode === 'coop' ? 'wpn_seeker' : null],
      startWeaponLevel: 1,
      initialAutofire: [false, false],
      rules: { runKind: rulesKind },
    }),
    sectorIndex,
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

    // Must contain actual shaded fill ink pixels for `"` (not blank!)
    const tones = v8ShadeTones(V04_PRESENTATION.sectorGold);
    const fillColors = new Set([tones.hi, tones.lo]);
    let fillPx = 0;
    for (let i = 0; i < quote1x.rgba.length; i += 4) {
      if (quote1x.rgba[i + 3] === 255) {
        const hex = (quote1x.rgba[i]! << 16) | (quote1x.rgba[i + 1]! << 8) | quote1x.rgba[i + 2]!;
        if (fillColors.has(hex)) fillPx++;
      }
    }
    expect(fillPx).toBe(4); // 2×2 double-quote strokes
  });
});

describe('WT1B — Arcade Banners (L5 vs L8 Layering, Non-Obscuration & reducedFlash Compliance)', () => {
  it('enforces exact L5 vs L8 layer placement, upper-mid non-obscuration, Boss Practice skip & surplus OVERCHARGE callout', () => {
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
    expect(phaseView!.headline).toBe('PHASE 2 // WING-DRONE SEPARATION');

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

    // 6. v0.7 surplus-power OVERCHARGE +N! callout (the retired POM OVERCHARGE slot) lands strictly on L5_ExplosionsPickups
    const vfx = new VfxSystem(77);
    const ev = pushEvent(wCampaign.events, 'power_pickup', 10, 0)!;
    ev.kind = 'surplus';
    ev.value = 1000;
    ev.xFx = 135 * FX_SCALE;
    ev.yFx = 260 * FX_SCALE;
    vfx.ingestEvents(wCampaign.events, wCampaign);
    expect(vfx.callouts.some((c) => c.active && c.text.startsWith('POM'))).toBe(false);
    const pom = vfx.callouts.find((c) => c.active && c.text === 'OVERCHARGE +1000!');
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

  it('Astra P0-1: demotes boss_warning strictly to L5 whenever live enemy bullets exist, syncs mid-entry remaining ticks directly, and expires immediately at entryRemainingTicks === 0', () => {
    const world = makeWorld('solo', 'sec_2_azure_armada', 1);
    world.boss.active = true;
    world.boss.bossId = 'boss_s2_dreadnought';
    // Mid-entry attachment with 27 remaining ticks (NEVER a fresh 120t or clamped 30t!)
    world.boss.entryRemainingTicks = 27;

    const banners = new ArcadeBannerSystem();
    expect(hasActiveEnemyBullets(world)).toBe(false);
    banners.observeWorld(world);

    // Bullet-clear playfield: promotes to L8_InWorldHUD with exact remaining ticks === 27
    const clearWarn = banners.getLayerBanner('L8_InWorldHUD', false);
    expect(clearWarn).not.toBeNull();
    expect(clearWarn!.kind).toBe('boss_warning');
    expect(clearWarn!.layer).toBe('L8_InWorldHUD');
    expect(clearWarn!.maxTicks - clearWarn!.ageTicks).toBe(27);
    expect(banners.getLayerBanner('L5_ExplosionsPickups', false)).toBeNull();

    // Spawn a live enemy bullet -> MUST immediately fall back to L5_ExplosionsPickups (under L6 bullets!)
    const bi = allocEnemyBullet(world);
    const bullet = world.pools.enemyBullets[bi]!;
    bullet.x = 135 * FX_SCALE;
    bullet.y = 140 * FX_SCALE;
    expect(hasActiveEnemyBullets(world)).toBe(true);
    banners.observeWorld(world);

    expect(banners.getLayerBanner('L8_InWorldHUD', false)).toBeNull();
    const l5Warn = banners.getLayerBanner('L5_ExplosionsPickups', false);
    expect(l5Warn).not.toBeNull();
    expect(l5Warn!.kind).toBe('boss_warning');
    expect(l5Warn!.layer).toBe('L5_ExplosionsPickups');

    // Also verify PixiRenderer routes bullet-present boss_warning to L5 (and suppresses legacy L8 BOSS WARNING callout!)
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources();
      const ev = pushEvent(world.events, 'boss_warning', world.tick, 0)!;
      ev.xFx = 135 * FX_SCALE;
      ev.yFx = 120 * FX_SCALE;
      renderer.vfx.ingestEvents(world.events, world);
      renderer.vfx.observeWorld(world);

      const priv = renderer as unknown as {
        atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>;
        l5BannerPool: { readonly used: number };
        hudPool: { readonly used: number };
        drawFxAndPickups(w: WorldState, alpha: number, atlas: unknown): void;
        drawHud(frame: { world: WorldState; alpha: number }): void;
      };
      priv.drawFxAndPickups(world, 1, priv.atlas);
      priv.drawHud({ world, alpha: 1 });
      // Warning banner drew on L5, while L8 stayed 100% clear (zero bullet obscuration!)
      expect(priv.l5BannerPool.used).toBeGreaterThan(0);
      expect(priv.hudPool.used).toBe(0);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }

    // Clear bullets -> promotes cleanly back to L8_InWorldHUD
    bullet.active = false;
    expect(hasActiveEnemyBullets(world)).toBe(false);
    banners.observeWorld(world);
    expect(banners.getLayerBanner('L8_InWorldHUD', false)?.kind).toBe('boss_warning');
    expect(banners.getLayerBanner('L5_ExplosionsPickups', false)).toBeNull();

    // Exact tick world.boss.entryRemainingTicks === 0 -> immediately expires boss_warning!
    world.boss.entryRemainingTicks = 0;
    banners.observeWorld(world);
    expect(banners.getLayerBanner('L8_InWorldHUD', false)).toBeNull();
    expect(banners.getLayerBanner('L5_ExplosionsPickups', false)).toBeNull();
    expect(banners.isBossWarningActive()).toBe(false);
  });

  it('Astra P1: Boss Timeout renders neutral TIME UP // TARGET ESCAPED instead of TARGET DESTROYED', () => {
    const world = makeWorld('solo', 'sec_3_foundry_rail', 2);
    world.boss.active = false;
    world.boss.defeated = false;
    world.boss.timedOut = true;
    world.boss.fullDismantled = false;
    world.timeline.sectorClearInvuln = true;
    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 24;

    const banners = new ArcadeBannerSystem();
    pushEvent(world.events, 'sector_cleared', 100, 0);
    banners.ingestEvent(world.events.events[0]!, world);
    banners.observeWorld(world);

    const phaseA = banners.getLayerBanner('L8_InWorldHUD', false);
    expect(phaseA).not.toBeNull();
    expect(phaseA!.headline).toBe('TIME UP // TARGET ESCAPED');
    expect(phaseA!.headline).not.toContain('DESTROYED');

    world.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 100;
    banners.observeWorld(world);
    const phaseB = banners.getLayerBanner('L8_InWorldHUD', false);
    expect(phaseB).not.toBeNull();
    expect(phaseB!.headline).toBe('SECTOR 03 CLEAR');
    expect(phaseB!.kicker).toBe('SORTIE COMPLETE');
    expect(phaseB!.subtitle).toBe('TARGET ESCAPED');
  });

  it('Astra P1: L5 banner graphics sit strictly BEFORE L5 banner text, chevron tapes counter-scroll, and reducedFlash removes iFrame/telegraph blinking', () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({
      latencyMarker: false,
      accessibility: { ...DEFAULT_RENDER_ACCESSIBILITY, reducedFlash: true },
    });
    try {
      renderer.mountRuntimeResources();
      // 1. L5_bannerBg Graphics MUST sit strictly BEFORE L5_bannerText sprites (and after L5_flak at [0])
      const l5Labels = renderer.getLayer('L5_ExplosionsPickups').children.map((c) => c.label);
      expect(l5Labels[0]).toBe('L5_flak');
      const bgIdx = l5Labels.indexOf('L5_bannerBg');
      const textIdx = l5Labels.indexOf('L5_bannerText');
      const flashIdx = l5Labels.indexOf('bombFlash');
      expect(bgIdx).toBeGreaterThan(0);
      expect(textIdx).toBeGreaterThan(bgIdx);
      expect(flashIdx).toBeGreaterThan(textIdx);

      // 2. Opposite chevron scrolling direction: top poly shifts +dx, bottom poly shifts -dx!
      const banners = new ArcadeBannerSystem();
      banners.triggerBossWarning('boss_s1_colossus', BOSS_WARNING_TICKS);
      const v0 = banners.getLayerBanner('L8_InWorldHUD', false)!;
      banners.step();
      banners.step();
      const v2 = banners.getLayerBanner('L8_InWorldHUD', false)!;
      expect(v2.chevronOffsetPx).toBeGreaterThan(v0.chevronOffsetPx);

      const priv = renderer as unknown as {
        atlas: NonNullable<ReturnType<PixiRenderer['getHybridAtlas']>>;
        hudPool: { begin(): void; end(): void };
        drawArcadeBanner(view: NonNullable<typeof v0>, g: unknown, pool: unknown): void;
        drawPlayers(w: WorldState, alpha: number, atlas: unknown): void;
        drawEnemyBullets(w: WorldState, alpha: number, atlas: unknown): void;
      };
      const collectChevronXs = (view: NonNullable<typeof v0>): { topXs: number[]; botXs: number[] } => {
        const topXs: number[] = [];
        const botXs: number[] = [];
        const yTop2x = Math.round(view.yTop * 2);
        const yBot2x = Math.round(view.yBottom * 2) - 10;
        let lastRect: { x: number; y: number; w: number; h: number } | null = null;
        const spyGraphics = {
          rect(x: number, y: number, w: number, h: number) {
            lastRect = { x, y, w, h };
            return this;
          },
          poly() {
            return this;
          },
          fill(opts?: { color?: number }) {
            if (lastRect && opts?.color === view.chevronPrimaryColor && lastRect.h === 2) {
              if (lastRect.y === yTop2x) topXs.push(lastRect.x);
              else if (lastRect.y === yBot2x) botXs.push(lastRect.x);
            }
            return this;
          },
        };
        priv.hudPool.begin();
        priv.drawArcadeBanner(view, spyGraphics, priv.hudPool);
        priv.hudPool.end();
        return { topXs, botXs };
      };
      const p0 = collectChevronXs(v0);
      const p2 = collectChevronXs(v2);
      expect(p0.topXs.length).toBeGreaterThan(4);
      expect(p0.botXs.length).toBeGreaterThan(4);
      // Compare an interior stripe (avoiding left-clip clamping at x0) to verify counter-scrolling
      const dTop = p2.topXs[2]! - p0.topXs[2]!;
      const dBot = p2.botXs[2]! - p0.botXs[2]!;
      expect(dTop).toBeGreaterThan(0); // Top scrolls RIGHT
      expect(dBot).toBeLessThan(0); // Bottom scrolls LEFT
      expect(dBot).toBe(-dTop);

      // 3. reducedFlash === true: invulnerable pilot & non-beam telegraphed bullet hold steady opacity across ticks!
      const stubRgba = new Uint8ClampedArray(4 * 4 * 4).fill(255);
      (priv.atlas as unknown as { mountSectorPack(id: string, m: Map<string, unknown>): void }).mountSectorPack(
        'sec_1_emerald_foothills',
        new Map([[planeSpriteId('wpn_spread', 0, 0), { id: planeSpriteId('wpn_spread', 0, 0), width: 4, height: 4, rgba: stubRgba, anchorX: 0.5, anchorY: 0.5, layer: 'L3_AirUnits' }]]),
      );
      const world = makeWorld('solo', 'sec_1_emerald_foothills', 0);
      world.players[0]!.iFrames = 60;
      const bi = allocEnemyBullet(world);
      const b = world.pools.enemyBullets[bi]!;
      b.x = 135 * FX_SCALE;
      b.y = 140 * FX_SCALE;
      b.telegraphTicks = 12;

      const pilotAlphas: number[] = [];
      const bulletAlphas: number[] = [];
      const l3Players = renderer.getSubContainer('L3d_Players')!;
      const l6Bullets = renderer.getSubContainer('bullets')!;
      for (const tick of [0, 2, 4, 6, 8]) {
        world.tick = tick;
        priv.drawPlayers(world, 1, priv.atlas);
        priv.drawEnemyBullets(world, 1, priv.atlas);
        const visPlayer = l3Players.children.find((c) => c.visible);
        const visBullet = l6Bullets.children.find((c) => c.visible);
        expect(visPlayer).toBeDefined();
        expect(visBullet).toBeDefined();
        pilotAlphas.push(visPlayer!.alpha);
        bulletAlphas.push(visBullet!.alpha);
      }
      // Every tick has identical steady readable opacity (zero rapid blink!)
      expect(new Set(pilotAlphas).size).toBe(1);
      expect(pilotAlphas[0]).toBeGreaterThanOrEqual(0.5);
      expect(new Set(bulletAlphas).size).toBe(1);
      expect(bulletAlphas[0]).toBeCloseTo(0.55, 2);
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

  it('Astra P1: S6 Salute (age 102..139) & Mach Climb (age 148..175) emit real golden wingtip contrail ribbons, and VictoryDance is single-owner of tail Mach shock rings (no duplicate center ring & no late-attach replay)', () => {
    // 1. S6 golden wingtip contrail ribbons emitted directly from VictoryDance coordinates even with stationary sim pilot!
    const wS6 = makeWorld('coop', 'sec_6_sky_citadel', 5);
    wS6.timeline.sectorClearInvuln = true;
    wS6.boss.defeated = true;
    wS6.boss.timedOut = false;
    const vfx = new VfxSystem(0x5600);

    let saluteActiveNodes = 0;
    let climbActiveNodes = 0;
    let ringsAt140 = 0;

    for (let age = 68; age <= 175; age++) {
      wS6.tick = 1000 + age;
      wS6.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - age;
      // Fire the exact sim `victory_flyoff` event at age 140 (graceTicks === 40) to prove zero duplicate center-screen ring!
      wS6.events.count = 0;
      if (age === 140) {
        pushEvent(wS6.events, 'victory_flyoff', wS6.tick, 0);
      }
      vfx.ingestEvents(wS6.events, wS6);
      vfx.observeWorld(wS6);

      if (age === 140) {
        const activeMachRings = vfx.rings.filter((r) => r.active && r.kind === 'boss_shockwave');
        ringsAt140 = activeMachRings.length;
        // 2P: EXACTLY 2 per-pilot tail Mach shock rings (at x=106 and x=164), ZERO duplicate center-screen ring at x=135!
        expect(activeMachRings).toHaveLength(2);
        expect(activeMachRings.map((r) => Math.round(r.x)).sort((a, b) => a - b)).toEqual([
          VICTORY_2P_LEFT_X,
          VICTORY_2P_RIGHT_X,
        ]);
      }

      if (age === 120) {
        const p0Pairs = vfx.living.wingtipContrails(0);
        const p1Pairs = vfx.living.wingtipContrails(1);
        saluteActiveNodes =
          p0Pairs[0].activeCount + p0Pairs[1].activeCount + p1Pairs[0].activeCount + p1Pairs[1].activeCount;
      }
      if (age === 160) {
        const p0Pairs = vfx.living.wingtipContrails(0);
        const p1Pairs = vfx.living.wingtipContrails(1);
        climbActiveNodes =
          p0Pairs[0].activeCount + p0Pairs[1].activeCount + p1Pairs[0].activeCount + p1Pairs[1].activeCount;
      }
      vfx.step();
    }
    expect(ringsAt140).toBe(2);
    expect(saluteActiveNodes).toBeGreaterThan(20);
    expect(climbActiveNodes).toBeGreaterThan(20);

    // 2. Suppress Mach shock ring replay when first attaching AFTER age 140 (e.g. age = 148)
    const lateDance = new VictoryDanceController();
    const wLate = makeWorld('solo', 'sec_6_sky_citadel', 5);
    wLate.timeline.sectorClearInvuln = true;
    wLate.boss.defeated = true;
    wLate.boss.timedOut = false;
    wLate.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 148;
    lateDance.observeWorld(wLate);
    expect(lateDance.pendingMachRing).toBe(false);
    wLate.timeline.sectorClearGraceTicks = SECTOR_CLEAR_GRACE_TICKS - 149;
    lateDance.observeWorld(wLate);
    expect(lateDance.pendingMachRing).toBe(false);
  });
});

describe('WT1B — Beam/Hazard Renderers', () => {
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
