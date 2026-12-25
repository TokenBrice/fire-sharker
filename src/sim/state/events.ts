/**
 * Zero-alloc per-tick event ring. `SimEvent.type` mirrors `AudioSimEventType`
 * (src/audio/types.ts) and every field is structurally compatible with `AudioSimEvent`,
 * so the audio layer can consume slots directly. The ring is per-tick output and is
 * excluded from the persistent WorldState hash.
 */
import { MAX_EVENTS_PER_TICK } from '@sim/constants';

export type SimEventType =
  | 'player_shot_fired'
  | 'weapon_swapped'
  | 'avionics_activated'
  | 'bomb_launched'
  | 'bomb_detonated'
  | 'deathbomb_save'
  | 'shield_shatter'
  | 'shield_ready'
  | 'player_death'
  | 'player_respawn'
  | 'rescue_beacon_spawned'
  | 'rescue_beacon_touched'
  | 'graze'
  | 'enemy_hit'
  | 'enemy_destroyed'
  | 'boss_warning'
  | 'boss_spawned'
  | 'boss_hardpoint_destroyed'
  | 'boss_armor_broken'
  | 'boss_defeated'
  | 'pickup_collected'
  | 'power_pickup'
  | 'weapon_level_up'
  | 'weapon_level_down'
  | 'medal_missed'
  | 'extend_awarded'
  | 'retrofit_offer_opened'
  | 'retrofit_selected'
  | 'sector_cleared'
  | 'evolution_proc'
  | 'wingman_fired'
  | 'boss_phase_shift'
  | 'boss_attack_cue'
  | 'boss_enrage'
  | 'boss_wind_cue'
  | 'player_chilled'
  | 'beam_cancelled'
  | 'miniboss_warning'
  | 'victory_flyoff'
  | 'sector_start'
  | 'aoe_pulse'
  | 'squadron_wiped';

export type SimEventSize = 'small' | 'medium' | 'large';

export interface SimEvent {
  type: SimEventType;
  tick: number;
  pilot: 0 | 1;
  xFx: number;
  yFx: number;
  fromXFx: number;
  fromYFx: number;
  weapon: string;
  armored: boolean;
  size: SimEventSize;
  kind: string;
  chain: number;
  value: number;
}

export interface SimEventRing {
  /** Backing slots; only `[0, count)` are valid for the current tick. */
  readonly events: SimEvent[];
  count: number;
}

function resetEvent(e: SimEvent, type: SimEventType, tick: number, pilot: 0 | 1): void {
  e.type = type;
  e.tick = tick;
  e.pilot = pilot;
  e.xFx = 0;
  e.yFx = 0;
  e.fromXFx = 0;
  e.fromYFx = 0;
  e.weapon = '';
  e.armored = false;
  e.size = 'small';
  e.kind = '';
  e.chain = 0;
  e.value = 0;
}

export function createEventRing(): SimEventRing {
  const events: SimEvent[] = [];
  for (let i = 0; i < MAX_EVENTS_PER_TICK; i++) {
    events.push({
      type: 'player_shot_fired',
      tick: 0,
      pilot: 0,
      xFx: 0,
      yFx: 0,
      fromXFx: 0,
      fromYFx: 0,
      weapon: '',
      armored: false,
      size: 'small',
      kind: '',
      chain: 0,
      value: 0,
    });
  }
  return { events, count: 0 };
}

export function clearEvents(ring: SimEventRing): void {
  ring.count = 0;
}

/**
 * Claims the next slot, fully resets it and returns it for the caller to fill in.
 * Returns null (event dropped) when the ring is full for this tick.
 */
export function pushEvent(ring: SimEventRing, type: SimEventType, tick: number, pilot: 0 | 1 = 0): SimEvent | null {
  if (ring.count >= MAX_EVENTS_PER_TICK) return null;
  const index = ring.count;
  ring.count = index + 1;
  const e = ring.events[index] as SimEvent;
  resetEvent(e, type, tick, pilot);
  return e;
}

const EMPTY_EVENTS: readonly SimEvent[] = Object.freeze([]);
/** Per-ring reusable view array so `getEvents()` avoids per-tick `.slice()` allocations without cross-ring aliasing. */
const RING_VIEWS = new WeakMap<SimEventRing, SimEvent[]>();

/**
 * Events written this tick: exactly `[0, ring.count)`, so stale slots can never be read.
 * The returned view is reused per ring and valid only until the next `getEvents(ring)` call
 * on the same ring (copy the array if retaining events across calls or ticks).
 */
export function getEvents(ring: SimEventRing): readonly SimEvent[] {
  const count = ring.count;
  if (count === 0) return EMPTY_EVENTS;
  let view = RING_VIEWS.get(ring);
  if (view === undefined) {
    view = [];
    RING_VIEWS.set(ring, view);
  }
  const src = ring.events;
  for (let i = 0; i < count; i++) view[i] = src[i] as SimEvent;
  view.length = count;
  return view;
}
