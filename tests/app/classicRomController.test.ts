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
import { indexedDB as fakeIndexedDB } from 'fake-indexeddb';
import { GameController, type GameControllerOptions } from '@app/gameController';
import type { GameActions, HudSnapshot } from '@app/hudStore';
import {
  IndexedDBStorageV3,
  MemoryStorageAdapterV3,
  STORAGE_DB_NAME,
  type CheckpointCommitResultV3,
} from '@platform/storage';
import {
  buildClassicCampaignRegistry,
  CLASSIC_SECTOR_ORDER,
} from '@content/romImport/classicCampaignBuilder';
import { parseFireSharkRom, type ParsedFireSharkRom } from '@content/romImport/fireSharkRomParser';
import { createDefaultMirrorRanks } from '@content/mirror';
import { CONTENT_REGISTRY } from '@content/registry';
import type { AtomicCheckpointCommitV3, RunCheckpointV3 } from '@content/saveTypes';
import type { ClassicSectorId, ContentRegistry } from '@content/types';
import { FX_SCALE, SIM_SCHEMA_VERSION } from '@sim/constants';
import { addSalvage, bankCurrentSectorRewards } from '@sim/systems/economy';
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

/**
 * Startup ROM hydration gate: when `pending` is set, `loadClassicRomData()` resolves only once the test
 * releases it, so a boot can be observed while the Classic registry is still hydrating (the P0-4 race).
 * Every other export (and the un-gated read) delegates to the real store.
 */
const romHydrationGate = vi.hoisted(() => ({ pending: null as Promise<ParsedFireSharkRom | null> | null }));
vi.mock('../../src/storage/romCampaignStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/storage/romCampaignStore')>();
  return {
    ...actual,
    loadClassicRomData: () => romHydrationGate.pending ?? actual.loadClassicRomData(),
  };
});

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
    romHydrationGate.pending = null;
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

  /* --- Wave 2 Council remediation (P0-3 / P0-4 / P1) ---------------------- */

  interface ControllerInternals {
    readonly storageQueue: Promise<void>;
    readonly settlePromise: Promise<void> | null;
    readonly activeRunRegistry: ContentRegistry | null;
    readonly classicRegistry: ContentRegistry | null;
    readonly checkpoint: RunCheckpointV3 | null;
    readonly storedCheckpoint: RunCheckpointV3 | null;
    readonly runId: string;
    registryForWorld(world: WorldState): ContentRegistry;
    commitSectorCheckpoint(world: WorldState): void;
    stepWorldOnce(world: WorldState, p1Mask: number, p2Mask: number): void;
    handleSortieEnd(outcome: 'victory' | 'game_over' | 'abort'): Promise<void>;
    flushPendingStorage(): Promise<void>;
  }

  /** Memory adapter whose checkpoint writes can be made to fail, to seed an unresolved `checkpoint` error. */
  class FlakyCheckpointStorageV3 extends MemoryStorageAdapterV3 {
    failCheckpoints = false;

    override async commitSectorCheckpoint(req: AtomicCheckpointCommitV3): Promise<CheckpointCommitResultV3> {
      if (this.failCheckpoints) throw new Error('disk full');
      return super.commitSectorCheckpoint(req);
    }
  }

  async function deleteStorageDatabase(): Promise<void> {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(STORAGE_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  }

  function internalsOf(c: GameController): ControllerInternals {
    return c as unknown as ControllerInternals;
  }

  /** Banks a durable Classic checkpoint for `sectorId` on `c` through a real direct-combat launch. */
  async function seedClassicStageCheckpoint(c: GameController, sectorId: ClassicSectorId, salvage: number): Promise<void> {
    const internal = internalsOf(c);
    window.__fireSharkerDebug!.startDirectCombat({
      mode: 'solo',
      weapon: 'wpn_spread',
      startWeaponLevel: 1,
      seed: 30,
      sectorId,
      maxSectorIndex: 9,
    });
    const world = window.__fireSharkerDebug!.getWorldState()!;
    expect(world.timeline.sectorId).toBe(sectorId);
    addSalvage(world, salvage);
    bankCurrentSectorRewards(world, 0, internal.registryForWorld(world));
    internal.commitSectorCheckpoint(world);
    await internal.storageQueue;
    expect(c.hudStore.getSnapshot().hasResumableCheckpoint).toBe(true);
    expect(c.hudStore.getSnapshot().checkpointSectorId).toBe(sectorId);
    expect(c.hudStore.getSnapshot().checkpointSectorName).toBe('AZURE ARMADA');
    expect(c.hudStore.getSnapshot().saveV3.salvage).toBe(salvage);
  }

  it('P0-4: a page reload BEFORE the ROM hydrates never deletes a Classic checkpoint or tombstones its run; Continue appears after hydration and resumes classic_s3 in Classic mode', async () => {
    const storage = new MemoryStorageAdapterV3();
    const rom = buildSyntheticRom();
    const c1 = await bootFresh({ storage });
    expect(await c1.actions.importClassicRom(rom)).toBe(true);
    await seedClassicStageCheckpoint(c1, 'classic_s3', 120);
    const stored = await storage.peekCheckpoint(SIM_SCHEMA_VERSION);
    expect(stored?.nextSectorId).toBe('classic_s3');
    const ownerRunId = stored!.ownerRunId;

    // Fresh boot on the same save while the ROM is still hydrating: Continue is disabled...
    let releaseRom!: (parsed: ParsedFireSharkRom) => void;
    romHydrationGate.pending = new Promise<ParsedFireSharkRom | null>((resolve) => {
      releaseRom = resolve;
    });
    const c2 = await bootFresh({ storage });
    expect(c2.hudStore.getSnapshot().classicRomReady).toBe(false);
    expect(c2.hudStore.getSnapshot().hasResumableCheckpoint).toBe(false);
    // ... and that boot must not have destroyed anything on disk.
    expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toMatchObject({ ownerRunId, nextSectorId: 'classic_s3' });
    expect((await storage.loadSquadron())!.settledRunIds).not.toContain(ownerRunId);
    expect((await storage.loadSquadron())!.salvage).toBe(120);
    expect(c2.hudStore.getSnapshot().hasResumableCheckpoint).toBe(false);

    // Hydration lands: Continue becomes available with the real Classic stage name.
    releaseRom(parseFireSharkRom(rom));
    romHydrationGate.pending = null;
    await vi.waitFor(() => expect(c2.hudStore.getSnapshot().hasResumableCheckpoint).toBe(true));
    const hydrated = c2.hudStore.getSnapshot();
    expect(hydrated.classicRomReady).toBe(true);
    expect(hydrated.classicRomStageCount).toBe(10);
    expect(hydrated.checkpointSectorId).toBe('classic_s3');
    expect(hydrated.checkpointSectorName).toBe('AZURE ARMADA');
    expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toMatchObject({ ownerRunId });

    c2.actions.resumeCheckpoint();
    await vi.waitFor(() => expect(c2.hudStore.getSnapshot().screen).toBe('combat'));
    const resumed = c2.hudStore.getSnapshot();
    const world = window.__fireSharkerDebug!.getWorldState()!;
    expect(world.timeline.sectorId).toBe('classic_s3');
    expect(world.timeline.sectorIndex).toBe(2);
    expect(world.rules.maxSectorIndex).toBe(9);
    expect(resumed.campaignMode).toBe('classic');
    expect(resumed.sectorId).toBe('classic_s3');
    expect(resumed.sectorName).toBe('AZURE ARMADA');
    expect(resumed.sectorActIndex).toBe(1);
    expect(resumed.sectorActSalvageBps).toBe(10_000);
    // The resumed world is pinned on the Classic overlay it was checkpointed with.
    const internal = internalsOf(c2);
    expect(internal.activeRunRegistry).toBe(internal.classicRegistry);
    expect(internal.registryForWorld(world)).toBe(internal.classicRegistry);
    expect(internal.classicRegistry!.classicSectors).toBeDefined();

    // A later Sortie Again / retry relaunches inside the Classic campaign, not the core sectors.
    c2.actions.abortToHangar();
    await internal.settlePromise;
    await internal.storageQueue;
    expect(c2.hudStore.getSnapshot().hasResumableCheckpoint).toBe(false);
    expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toBeNull();
    expect(c2.hudStore.getSnapshot().saveV3.salvage).toBe(120);
    expect(c2.hudStore.getSnapshot().saveV3.settledRunIds).toContain(ownerRunId);
    c2.actions.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    expect(window.__fireSharkerDebug!.getWorldState()!.timeline.sectorId).toBe('classic_s1');
  });

  it('P0-4: a Classic checkpoint survives boots with the ROM absent (no tombstone) and becomes resumable once the matching ROM is imported', async () => {
    const storage = new MemoryStorageAdapterV3();
    const c1 = await bootFresh({ storage });
    expect(await c1.actions.importClassicRom(buildSyntheticRom())).toBe(true);
    await seedClassicStageCheckpoint(c1, 'classic_s3', 80);
    const ownerRunId = (await storage.peekCheckpoint(SIM_SCHEMA_VERSION))!.ownerRunId;

    // ROM absent on reload: Continue stays disabled while the checkpoint waits untouched in storage.
    await clearClassicRomData();
    const c2 = await bootFresh({ storage });
    await vi.waitFor(() => expect(c2.hudStore.getSnapshot().classicRomReady).toBe(false));
    expect(c2.hudStore.getSnapshot().hasResumableCheckpoint).toBe(false);
    expect(c2.hudStore.getSnapshot().checkpointSectorName).toBeNull();
    expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toMatchObject({ ownerRunId, nextSectorId: 'classic_s3' });
    expect((await storage.loadSquadron())!.settledRunIds).not.toContain(ownerRunId);

    // Importing the matching ROM makes Continue available under the real Classic stage name.
    expect(await c2.actions.importClassicRom(buildSyntheticRom())).toBe(true);
    const imported = c2.hudStore.getSnapshot();
    expect(imported.hasResumableCheckpoint).toBe(true);
    expect(imported.checkpointSectorId).toBe('classic_s3');
    expect(imported.checkpointSectorName).toBe('AZURE ARMADA');

    // A different ROM (other overlay hash) disables Continue but keeps the checkpoint for its own ROM.
    const otherRom = buildSyntheticRom();
    writeU16(otherRom, 0x18e, 0x4321);
    expect(await c2.actions.importClassicRom(otherRom)).toBe(true);
    expect(c2.hudStore.getSnapshot().hasResumableCheckpoint).toBe(false);
    expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toMatchObject({ ownerRunId });

    // Removing the ROM preserves it too; nothing is ever tombstoned by a read.
    await c2.actions.removeClassicRom();
    expect(c2.hudStore.getSnapshot().hasResumableCheckpoint).toBe(false);
    expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toMatchObject({ ownerRunId, nextSectorId: 'classic_s3' });
    expect((await storage.loadSquadron())!.settledRunIds).not.toContain(ownerRunId);
    expect((await storage.loadSquadron())!.salvage).toBe(80);
  });

  it('P1-3 (Final-Rem-B): Stages 2..10 stay pinned to the launched ROM until the Classic sortie ends, then follow the library', async () => {
    const c = await bootFresh();
    const tilemaps = new Map<string, unknown>();
    const internal = internalsOf(c);
    const noop = (): void => undefined;
    (c as unknown as { renderer: unknown }).renderer = {
      setActiveSectorTilemap: (sectorId: string, tilemap?: unknown) => {
        tilemaps.set(sectorId, tilemap);
      },
      setLiveries: noop,
      resetVfx: noop,
      prepareSector: noop,
      onSimTick: noop,
      render: noop,
      dispose: noop,
    };
    expect(await c.actions.importClassicRom(buildSyntheticRom())).toBe(true);
    const romA = internal.classicRegistry!;
    const expectAllStages = (registry: ContentRegistry | null, note: string): void => {
      for (const sid of CLASSIC_SECTOR_ORDER) {
        expect(tilemaps.get(sid), `${note}: ${sid}`).toBe(registry?.classicSectors?.[sid]?.tilemap);
      }
    };
    expectAllStages(romA, 'library installed');

    c.actions.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    const world = window.__fireSharkerDebug!.getWorldState()!;
    expect(world.timeline.sectorId).toBe('classic_s1');
    const pinned = internal.activeRunRegistry!;
    expect(pinned).toBe(romA);
    expect(internal.registryForWorld(world)).toBe(pinned);

    // Remove ROM A mid-sortie: the running sortie keeps flying its pinned overlay...
    await c.actions.removeClassicRom();
    expect(c.hudStore.getSnapshot().campaignMode).toBe('core');
    expect(internal.classicRegistry).toBeNull();
    expect(internal.activeRunRegistry).toBe(pinned);
    expect(internal.registryForWorld(world)).toBe(pinned);
    // ...and EVERY stage tilemap, including the nine stages still ahead of the player, stays ROM A's.
    expectAllStages(pinned, 'ROM removed mid-sortie');

    const tickBefore = world.tick;
    for (let t = 0; t < 100; t++) internal.stepWorldOnce(world, 0, 0);
    expect(world.tick).toBeGreaterThanOrEqual(tickBefore + 100);
    expect(world.timeline.sectorId).toBe('classic_s1');
    expect(c.hudStore.getSnapshot().sectorName).toBe('COASTAL AIRFIELD');

    // Replacing the library with a different ROM mid-sortie changes nothing for the live sortie.
    const romB = buildSyntheticRom();
    writeU16(romB, 0x18e, 0x4321);
    romB[TILEMAP + 5] = 0x7f;
    expect(await c.actions.importClassicRom(romB)).toBe(true);
    const libraryB = internal.classicRegistry!;
    expect(libraryB).not.toBe(pinned);
    expect(libraryB.contentHash).not.toBe(pinned.contentHash);
    expect(internal.registryForWorld(world)).toBe(pinned);
    expect(internal.activeRunRegistry).toBe(pinned);
    expectAllStages(pinned, 'ROM replaced mid-sortie');

    // Leaving combat releases the pin: the renderer switches to ROM B immediately for the next launch.
    c.actions.openTitle();
    expect(internal.activeRunRegistry).toBeNull();
    expectAllStages(libraryB, 'after leaving combat');
    c.actions.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    const nextWorld = window.__fireSharkerDebug!.getWorldState()!;
    expect(nextWorld.timeline.sectorId).toBe('classic_s1');
    expect(internal.activeRunRegistry).toBe(libraryB);
    expect(internal.registryForWorld(nextWorld)).toBe(libraryB);

    // Removing ROM B during that sortie pins B until it ends, then clears the stage tilemaps.
    await c.actions.removeClassicRom();
    expectAllStages(libraryB, 'ROM B removed mid-sortie');
    c.actions.openHangar();
    expect(internal.activeRunRegistry).toBeNull();
    for (const sid of CLASSIC_SECTOR_ORDER) expect(tilemaps.get(sid)).toBeUndefined();
  });

  it('P0 (Final-Rem-B): a second tab cannot discard a checkpoint whose run another tab is flying; that tab still settles with full payout', async () => {
    // Two genuine IndexedDB tabs sharing one save: BroadcastChannel arbitration makes the lease real.
    (globalThis as { indexedDB?: IDBFactory }).indexedDB = fakeIndexedDB;
    const storages: IndexedDBStorageV3[] = [];
    try {
      await deleteStorageDatabase();
      const storageA = await IndexedDBStorageV3.open({ arbitrationMs: 5 });
      storages.push(storageA);
      const tabA = await bootFresh({ storage: storageA });
      const dbgA = window.__fireSharkerDebug!;
      const internalA = internalsOf(tabA);
      dbgA.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 61 });
      const worldA = dbgA.getWorldState()!;
      addSalvage(worldA, 120);
      bankCurrentSectorRewards(worldA, 0, CONTENT_REGISTRY);
      internalA.commitSectorCheckpoint(worldA);
      await internalA.storageQueue;
      const ownerRunId = internalA.runId;
      expect(await storageA.peekCheckpoint(SIM_SCHEMA_VERSION)).toMatchObject({
        ownerRunId,
        nextSectorId: 'sec_1_emerald_foothills',
      });
      expect(tabA.hudStore.getSnapshot().saveV3.salvage).toBe(120);

      // Tab B opens on the same save while Tab A is still flying `ownerRunId` and holding its lease.
      const storageB = await IndexedDBStorageV3.open({ arbitrationMs: 5 });
      storages.push(storageB);
      const tabB = await bootFresh({ storage: storageB });
      const internalB = internalsOf(tabB);
      expect(tabB.hudStore.getSnapshot().hasResumableCheckpoint).toBe(true);
      expect(tabB.hudStore.getSnapshot().checkpointSectorId).toBe('sec_1_emerald_foothills');

      tabB.discardCheckpoint();
      await internalB.storageQueue;

      // Neither deleted nor tombstoned: Tab B is told the sortie is live in another tab and keeps seeing it.
      expect(await storageB.peekCheckpoint(SIM_SCHEMA_VERSION)).toMatchObject({ ownerRunId });
      expect((await storageB.loadSquadron())!.settledRunIds).not.toContain(ownerRunId);
      const snapB = tabB.hudStore.getSnapshot();
      expect(snapB.tabLockConflict).toBe(true);
      expect(snapB.storageWarning).toMatch(/Another tab is currently flying this sortie/);
      expect(snapB.hasResumableCheckpoint).toBe(true);
      expect(snapB.checkpointSectorId).toBe('sec_1_emerald_foothills');
      expect(internalB.storedCheckpoint?.ownerRunId).toBe(ownerRunId);

      // Tab A keeps its lease (a further checkpoint write stays clean) and settles with the FULL payout.
      internalA.commitSectorCheckpoint(worldA);
      await internalA.storageQueue;
      expect(tabA.hudStore.getSnapshot().storageWarning).toBeNull();
      expect(tabA.hudStore.getSnapshot().tabLockConflict).toBe(false);
      expect(tabA.hudStore.getSnapshot().hasResumableCheckpoint).toBe(true);

      await dbgA.forceSettleSector1ForTest({ fullDismantle: true });
      await internalA.settlePromise;
      const snapA = tabA.hudStore.getSnapshot();
      expect(snapA.debrief?.outcome).toBe('victory');
      // Banked 120 was credited at checkpoint time; the settlement pays the boss remainder on top.
      expect(snapA.debrief?.rewards.salvage).toBeGreaterThan(120);
      expect(snapA.saveV3.salvage).toBe(snapA.debrief?.rewards.salvage);
      expect(snapA.saveV3.settledRunIds).toContain(ownerRunId);
      expect(await storageA.peekCheckpoint(SIM_SCHEMA_VERSION)).toBeNull();
    } finally {
      for (const storage of storages) storage.close();
      delete (globalThis as { indexedDB?: IDBFactory }).indexedDB;
    }
  });

  it('P1-1 (Final-Rem-B): a new Core sortie retires an unlocked Classic checkpoint whose ROM was removed, so its own checkpoint commits with no foreign_checkpoint_owner', async () => {
    const storage = new MemoryStorageAdapterV3();
    const c = await bootFresh({ storage });
    const internal = internalsOf(c);
    expect(await c.actions.importClassicRom(buildSyntheticRom())).toBe(true);
    await seedClassicStageCheckpoint(c, 'classic_s3', 80);
    const classicRunId = internal.runId;

    // ROM removed: Continue hides, but the Classic checkpoint waits untouched in storage.
    await c.actions.removeClassicRom();
    expect(c.hudStore.getSnapshot().hasResumableCheckpoint).toBe(false);
    expect(c.hudStore.getSnapshot().checkpointSectorName).toBeNull();
    expect(internal.storedCheckpoint).toMatchObject({ ownerRunId: classicRunId, nextSectorId: 'classic_s3' });
    expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toMatchObject({ ownerRunId: classicRunId });
    expect((await storage.loadSquadron())!.settledRunIds).not.toContain(classicRunId);

    c.actions.openTitle();
    c.actions.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    await internal.storageQueue;
    const coreWorld = window.__fireSharkerDebug!.getWorldState()!;
    expect(coreWorld.timeline.sectorId).toBe('sec_1_emerald_foothills');
    expect(internal.storedCheckpoint).toBeNull();
    expect(c.hudStore.getSnapshot().tabLockConflict).toBe(false);
    expect((await storage.loadSquadron())!.settledRunIds).toContain(classicRunId);

    // The Core sortie's sector checkpoint commits cleanly instead of colliding with the stale owner.
    addSalvage(coreWorld, 40);
    bankCurrentSectorRewards(coreWorld, 0, CONTENT_REGISTRY);
    internal.commitSectorCheckpoint(coreWorld);
    await internal.storageQueue;

    const snap = c.hudStore.getSnapshot();
    expect(snap.storageWarning ?? '').not.toMatch(/older run checkpoint|Failed to/);
    expect(snap.hasResumableCheckpoint).toBe(true);
    expect(snap.checkpointSectorId).toBe('sec_1_emerald_foothills');
    expect(snap.saveV3.salvage).toBe(120);
    expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toMatchObject({
      ownerRunId: internal.runId,
      nextSectorId: 'sec_1_emerald_foothills',
    });
  });

  it('P1-1 (Final-Rem-B): Discard retires a hidden Classic checkpoint (ROM removed) without re-importing the ROM', async () => {
    const storage = new MemoryStorageAdapterV3();
    const c = await bootFresh({ storage });
    const internal = internalsOf(c);
    expect(await c.actions.importClassicRom(buildSyntheticRom())).toBe(true);
    await seedClassicStageCheckpoint(c, 'classic_s3', 60);
    const classicRunId = internal.runId;

    await c.actions.removeClassicRom();
    c.actions.openTitle();
    expect(c.hudStore.getSnapshot().hasResumableCheckpoint).toBe(false);
    expect(c.hudStore.getSnapshot().hasDiscardableCheckpoint).toBe(true);
    expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toMatchObject({ ownerRunId: classicRunId });

    c.discardCheckpoint();
    await internal.storageQueue;
    expect(c.hudStore.getSnapshot().hasResumableCheckpoint).toBe(false);
    expect(c.hudStore.getSnapshot().hasDiscardableCheckpoint).toBe(false);
    expect(internal.storedCheckpoint).toBeNull();
    expect(await storage.peekCheckpoint(SIM_SCHEMA_VERSION)).toBeNull();
    expect(c.hudStore.getSnapshot().saveV3.settledRunIds).toContain(classicRunId);
    expect(c.hudStore.getSnapshot().saveV3.salvage).toBe(60);
  });

  it('P1-4 (Final-Rem-B): a Classic replay verifies against the pinned run registry after its ROM is removed mid-sortie', async () => {
    const c = await bootFresh();
    const internal = internalsOf(c);
    expect(await c.actions.importClassicRom(buildSyntheticRom())).toBe(true);
    c.actions.startSortie({ mode: 'solo', p1PrimaryWeapon: 'wpn_spread' });
    const dbg = window.__fireSharkerDebug!;
    const world = dbg.getWorldState()!;
    expect(world.timeline.sectorId).toBe('classic_s1');
    const pinned = internal.activeRunRegistry!;
    expect(pinned.classicSectors).toBeDefined();
    for (let t = 0; t < 120; t++) internal.stepWorldOnce(world, 0, 0);
    expect(world.tick).toBe(120);

    // The ROM leaves the library mid-sortie: nothing in the library knows this content hash anymore.
    await c.actions.removeClassicRom();
    expect(internal.classicRegistry).toBeNull();
    expect(internal.activeRunRegistry).toBe(pinned);

    await internal.handleSortieEnd('abort');
    const json = c.exportReplayJson();
    expect(json).not.toBeNull();
    expect((JSON.parse(json!) as { contentHash: number }).contentHash).toBe(pinned.contentHash);
    expect(dbg.runReplayJson(json!)).toMatchObject({ ok: true, tick: 120 });

    // Once the sortie is left the pin is released: with the ROM absent the same replay can no longer verify.
    c.actions.openTitle();
    expect(internal.activeRunRegistry).toBeNull();
    expect(dbg.runReplayJson(json!).ok).toBe(false);
  });

  it('P1-5 (Final-Rem-B): a successful checkpoint re-read during ROM import/removal never clears an unresolved checkpoint write failure', async () => {
    const storage = new FlakyCheckpointStorageV3();
    const c = await bootFresh({ storage });
    const internal = internalsOf(c);
    window.__fireSharkerDebug!.startDirectCombat({ mode: 'solo', weapon: 'wpn_spread', startWeaponLevel: 1, seed: 64 });
    const world = window.__fireSharkerDebug!.getWorldState()!;
    addSalvage(world, 50);
    bankCurrentSectorRewards(world, 0, CONTENT_REGISTRY);
    storage.failCheckpoints = true;
    internal.commitSectorCheckpoint(world);
    await internal.storageQueue;
    await vi.waitFor(() =>
      expect(c.hudStore.getSnapshot().storageWarning).toContain('Failed to save sector checkpoint'),
    );
    expect(c.hudStore.getSnapshot().hasResumableCheckpoint).toBe(false);
    storage.failCheckpoints = false;

    // Both ROM mutations re-inspect the stored checkpoint; neither read may resolve the pending write error.
    expect(await c.actions.importClassicRom(buildSyntheticRom())).toBe(true);
    await expect(internal.flushPendingStorage()).rejects.toThrow('disk full');
    await c.actions.removeClassicRom();
    await expect(internal.flushPendingStorage()).rejects.toThrow('disk full');
    expect(c.hudStore.getSnapshot().hasResumableCheckpoint).toBe(false);
  });

  it('P0-3: HudSnapshot carries sectorName / sectorActIndex / sectorActSalvageBps for Classic stages 1, 5 and 8 (and core sectors)', async () => {
    const c = await bootFresh();
    expect(await c.actions.importClassicRom(buildSyntheticRom())).toBe(true);
    const expected: ReadonlyArray<readonly [ClassicSectorId, string, 1 | 2 | 3, number]> = [
      ['classic_s1', 'COASTAL AIRFIELD', 1, 10_000],
      ['classic_s5', 'JUNGLE RIVERFRONT', 2, 13_000],
      ['classic_s8', 'FOUNDRY CITADEL', 3, 16_000],
    ];
    for (const [sectorId, name, actIndex, salvageBps] of expected) {
      window.__fireSharkerDebug!.startDirectCombat({
        mode: 'solo',
        weapon: 'wpn_spread',
        startWeaponLevel: 1,
        seed: 5,
        sectorId,
        maxSectorIndex: 9,
      });
      const snap = c.hudStore.getSnapshot();
      expect(snap.sectorId).toBe(sectorId);
      expect(snap.sectorName).toBe(name);
      expect(snap.sectorActIndex).toBe(actIndex);
      expect(snap.sectorActSalvageBps).toBe(salvageBps);
    }
    // Core sectors resolve through the shared strings table and the core Act salvage multipliers.
    window.__fireSharkerDebug!.startDirectCombat({
      mode: 'solo',
      weapon: 'wpn_spread',
      startWeaponLevel: 1,
      seed: 5,
      sectorId: 'sec_3_foundry_rail',
    });
    const core = c.hudStore.getSnapshot();
    expect(core.sectorName).toBe('Foundry Rail Corridor');
    expect(core.sectorActIndex).toBe(2);
    expect(core.sectorActSalvageBps).toBe(13_000);
    expect(core.sectorId).toBe('sec_3_foundry_rail');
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
