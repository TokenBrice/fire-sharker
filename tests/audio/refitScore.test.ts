// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { GameController } from '@app/gameController';
import type { DirectCombatOptions } from '@app/debugBridge';
import type { AudioEngine } from '@audio/engine';
import { refitScore } from '@audio/refitScore';
import { compileTrack } from '@audio/sequencer';
import { BGM_SECTOR2 } from '@audio/tracks/sector2';
import type { WorkletInMessage } from '@audio/types';
import { CONTENT_REGISTRY } from '@content/registry';
import { MemoryStorageAdapterV4 } from '@platform/storageV4';
import type { PixiRenderer, SectorLoadError } from '@render/renderer';
import { resolveCratePickup } from '@sim/systems/progression';

it('uses exactly the opening two bars of the Armada study in 12/8', () => {
  const original = compileTrack(BGM_SECTOR2);
  const bay = refitScore(original);
  expect(bay).toMatchObject({ stepsPerBar: 12, bpm: 134, loopStart: 0, totalSteps: 24, loopMode: 'loop' });
  const scales: Record<number, number> = { 0: 0.5, 3: 0.45, 5: 0.32 };
  expect(bay.byStep).toEqual(original.byStep.slice(0, 24).map(notes =>
    notes.filter(n => n.channel in scales).map(n => ({ ...n, vel: n.vel * scales[n.channel]! })),
  ));
  expect(original).toEqual(compileTrack(BGM_SECTOR2));
});

class MusicClock {
  currentTime = 0;
  state = 'running';
  audioWorklet = { addModule: async () => {} };
  addEventListener() {}
  createGain() { return { gain: { setTargetAtTime() {}, cancelScheduledValues() {} }, connect() {} }; }
  createDynamicsCompressor() { return { threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect() {} }; }
  async suspend() { this.state = 'suspended'; }
  async resume() { this.state = 'running'; }
  async close() { this.state = 'closed'; }
}

let game: GameController;
afterEach(() => {
  game?.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function launch(options: DirectCombatOptions = {}) {
  const messages: WorkletInMessage[] = [];
  vi.stubGlobal('AudioContext', MusicClock);
  vi.stubGlobal('AudioWorkletNode', class {
    port = { postMessage(msg: WorkletInMessage) {
      if (msg.type === 'batch') messages.push(...msg.messages);
      else messages.push(msg);
    } };
    connect() {}
    disconnect() {}
  });
  game = new GameController({ storage: new MemoryStorageAdapterV4() });
  await game.init();
  const host = game as unknown as {
    audio: AudioEngine;
    renderer: PixiRenderer;
    storageQueue: Promise<void>;
    loop: { stop(): void; isPaused(): boolean };
    onStep(): void;
    applyOnlineDrafts(): void;
    playScreenMusic(): void;
  };
  host.loop.stop();
  await host.audio.init();
  const clock = host.audio.context as unknown as MusicClock;
  const seq = host.audio.sequencer;
  const prepare = vi.fn<() => void | Promise<void>>();
  const error = vi.fn<() => SectorLoadError | null>(() => null);
  host.renderer = {
    prepareSector: prepare, getLastSectorLoadError: error, resetVfx() {}, onSimTick() {}, dispose() {},
  } as unknown as PixiRenderer;
  window.__FIRE_SHARKER__!.startDirectCombat({ maxSectorIndex: 9, seed: 7, ...options });
  const world = window.__FIRE_SHARKER__!.getWorldState()!;
  const advance = () => {
    messages.length = 0;
    world.boss.defeated = true;
    world.timeline.sectorClearGraceTicks = 1;
    host.onStep();
  };
  const choose = () => {
    while (game.hudStore.getSnapshot().phase === 'RefitOffer') {
      game.submitDraftCommand(0, 'pick_0');
    }
    expect(game.hudStore.getSnapshot().phase).toBe('Playing');
  };
  const notes = () => messages.filter(m => m.type === 'noteOn');
  return { host, world, seq, clock, messages, notes, prepare, error, advance, choose };
}

it.each([0.02, 8, 30])('loops until a %s s choice, then cancels the bay queue and launches on beat one', async seconds => {
  const { seq, clock, messages, notes, advance, choose } = await launch();
  const original = seq.getTrack('bgm_sector2')!;
  advance();
  for (let i = 1; i <= seconds * 40; i++) {
    clock.currentTime = i / 40;
    seq.tick();
  }
  clock.currentTime = seconds;
  expect(new Set(notes().map(n => n.channel))).toEqual(new Set([0, 3, 5]));
  const downbeats = notes().filter(n => n.channel === 0 && n.note === 38 && n.velocity === 0.45); // accented D2
  const period = original.stepDur * 24;
  expect(downbeats).toHaveLength(Math.ceil((seconds + 0.05) / period));
  downbeats.forEach((n, i) => expect(n.time).toBeCloseTo(i * period + 0.05));
  messages.length = 0;
  choose();
  expect(messages).toContainEqual(expect.objectContaining({ type: 'sfxTrigger', sfx: 'retrofit_select' }));
  expect(messages.filter(m => m.type === 'allNotesOff')).toEqual([{ type: 'allNotesOff', scope: 'music', clearQueue: true }]);
  expect(notes()).toEqual(original.byStep[0]!.map(({ channel, patch, note, vel, pan }) =>
    ({ type: 'noteOn', time: seconds + 0.05, channel, patch, note, velocity: vel, pan }),
  ));
  expect(seq.getTrack('bgm_sector2')).toBe(original);
});

it('plays each incoming Core accompaniment, reserving the lead and full kit for flight', async () => {
  const { seq, notes, world, advance, choose, messages } = await launch();
  for (const id of [
    'bgm_sector2',
    'bgm_sector3',
    'bgm_sector4',
    'bgm_sector5',
    'bgm_sector6',
    'bgm_sector7',
    'bgm_sector8',
    'bgm_sector9',
    'bgm_sector10',
  ] as const) {
    advance();
    expect(world.phase).toBe('RefitOffer');
    expect(seq.matches(id, 'refit')).toBe(true);
    const original = seq.getTrack(id)!;
    const bay = refitScore(original);
    expect(bay.totalSteps).toBe(2 * original.stepsPerBar);
    expect(bay.byStep.flat().every(n => ![1, 4, 6].includes(n.channel) && n.patch !== 'snare_fm')).toBe(true);
    expect(notes().length).toBeGreaterThanOrEqual(2);
    messages.length = 0;
    choose();
    expect(seq.matches(id, 'full')).toBe(true);
    expect(notes().map(n => n.channel)).toEqual(original.byStep[0]!.map(n => n.channel));
  }
  messages.length = 0;
  expect(resolveCratePickup(world, CONTENT_REGISTRY, false)).toBe(true);
  game.submitDraftCommand(0, 'pick_0');
  expect(world.phase).toBe('Playing');
  expect(messages.some(m => m.type === 'allNotesOff')).toBe(false);
});

it('holds the interlude through early picks, a failed warmup, retry and pause', async () => {
  const { seq, host, prepare, error, advance, choose } = await launch();
  let finish!: () => void;
  prepare.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve; }));
  advance();
  choose();
  host.playScreenMusic(); // a late audio unlock
  expect(seq.matches('bgm_sector2', 'refit')).toBe(true);
  error.mockReturnValueOnce({ sectorId: 'sec_2_azure_armada', failedPacks: [], tileKitFailed: true, message: 'tiles' });
  finish();
  await Promise.resolve();
  expect(game.hudStore.getSnapshot().sectorLoadError?.kind).toBe('assets');
  game.setPaused(true);
  game.retrySectorLoad();
  expect(game.hudStore.getSnapshot().sectorLoadError).toBeNull();
  expect(seq.matches('bgm_sector2', 'refit')).toBe(true);
  game.setPaused(false);
  expect(seq.matches('bgm_sector2', 'full')).toBe(true);
  expect(host.loop.isPaused()).toBe(false);
});

it('waits for warmup without playing a bay loop in Arcade Pure', async () => {
  const { seq, prepare, advance, world } = await launch({ arcadePure: true });
  prepare.mockReturnValueOnce(Promise.resolve());
  advance();
  expect(world.phase).toBe('Playing');
  expect(seq.currentTrack).toBeNull();
  await Promise.resolve();
  expect(seq.matches('bgm_sector2', 'full')).toBe(true);
});

it('restores the interlude when resuming a checkpoint inside Refit', async () => {
  const { host, seq, advance, choose } = await launch();
  advance();
  await host.storageQueue;
  game.openTitle();
  game.resumeCheckpoint();
  await host.storageQueue;
  expect(game.hudStore.getSnapshot().phase).toBe('RefitOffer');
  expect(seq.matches('bgm_sector2', 'refit')).toBe(true);
  choose();
  expect(seq.matches('bgm_sector2', 'full')).toBe(true);
});

it('waits for both online pilots and the first paired input after the last pick', async () => {
  const { host, seq, world, advance } = await launch({ mode: 'coop' });
  advance();
  const drafts = [0, 1].map(pilot => Array(2).fill({ pilot, action: 'pick_0' }));
  const frame = vi.fn().mockReturnValueOnce(null).mockReturnValue([0, 0]);
  Object.assign(host, { online: { takeDrafts: () => drafts.shift() ?? [], frame, close() {} } });
  host.applyOnlineDrafts();
  expect(world.phase).toBe('RefitOffer');
  expect(seq.matches('bgm_sector2', 'refit')).toBe(true);
  host.applyOnlineDrafts();
  expect(world.phase).toBe('Playing');
  const tick = world.tick;
  host.onStep();
  expect(world.tick).toBe(tick);
  expect(seq.matches('bgm_sector2', 'refit')).toBe(true);
  host.onStep();
  expect(world.tick).toBe(tick + 1);
  expect(seq.matches('bgm_sector2', 'full')).toBe(true);
});

it('drops a pending launch on abort even when renderer completion arrives late', async () => {
  const { seq, prepare, advance, choose } = await launch();
  prepare.mockReturnValueOnce(Promise.resolve());
  advance();
  choose();
  game.abortToFlightDeck();
  await Promise.resolve();
  expect(seq.currentTrack).toBe('bgm_title');
});

it('keeps the same Refit across blur and honors a launch requested while suspended', async () => {
  const { host, seq, advance, choose, notes, messages } = await launch();
  advance();
  await host.audio.suspendForBlur();
  await host.audio.resumeFromBlur();
  expect(seq.matches('bgm_sector2', 'refit')).toBe(true);
  await host.audio.suspendForBlur();
  choose();
  expect(seq.state).toBe('paused');
  messages.length = 0;
  await host.audio.resumeFromBlur();
  expect(seq.matches('bgm_sector2', 'full')).toBe(true);
  expect(notes()).toHaveLength(7);
});
