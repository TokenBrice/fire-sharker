// @vitest-environment jsdom
/**
 * Wave 2C-App-UI — Integration & visual wiring tests for:
 *  - GameController Classic 10-Stage ROM import (.md & .zip), IndexedDB hydration,
 *    campaign switching, Classic sortie launch (`classic_s1`), 60-tick run, banner metadata,
 *    error handling, and ROM removal.
 *  - PixiRenderer heavy 2× sprites, ground husks (`livingWorld.ts`), per-sector authored
 *    tilemap binding (`setActiveSectorTilemap`) with zero extra VRAM, and `'squadron_wiped'`
 *    gold callout / ring VFX.
 *  - Flight Deck (`WeaponSelectOverlay`) CAMPAIGN switcher strip & ROM importer controls
 *    preserving all existing focus-nav indices and E2E `data-testid`s.
 */
import { deflateRawSync } from 'node:zlib';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameController, type GameControllerOptions } from '@app/gameController';
import type { GameActions, HudSnapshot } from '@app/hudStore';
import { MemoryStorageAdapterV3 } from '@platform/storage';
import {
  buildClassicCampaignRegistry,
  CLASSIC_SECTOR_ORDER,
} from '@content/romImport/classicCampaignBuilder';
import { parseFireSharkRom } from '@content/romImport/fireSharkRomParser';
import { createDefaultMirrorRanks } from '@content/mirror';
import { CONTENT_REGISTRY } from '@content/registry';
import { FX_SCALE } from '@sim/constants';
import { pushEvent } from '@sim/state/events';
import { createWorldState, type WorldState } from '@sim/state/world';
import { resolvePilotLoadoutV3 } from '@sim/systems/progression';
import { huskKindForEnemyId } from '@render/livingWorld';
import { ENEMY_SPRITES, PixiRenderer } from '@render/renderer';
import { AuthoredTileTerrainField } from '@render/terrain/sectorTerrainField';
import { RUNTIME_COLORS } from '@render/vfx';
import { WeaponSelectOverlay } from '@ui/overlays/WeaponSelectOverlay';
import { clearClassicRomData, hasClassicRomData } from '../../src/storage/romCampaignStore';
import { makeHudSnapshot } from '../ui/hudFixture';

// ── Clean-room synthetic Fire Shark ROM builder (zero copyrighted bytes) ─────

const ROM_BYTES = 524_288;
const TILEMAP = 0x0dae0;
const TRIGGERS = 0x04f28;
const SPAWNS = 0x0206e0;
const ENEMIES = 0x05d74;
const MOVE_IDX = 0x0281e0;
const MOVE_SEQ = 0x0287e0;

function writeText(bytes: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
}

function writeU16(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = (value >> 8) & 0xff;
  bytes[offset + 1] = value & 0xff;
}

function buildSyntheticRom(): Uint8Array {
  const rom = new Uint8Array(ROM_BYTES);
  writeText(rom, 0x100, 'SEGA GENESIS    ');
  writeText(rom, 0x120, 'SAME! SAME! SAME!');
  writeText(rom, 0x140, '                FIRE SHARK');
  writeText(rom, 0x180, 'GM T-00000 -00');
  writeU16(rom, 0x18e, 0x1234);

  for (let row = 0; row < 3_839; row++) {
    const base = ((row / 384) | 0) * 12;
    for (let col = 0; col < 20; col++) {
      const band = col < 10 ? 0 : col < 15 ? 1 : col < 18 ? 2 : 3;
      rom[TILEMAP + row * 20 + col] = ((base + band) & 0x7f) | (col >= 10 ? 0x80 : 0);
    }
  }
  for (let t = 0; t < 12; t++) {
    writeU16(rom, TRIGGERS + t * 12, 0xc000);
    writeU16(rom, TRIGGERS + t * 12 + 8, t);
    writeU16(rom, TRIGGERS + t * 12 + 10, t * 640);
  }
  writeU16(rom, TRIGGERS + 12 * 12 + 10, 0x8000);

  let o = SPAWNS;
  for (let s = 0; s < 10; s++) {
    writeU16(rom, o + 2, 0xffff);
    o += 8;
    for (let i = 0; i < 300; i++) {
      writeU16(rom, o, s * 768 + i * 2);
      writeU16(rom, o + 2, i % 2 ? 0xfff0 : i % 40);
      writeU16(rom, o + 4, ((i % 3 === 0 ? 0x40 : 1) << 8) | (i & 0xff));
      writeU16(rom, o + 6, i % 4 === 0 ? 0x800 | (i & 0x1ff) : i % 768);
      o += 8;
    }
  }
  for (let c = 0; c < 70; c++) {
    writeU16(rom, ENEMIES + c * 32, c + 1);
    writeU16(rom, ENEMIES + c * 32 + 2, 0x6000);
    writeU16(rom, ENEMIES + c * 32 + 4, 0x500 + c);
  }
  for (let i = 0; i < 768; i++) {
    const seq = MOVE_SEQ + i * 16;
    writeU16(rom, MOVE_IDX + i * 2, i * 16);
    writeU16(rom, seq, (i & 0xff) << 8);
    writeU16(rom, seq + 2, (i & 1 ? 0x80 : 0x10) << 8);
    if (i % 3 === 0) continue;
    rom[seq + 4] = 0x50;
    rom[seq + 5] = 60;
    rom[seq + 6] = 0x85;
    rom[seq + 7] = 0;
    rom[seq + 8] = 0xc0;
  }
  return rom;
}

function wrapInDeflatedZip(filename: string, rawBytes: Uint8Array): Uint8Array {
  const name = Buffer.from(filename, 'ascii');
  const payload = deflateRawSync(rawBytes);
  const centralOff = 30 + name.length + payload.length;
  const eocdOff = centralOff + 46 + name.length;
  const zip = Buffer.alloc(eocdOff + 22);

  zip.writeUInt32LE(0x04034b50, 0);
  zip.writeUInt16LE(20, 4);
  zip.writeUInt16LE(8, 8); // DEFLATE
  zip.writeUInt32LE(payload.length, 18);
  zip.writeUInt32LE(rawBytes.length, 22);
  zip.writeUInt16LE(name.length, 26);
  zip.set(name, 30);
  zip.set(payload, 30 + name.length);

  zip.writeUInt32LE(0x02014b50, centralOff);
  zip.writeUInt16LE(20, centralOff + 4);
  zip.writeUInt16LE(20, centralOff + 6);
  zip.writeUInt16LE(8, centralOff + 10);
  zip.writeUInt32LE(payload.length, centralOff + 20);
  zip.writeUInt32LE(rawBytes.length, centralOff + 24);
  zip.writeUInt16LE(name.length, centralOff + 28);
  zip.writeUInt32LE(0, centralOff + 42);
  zip.set(name, centralOff + 46);

  zip.writeUInt32LE(0x06054b50, eocdOff);
  zip.writeUInt16LE(1, eocdOff + 8);
  zip.writeUInt16LE(1, eocdOff + 10);
  zip.writeUInt32LE(46 + name.length, eocdOff + 12);
  zip.writeUInt32LE(centralOff, eocdOff + 16);
  return new Uint8Array(zip);
}

async function wipeDatabases(): Promise<void> {
  await clearClassicRomData().catch(() => undefined);
}

// ── 1. GameController Classic ROM & Campaign Integration ─────────────────────

describe('Wave 2C-App-UI — GameController Classic 10-Stage ROM Integration', () => {
  const controllers: GameController[] = [];

  beforeEach(async () => {
    await wipeDatabases();
  });

  afterEach(async () => {
    for (const c of controllers.splice(0)) c.dispose();
    await clearClassicRomData().catch(() => undefined);
  });

  async function bootFresh(options?: GameControllerOptions): Promise<GameController> {
    const c = new GameController({
      disableRenderer: true,
      storage: new MemoryStorageAdapterV3(),
      ...options,
    });
    controllers.push(c);
    await c.init();
    return c;
  }

  it('imports a valid synthetic ROM, launches Classic Stage 01, steps 60 ticks cleanly, and shows CLASSIC // STAGE 01 banner', async () => {
    const c = await bootFresh();
    const rom = buildSyntheticRom();

    // Pre-import defaults
    expect(c.hudStore.getSnapshot().campaignMode).toBe('core');
    expect(c.hudStore.getSnapshot().classicRomReady).toBe(false);
    expect(c.hudStore.getSnapshot().classicRomStageCount).toBe(0);

    // Attach a mock renderer spy to verify all 10 stage tilemaps are registered
    const tilemapCalls: Array<{ sectorId: string; hasTilemap: boolean }> = [];
    const internal = c as unknown as {
      renderer: {
        setActiveSectorTilemap(sectorId: string, tilemap?: unknown): void;
        setLiveries(): void;
        resetVfx(): void;
        prepareSector(): void;
        onSimTick(): void;
        dispose(): void;
      } | null;
      stepWorldOnce(world: WorldState, p1Mask: number, p2Mask: number): void;
    };
    internal.renderer = {
      setActiveSectorTilemap: (sectorId, tilemap) => {
        tilemapCalls.push({ sectorId, hasTilemap: tilemap !== undefined });
      },
      setLiveries: () => undefined,
      resetVfx: () => undefined,
      prepareSector: () => undefined,
      onSimTick: () => undefined,
      dispose: () => undefined,
    };

    const ok = await c.actions.importClassicRom(rom);
    expect(ok).toBe(true);

    const afterImport = c.hudStore.getSnapshot();
    expect(afterImport.classicRomReady).toBe(true);
    expect(afterImport.campaignMode).toBe('classic');
    expect(afterImport.classicRomTitle).toBe('FIRE SHARK');
    expect(afterImport.classicRomStageCount).toBe(10);
    expect(afterImport.classicRomSpawnCount).toBe(3000);
    expect(afterImport.classicRomError).toBeNull();
    expect(await hasClassicRomData()).toBe(true);

    // All 10 Classic stage tilemaps registered on renderer
    for (const sid of CLASSIC_SECTOR_ORDER) {
      expect(tilemapCalls.some((call) => call.sectorId === sid && call.hasTilemap)).toBe(true);
    }

    // Start Classic campaign sortie
    c.actions.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    const dbg = window.__fireSharkerDebug!;
    const world = dbg.getWorldState()!;
    expect(world).not.toBeNull();
    expect(world.timeline.sectorId).toBe('classic_s1');
    expect(world.timeline.sectorIndex).toBe(0);
    expect(world.timeline.segmentKind).toBe('scroll_map');
    expect(world.rules.maxSectorIndex).toBe(9);

    // Step 60 ticks cleanly with zero crash
    for (let t = 0; t < 60; t++) {
      internal.stepWorldOnce(world, 0, 0);
    }
    expect(world.tick).toBe(60);
    expect(world.timeline.totalScrollPxFx).toBeGreaterThan(0);

    // Verify Classic Stage 01 sector_start banner (`COASTAL AIRFIELD` / `CLASSIC // STAGE 01`)
    const snap = c.hudStore.getSnapshot();
    expect(snap.banner).not.toBeNull();
    expect(snap.banner?.kind).toBe('sector_start');
    expect(snap.banner?.headline).toBe('COASTAL AIRFIELD');
    expect(snap.banner?.subtitle).toBe('CLASSIC // STAGE 01');
  });

  it('imports a valid .zip-wrapped ROM and hydrates persisted ROM state asynchronously on fresh startup', async () => {
    const c1 = await bootFresh();
    const zipBytes = wrapInDeflatedZip('Fire Shark (Europe).md', buildSyntheticRom());

    const ok = await c1.actions.importClassicRom(zipBytes);
    expect(ok).toBe(true);
    expect(c1.hudStore.getSnapshot().classicRomReady).toBe(true);
    expect(c1.hudStore.getSnapshot().campaignMode).toBe('classic');

    // Boot a second controller without wiping romCampaignStore to verify startup hydration
    const c2 = new GameController({ disableRenderer: true, storage: new MemoryStorageAdapterV3() });
    controllers.push(c2);
    await c2.init();
    // Flush the non-blocking startup hydration promise microtasks/IndexedDB turn
    await vi.waitFor(() => {
      expect(c2.hudStore.getSnapshot().classicRomReady).toBe(true);
    });
    const hydrated = c2.hudStore.getSnapshot();
    expect(hydrated.classicRomTitle).toBe('FIRE SHARK');
    expect(hydrated.classicRomStageCount).toBe(10);
    expect(hydrated.classicRomSpawnCount).toBe(3000);
    // Fresh boot stays on core campaign until user toggles Classic
    expect(hydrated.campaignMode).toBe('core');
  });

  it('rejects invalid ROM bytes gracefully with a user-friendly classicRomError and never crashes', async () => {
    const c = await bootFresh();

    const shortResult = await c.actions.importClassicRom(new Uint8Array([1, 2, 3, 4]));
    expect(shortResult).toBe(false);
    const snap1 = c.hudStore.getSnapshot();
    expect(snap1.classicRomReady).toBe(false);
    expect(snap1.campaignMode).toBe('core');
    expect(snap1.classicRomError).toBeTruthy();
    expect(snap1.classicRomError).toMatch(/512 KiB|Invalid ROM/i);

    const wrongHeaderRom = new Uint8Array(ROM_BYTES);
    writeText(wrongHeaderRom, 0x100, 'NOT A GENESIS   ');
    const wrongResult = await c.actions.importClassicRom(wrongHeaderRom);
    expect(wrongResult).toBe(false);
    const snap2 = c.hudStore.getSnapshot();
    expect(snap2.classicRomReady).toBe(false);
    expect(snap2.campaignMode).toBe('core');
    expect(snap2.classicRomError).toBeTruthy();
  });

  it('supports setCampaignMode("core") while keeping ROM ready, blocks Classic when unimported, and resets cleanly on removeClassicRom()', async () => {
    const c = await bootFresh();

    // Cannot switch to classic before importing a ROM
    c.actions.setCampaignMode('classic');
    expect(c.hudStore.getSnapshot().campaignMode).toBe('core');

    // Import ROM -> auto-selects classic
    expect(await c.actions.importClassicRom(buildSyntheticRom())).toBe(true);
    expect(c.hudStore.getSnapshot().campaignMode).toBe('classic');

    // Switch back to core -> keeps classicRomReady = true and launches Core Sector 1
    c.actions.setCampaignMode('core');
    const coreSnap = c.hudStore.getSnapshot();
    expect(coreSnap.campaignMode).toBe('core');
    expect(coreSnap.classicRomReady).toBe(true);

    c.actions.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    const coreWorld = window.__fireSharkerDebug!.getWorldState()!;
    expect(coreWorld.timeline.sectorId).toBe('sec_1_emerald_foothills');
    expect(coreWorld.rules.maxSectorIndex).toBe(5);

    // Switch back to classic, then remove ROM -> resets everything cleanly
    c.actions.setCampaignMode('classic');
    expect(c.hudStore.getSnapshot().campaignMode).toBe('classic');

    await c.actions.removeClassicRom();
    const removed = c.hudStore.getSnapshot();
    expect(removed.campaignMode).toBe('core');
    expect(removed.classicRomReady).toBe(false);
    expect(removed.classicRomTitle).toBeNull();
    expect(removed.classicRomStageCount).toBe(0);
    expect(removed.classicRomSpawnCount).toBe(0);
    expect(removed.classicRomError).toBeNull();
    expect(await hasClassicRomData()).toBe(false);
  });
});

// ── 2. Renderer Heavy Sprites, Tilemap Wiring & Squadron-Wipe VFX ────────────

describe('Wave 2C-App-UI — Renderer Heavy Sprites, Authored Tilemap Wiring & Squadron-Wipe VFX', () => {
  it('maps all 6 Wave 2 heavy enemies to real 2× baked Core sprites and maps ground husks in livingWorld.ts', () => {
    const expectedEnemySprites = {
      enemy_heavy_landship: 'enemy_heavy_landship',
      enemy_heavy_cruiser: 'enemy_heavy_cruiser',
      enemy_super_bomber: 'enemy_super_bomber',
      enemy_heavy_turret: 'enemy_heavy_turret',
      enemy_destructible_hangar: 'enemy_destructible_hangar',
      enemy_destructible_bridge: 'enemy_destructible_bridge',
    } as const;

    for (const [enemyId, spriteId] of Object.entries(expectedEnemySprites)) {
      expect(ENEMY_SPRITES[enemyId]).toBe(spriteId);
    }

    expect(huskKindForEnemyId('enemy_heavy_landship')).toBe('husk_heavy_landship');
    expect(huskKindForEnemyId('enemy_destructible_hangar')).toBe('husk_destructible_hangar');
    expect(huskKindForEnemyId('enemy_destructible_bridge')).toBe('husk_destructible_bridge');

    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources();
      const hybrid = renderer.getHybridAtlas()!;
      for (const spriteId of [
        ...Object.values(expectedEnemySprites),
        'husk_heavy_landship',
        'husk_destructible_hangar',
        'husk_destructible_bridge',
      ] as const) {
        expect(hybrid.has(spriteId), `Core atlas contains ${spriteId}`).toBe(true);
      }
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });

  it('binds per-sector AuthoredTileTerrainField via setActiveSectorTilemap across classic_s1 -> classic_s2 with ZERO extra VRAM', () => {
    const parsed = parseFireSharkRom(buildSyntheticRom());
    const classicReg = buildClassicCampaignRegistry(parsed, CONTENT_REGISTRY);
    const s1Tilemap = classicReg.classicSectors!.classic_s1.tilemap!;
    const s2Tilemap = classicReg.classicSectors!.classic_s2.tilemap!;

    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources();
      const baselineVram = renderer.getVramMetrics();

      renderer.setActiveSectorTilemap('classic_s1', s1Tilemap);
      renderer.setActiveSectorTilemap('classic_s2', s2Tilemap);

      renderer.prepareSector('classic_s1', 0);
      expect(renderer.currentSectorId).toBe('classic_s1');
      expect(renderer.getTerrainField()).toBeInstanceOf(AuthoredTileTerrainField);
      const s1Vram = renderer.getVramMetrics();
      expect(s1Vram.terrainRibbonVramBytes).toBeLessThanOrEqual(baselineVram.terrainRibbonVramBytes);
      expect(s1Vram.atlasVramBytes).toBeLessThanOrEqual(10 * 1024 * 1024);
      expect(s1Vram.totalVramBytes).toBeLessThanOrEqual(22 * 1024 * 1024);

      renderer.prepareSector('classic_s2', 0);
      expect(renderer.currentSectorId).toBe('classic_s2');
      expect(renderer.getTerrainField()).toBeInstanceOf(AuthoredTileTerrainField);
      const s2Vram = renderer.getVramMetrics();
      expect(s2Vram.terrainRibbonVramBytes).toBeLessThanOrEqual(baselineVram.terrainRibbonVramBytes);
      expect(s2Vram.atlasVramBytes).toBeLessThanOrEqual(10 * 1024 * 1024);
      expect(s2Vram.totalVramBytes).toBeLessThanOrEqual(22 * 1024 * 1024);

      // Swapping back to classic_s1 reproduces exact s1Vram (zero leaked VRAM)
      renderer.prepareSector('classic_s1', 0);
      expect(renderer.getVramMetrics().terrainRibbonVramBytes).toBe(s1Vram.terrainRibbonVramBytes);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });

  it('emits crisp gold SQUADRON CLEAR callout + gold shock ring on squadron_wiped sim events without affecting L4 coverage', () => {
    const getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const renderer = new PixiRenderer({ latencyMarker: false });
    try {
      renderer.mountRuntimeResources();
      const p1Loadout = resolvePilotLoadoutV3(
        {
          airframeId: 'chassis_balanced',
          primaryWeaponId: 'wpn_spread',
          secondaryWeaponId: null,
        },
        createDefaultMirrorRanks(),
        CONTENT_REGISTRY,
      );
      const world = createWorldState({
        contentHash: CONTENT_REGISTRY.contentHash,
        runSeed: 77,
        mode: 'solo',
        sectorId: 'sec_1_emerald_foothills',
        sectorIndex: 0,
        loadouts: [p1Loadout, null],
        startWeaponLevel: 1,
        initialAutofire: [true, true],
        initialRerolls: 0,
      });

      const ev = pushEvent(world.events, 'squadron_wiped', 42);
      expect(ev).not.toBeNull();
      ev!.xFx = 135 * FX_SCALE;
      ev!.yFx = 140 * FX_SCALE;
      ev!.value = 1500;

      renderer.onSimTick(world);

      const activeCallouts = renderer.vfx.callouts.filter((c) => c.active);
      expect(activeCallouts.some((c) => c.text === 'SQUADRON CLEAR +1500')).toBe(true);
      const clearCallout = activeCallouts.find((c) => c.text === 'SQUADRON CLEAR +1500')!;
      expect(clearCallout.layer).toBe('L5_ExplosionsPickups');
      expect(clearCallout.color).toBe(RUNTIME_COLORS.calloutPower.color);

      const activeGoldRings = renderer.vfx.rings.filter(
        (r) => r.active && r.kind === 'power_level' && r.color === RUNTIME_COLORS.powerRing.color,
      );
      expect(activeGoldRings.length).toBeGreaterThanOrEqual(1);
      expect(renderer.vfx.sparks.some((p) => p.active)).toBe(true);
      // Zero L4 coverage impact
      expect(renderer.getLastCoverageStats().coverageRatio).toBe(0);
    } finally {
      renderer.dispose();
      getContextSpy.mockRestore();
    }
  });
});

// ── 3. Flight Deck Campaign Switcher & Local ROM Importer UI ─────────────────

describe('Wave 2C-App-UI — WeaponSelectOverlay Campaign Strip & ROM Importer', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  function mockActions(): GameActions {
    const noop = (): void => undefined;
    return {
      startSortie: vi.fn(noop),
      resumeCheckpoint: vi.fn(noop),
      discardCheckpoint: vi.fn(noop),
      openHangar: vi.fn(noop),
      openTitle: vi.fn(noop),
      setPaused: vi.fn(noop),
      restartSortie: vi.fn(noop),
      abortToHangar: vi.fn(noop),
      submitRetrofitAction: vi.fn(noop),
      submitDraftPick: vi.fn(noop),
      upgradeMirrorNode: vi.fn(() => false),
      setLoadout: vi.fn(noop),
      clearContract: vi.fn(noop),
      exportReplayJson: vi.fn(() => null),
      downloadReplay: vi.fn(noop),
      toggleFullscreen: vi.fn(noop),
      unlockAudio: vi.fn(noop),
      setCoopMode: vi.fn(noop),
      swapCoopInputSources: vi.fn(noop),
      updatePilotLoadout: vi.fn(noop),
      equipModule: vi.fn(noop),
      craftEvolution: vi.fn(() => false),
      craftModuleTier: vi.fn(() => false),
      unlockBlueprintWithFragments: vi.fn(() => false),
      unlockAirframe: vi.fn(() => false),
      selectAirframe: vi.fn(noop),
      unlockMasteryNode: vi.fn(() => false),
      savePreset: vi.fn(() => false),
      applyPreset: vi.fn(() => false),
      purchaseLivery: vi.fn(() => false),
      equipLivery: vi.fn(noop),
      armContract: vi.fn(() => false),
      updateSettings: vi.fn(noop),
      playUiCue: vi.fn(noop),
      setCampaignMode: vi.fn(noop),
      importClassicRom: vi.fn(async () => true),
      removeClassicRom: vi.fn(async () => undefined),
    };
  }

  function renderOverlay(snapshot: HudSnapshot, actions: GameActions): void {
    act(() => {
      root.render(createElement(WeaponSelectOverlay, { snapshot, actions }));
    });
  }

  it('renders unimported ROM state, keeps all focus-nav indices intact, and wires file import & error dismissal', () => {
    const actions = mockActions();
    const snap = makeHudSnapshot({
      campaignMode: 'core',
      classicRomReady: false,
      classicRomTitle: null,
      classicRomStageCount: 0,
      classicRomSpawnCount: 0,
      classicRomError: 'Invalid ROM file: expected 512 KiB Fire Shark image.',
    });
    renderOverlay(snap, actions);

    expect(host.querySelector('[data-testid="campaign-mode-core"]')?.textContent).toContain('FIRE SHARKER (6 SECTORS)');
    expect(host.querySelector('[data-testid="campaign-mode-classic"]')?.textContent).toContain('CLASSIC 10-STAGE');
    expect(host.querySelector('[data-testid="classic-rom-import-btn"]')?.textContent).toContain('IMPORT ROM (.MD / .ZIP)');

    const fileInput = host.querySelector('[data-testid="classic-rom-file-input"]') as HTMLInputElement | null;
    expect(fileInput).not.toBeNull();
    expect(fileInput?.accept).toBe('.md,.bin,.gen,.smd,.zip');

    // Error line renders and dismisses cleanly
    expect(host.querySelector('[data-testid="classic-rom-error"]')?.textContent).toContain('Invalid ROM file');
    act(() => {
      (host.querySelector('[data-testid="classic-rom-error-dismiss"]') as HTMLButtonElement).click();
    });
    expect(host.querySelector('[data-testid="classic-rom-error"]')).toBeNull();

    // Existing focus-nav indices remain 100% intact (0..N-1 contiguous, open-hangar === 5)
    expect(host.querySelector('[data-testid="open-hangar"]')?.getAttribute('data-nav-index')).toBe('5');
    const navIndices = Array.from(host.querySelectorAll('[data-nav-index]'))
      .map((el) => Number(el.getAttribute('data-nav-index')))
      .sort((a, b) => a - b);
    expect(navIndices).toEqual(Array.from({ length: navIndices.length }, (_, i) => i));
  });

  it('renders READY · 10 STAGES badge + REMOVE button when classicRomReady and invokes setCampaignMode & removeClassicRom', () => {
    const actions = mockActions();
    const snap = makeHudSnapshot({
      campaignMode: 'classic',
      classicRomReady: true,
      classicRomTitle: 'FIRE SHARK',
      classicRomStageCount: 10,
      classicRomSpawnCount: 3000,
      classicRomError: null,
    });
    renderOverlay(snap, actions);

    const status = host.querySelector('[data-testid="classic-rom-status"]');
    expect(status?.textContent).toContain('READY · 10 STAGES');
    expect(status?.getAttribute('title')).toContain('FIRE SHARK');
    expect(host.querySelector('[data-testid="classic-rom-import-btn"]')).toBeNull();

    act(() => {
      (host.querySelector('[data-testid="campaign-mode-core"]') as HTMLButtonElement).click();
    });
    expect(actions.setCampaignMode).toHaveBeenCalledWith('core');

    act(() => {
      (host.querySelector('[data-testid="campaign-mode-classic"]') as HTMLButtonElement).click();
    });
    expect(actions.setCampaignMode).toHaveBeenCalledWith('classic');

    act(() => {
      (host.querySelector('[data-testid="classic-rom-remove-btn"]') as HTMLButtonElement).click();
    });
    expect(actions.removeClassicRom).toHaveBeenCalledTimes(1);
  });
});
