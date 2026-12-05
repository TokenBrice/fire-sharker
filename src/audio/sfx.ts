/**
 * SFX bank + `SfxRouter`: maps `AudioSimEvent[]` to synth triggers with per-category
 * rate limits (graze ≤ 1 / 50 ms, ≤ 3 overlapping explosions), per-SFX cooldowns and
 * music-duck requests (−4 dB Shatter, −5 dB Bomb, −6 dB Boss Defeat).
 *
 * Pure TypeScript (no DOM) so it is shared with the worklet and headless tests.
 */
import type { AudioSimEvent, DuckSpec, SfxCategory, SfxDef, SfxId, SfxStep } from './types';

function s(patch: string, note: number, at: number, dur: number, vel = 1, pan = 0): SfxStep {
  return { patch, note, at, dur, vel, pan };
}

interface SfxSpec {
  readonly priority: number;
  readonly category: SfxCategory;
  readonly cooldown?: number;
  readonly duck?: DuckSpec;
  readonly steps: readonly SfxStep[];
}

/** 5-stage escalating boss chain detonation: shrinking gaps, deeper & louder each stage. */
function bossChain(): SfxStep[] {
  const times = [0, 0.26, 0.48, 0.66, 0.8];
  const out: SfxStep[] = [];
  times.forEach((t, k) => {
    const pan = k % 2 === 0 ? -0.35 + k * 0.1 : 0.35 - k * 0.1;
    out.push(s('sfx_boom', 40 - k * 3, t, 0.25 + k * 0.05, 0.6 + k * 0.1, pan));
    out.push(s(k < 3 ? 'psg_explode' : 'psg_explode_big', 60, t, 0.3 + k * 0.08, 0.7 + k * 0.075, -pan));
  });
  // Final reactor blast + glittering debris.
  out.push(s('sfx_boom', 24, 1.0, 1.0, 1.0));
  out.push(s('psg_crash', 60, 1.0, 1.2, 1.0));
  return out;
}

const SPECS: Readonly<Record<SfxId, SfxSpec>> = {
  // --- Player weapons (low priority, rate-limited for low fatigue) ---
  shot_shark: { priority: 1, category: 'shot', cooldown: 0.07, steps: [s('sfx_zap', 84, 0, 0.05, 0.8)] },
  shot_spread: {
    priority: 1,
    category: 'shot',
    cooldown: 0.09,
    steps: [s('sfx_spread', 88, 0, 0.05, 0.9), s('sfx_spread', 95, 0.012, 0.04, 0.45)],
  },
  shot_flame: { priority: 1, category: 'shot', cooldown: 0.14, steps: [s('psg_flame', 60, 0, 0.12, 0.8)] },
  shot_beam: { priority: 1, category: 'shot', cooldown: 0.12, steps: [s('sfx_beam', 81, 0, 0.1, 0.9)] },
  weapon_swap: { priority: 5, category: 'system', steps: [s('sfx_blip', 79, 0, 0.04), s('sfx_blip', 86, 0.05, 0.06)] },
  avionics: {
    priority: 6,
    category: 'system',
    steps: [s('sfx_sweep_up', 72, 0, 0.25), s('sfx_bell', 91, 0.12, 0.2, 0.6)],
  },

  // --- Bombs & survival (priority 10 = never stolen) ---
  bomb_launch: {
    priority: 10,
    category: 'alert',
    duck: { db: -5, hold: 1.4 },
    steps: [s('psg_whoosh', 60, 0, 0.35), s('sfx_sweep_up', 48, 0, 0.3, 0.8)],
  },
  bomb_detonate: {
    priority: 10,
    category: 'explosion',
    steps: [s('sfx_boom', 33, 0, 0.5), s('psg_explode_big', 60, 0, 0.6), s('sfx_boom', 40, 0.12, 0.3, 0.7)],
  },
  deathbomb_save: {
    priority: 10,
    category: 'alert',
    steps: [s('sfx_bell', 88, 0, 0.12), s('sfx_bell', 95, 0.06, 0.12), s('sfx_bell', 100, 0.12, 0.3)],
  },
  /** Unmistakable dissonant tritone alarm (A5 + D#6, twice, then falling G#5 + D6) over a glass crash. */
  shield_shatter: {
    priority: 10,
    category: 'alert',
    duck: { db: -4, hold: 0.6 },
    steps: [
      s('psg_glass_crash', 60, 0, 0.15),
      s('sfx_alarm', 81, 0, 0.08, 1, -0.2),
      s('sfx_alarm', 87, 0, 0.08, 0.9, 0.2),
      s('sfx_alarm', 81, 0.1, 0.08, 1, -0.2),
      s('sfx_alarm', 87, 0.1, 0.08, 0.9, 0.2),
      s('sfx_alarm', 80, 0.2, 0.18, 1, -0.2),
      s('sfx_alarm', 86, 0.2, 0.18, 0.9, 0.2),
    ],
  },
  /** Sparkling major-9th arpeggio: C6 E6 G6 B6 D7. */
  shield_ready: {
    priority: 8,
    category: 'alert',
    steps: [
      s('sfx_bell', 84, 0, 0.1, 0.7),
      s('sfx_bell', 88, 0.045, 0.1, 0.75),
      s('sfx_bell', 91, 0.09, 0.1, 0.8),
      s('sfx_bell', 95, 0.135, 0.1, 0.85),
      s('sfx_bell', 98, 0.18, 0.3, 0.95),
    ],
  },
  player_death: {
    priority: 9,
    category: 'alert',
    steps: [s('sfx_boom', 31, 0, 0.6), s('psg_explode_big', 60, 0, 0.8), s('sfx_fall', 76, 0.05, 0.6, 0.8)],
  },
  player_respawn: {
    priority: 6,
    category: 'system',
    steps: [
      s('sfx_sweep_up', 60, 0, 0.3, 0.7),
      s('sfx_blip', 72, 0.15, 0.05, 0.7),
      s('sfx_blip', 76, 0.21, 0.05, 0.75),
      s('sfx_blip', 79, 0.27, 0.05, 0.8),
      s('sfx_blip', 84, 0.33, 0.15, 0.9),
    ],
  },
  beacon_spawn: {
    priority: 6,
    category: 'alert',
    steps: [s('psg_metal', 84, 0, 0.08), s('psg_metal', 84, 0.16, 0.08), s('psg_metal', 91, 0.32, 0.12)],
  },
  beacon_touch: {
    priority: 7,
    category: 'alert',
    steps: [
      s('sfx_bell', 79, 0, 0.06),
      s('sfx_bell', 84, 0.05, 0.06),
      s('sfx_bell', 88, 0.1, 0.06),
      s('sfx_bell', 91, 0.15, 0.25),
    ],
  },

  // --- Combat feedback ---
  /** Glassy 18 ms tick. */
  graze: { priority: 1, category: 'graze', cooldown: 0.05, steps: [s('sfx_glass', 96, 0, 0.018, 0.9)] },
  hit_armored: { priority: 2, category: 'hit', cooldown: 0.045, steps: [s('sfx_ping', 79, 0, 0.05)] },
  hit_core: { priority: 2, category: 'hit', cooldown: 0.04, steps: [s('sfx_crunch', 52, 0, 0.05)] },
  explode_small: {
    priority: 3,
    category: 'explosion',
    steps: [s('psg_explode_small', 60, 0, 0.2), s('sfx_crunch', 45, 0, 0.08, 0.7)],
  },
  explode_medium: {
    priority: 4,
    category: 'explosion',
    steps: [s('psg_explode', 60, 0, 0.35), s('sfx_boom', 40, 0, 0.2, 0.7)],
  },
  explode_large: {
    priority: 5,
    category: 'explosion',
    steps: [s('psg_explode_big', 60, 0, 0.5), s('sfx_boom', 33, 0, 0.35), s('sfx_boom', 38, 0.15, 0.25, 0.6)],
  },

  // --- Boss ---
  /** Two-tone industrial klaxon (E5 ↔ Bb4 tritone), three cycles. */
  boss_warning: {
    priority: 9,
    category: 'alert',
    steps: [
      s('sfx_alarm', 76, 0, 0.22, 0.85),
      s('sfx_alarm', 70, 0.25, 0.22, 0.85),
      s('sfx_alarm', 76, 0.5, 0.22, 0.85),
      s('sfx_alarm', 70, 0.75, 0.22, 0.85),
      s('sfx_alarm', 76, 1.0, 0.22, 0.85),
      s('sfx_alarm', 70, 1.25, 0.4, 0.85),
    ],
  },
  boss_spawn: { priority: 7, category: 'alert', steps: [s('sfx_boom', 28, 0, 0.8, 0.8), s('psg_whoosh', 60, 0, 0.6, 0.6)] },
  boss_hardpoint: {
    priority: 8,
    category: 'explosion',
    steps: [
      s('psg_explode_big', 60, 0, 0.5),
      s('sfx_boom', 36, 0, 0.4),
      s('psg_metal', 72, 0.05, 0.1, 0.8),
      s('sfx_crunch', 48, 0.08, 0.08),
    ],
  },
  boss_armor_break: {
    priority: 8,
    category: 'alert',
    steps: [
      s('psg_glass_crash', 60, 0, 0.3),
      s('sfx_ping', 84, 0, 0.2),
      s('psg_metal', 88, 0, 0.1),
      s('psg_metal', 82, 0.07, 0.12),
      s('sfx_ping', 77, 0.08, 0.25),
    ],
  },
  boss_defeat_chain: { priority: 10, category: 'explosion', duck: { db: -6, hold: 2.6 }, steps: bossChain() },

  // --- Pickups & rewards ---
  /** Ascending `P` triad: D6 F#6 A6 → D7. */
  pickup_power: {
    priority: 5,
    category: 'pickup',
    steps: [
      s('sfx_blip', 86, 0, 0.05),
      s('sfx_blip', 90, 0.05, 0.05),
      s('sfx_blip', 93, 0.1, 0.05),
      s('sfx_blip', 98, 0.15, 0.12),
    ],
  },
  pickup_bomb: {
    priority: 5,
    category: 'pickup',
    steps: [s('sfx_blip', 74, 0, 0.05), s('sfx_blip', 79, 0.05, 0.05), s('sfx_blip', 86, 0.1, 0.1)],
  },
  pickup_shield: { priority: 5, category: 'pickup', steps: [s('sfx_bell', 84, 0, 0.08), s('sfx_bell', 91, 0.06, 0.2)] },
  pickup_generic: { priority: 4, category: 'pickup', steps: [s('sfx_blip', 88, 0, 0.06)] },
  /** Medal bells — transposed upward with the chain index by the router. */
  medal_chain: { priority: 4, category: 'pickup', steps: [s('sfx_bell', 84, 0, 0.06), s('sfx_bell', 91, 0.04, 0.12, 0.8)] },
  medal_missed: { priority: 4, category: 'pickup', steps: [s('sfx_ping', 67, 0, 0.1), s('sfx_ping', 61, 0.09, 0.2)] },
  extend: {
    priority: 8,
    category: 'alert',
    steps: [
      s('sfx_blip', 74, 0, 0.06),
      s('sfx_blip', 78, 0.08, 0.06),
      s('sfx_blip', 81, 0.16, 0.06),
      s('sfx_blip', 86, 0.24, 0.4),
      s('sfx_bell', 98, 0.24, 0.4, 0.7),
    ],
  },
  retrofit_open: {
    priority: 6,
    category: 'system',
    steps: [
      s('sfx_bell', 81, 0, 0.08, 0.7),
      s('sfx_bell', 85, 0.06, 0.08, 0.7),
      s('sfx_bell', 88, 0.12, 0.08, 0.75),
      s('sfx_bell', 93, 0.18, 0.3, 0.8),
    ],
  },
  retrofit_select: { priority: 6, category: 'system', steps: [s('sfx_blip', 86, 0, 0.06), s('sfx_bell', 93, 0.06, 0.25)] },
  /** D minor → D major victory resolution. */
  sector_clear: {
    priority: 8,
    category: 'alert',
    steps: [
      s('sfx_blip', 74, 0, 0.1),
      s('sfx_blip', 77, 0.12, 0.1),
      s('sfx_blip', 81, 0.24, 0.1),
      s('sfx_blip', 78, 0.36, 0.1),
      s('sfx_blip', 86, 0.48, 0.5),
      s('sfx_bell', 90, 0.48, 0.6, 0.7),
    ],
  },

  // --- UI ---
  ui_nav: { priority: 5, category: 'ui', cooldown: 0.03, steps: [s('psg_square', 81, 0, 0.03, 0.8)] },
  ui_confirm: { priority: 5, category: 'ui', steps: [s('psg_square', 81, 0, 0.04), s('psg_square', 88, 0.05, 0.08)] },
  ui_cancel: { priority: 5, category: 'ui', steps: [s('psg_square', 81, 0, 0.04), s('psg_square', 74, 0.05, 0.08)] },
  ui_error: { priority: 5, category: 'ui', steps: [s('sfx_alarm', 46, 0, 0.14, 0.7), s('sfx_alarm', 52, 0, 0.14, 0.6)] },
};

function buildBank(): Readonly<Record<SfxId, SfxDef>> {
  const out = {} as Record<SfxId, SfxDef>;
  for (const id of Object.keys(SPECS) as SfxId[]) {
    const spec = SPECS[id];
    const base = { id, priority: spec.priority, category: spec.category, cooldown: spec.cooldown ?? 0, steps: spec.steps };
    out[id] = spec.duck ? { ...base, duck: spec.duck } : base;
  }
  return Object.freeze(out);
}

/** All SFX definitions keyed by id (shared by worklet + router + tests). */
export const SFX_BANK: Readonly<Record<SfxId, SfxDef>> = buildBank();

/** Approximate audible length of an SFX (key-on span + release tail), seconds. */
export function sfxDuration(def: SfxDef): number {
  let end = 0;
  for (const st of def.steps) end = Math.max(end, st.at + st.dur);
  return end + 0.15;
}

/** Major-pentatonic climb for medal chains (caps at two octaves). */
const MEDAL_LADDER: readonly number[] = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

export function medalChainPitch(chain: number): number {
  const i = Math.max(0, Math.min(MEDAL_LADDER.length - 1, Math.floor(chain)));
  return MEDAL_LADDER[i] ?? 0;
}

export interface SfxResolve {
  readonly id: SfxId;
  readonly pitch: number;
  readonly gain: number;
}

/** Map one audio event to an SFX (or null when the event is silent). */
export function sfxForEvent(e: AudioSimEvent): SfxResolve | null {
  switch (e.type) {
    case 'player_shot_fired': {
      const w = e.weapon ?? '';
      const id: SfxId = w.includes('spread')
        ? 'shot_spread'
        : w.includes('flame')
          ? 'shot_flame'
          : w.includes('beam')
            ? 'shot_beam'
            : 'shot_shark';
      return { id, pitch: e.pilot === 1 ? 2 : 0, gain: 1 };
    }
    case 'weapon_swapped':
      return { id: 'weapon_swap', pitch: 0, gain: 1 };
    case 'avionics_activated':
      return { id: 'avionics', pitch: 0, gain: 1 };
    case 'bomb_launched':
      return { id: 'bomb_launch', pitch: 0, gain: 1 };
    case 'bomb_detonated':
      return { id: 'bomb_detonate', pitch: 0, gain: 1 };
    case 'deathbomb_save':
      return { id: 'deathbomb_save', pitch: 0, gain: 1 };
    case 'shield_shatter':
      return { id: 'shield_shatter', pitch: 0, gain: 1 };
    case 'shield_ready':
      return { id: 'shield_ready', pitch: 0, gain: 1 };
    case 'player_death':
      return { id: 'player_death', pitch: 0, gain: 1 };
    case 'player_respawn':
      return { id: 'player_respawn', pitch: 0, gain: 1 };
    case 'rescue_beacon_spawned':
      return { id: 'beacon_spawn', pitch: 0, gain: 1 };
    case 'rescue_beacon_touched':
      return { id: 'beacon_touch', pitch: 0, gain: 1 };
    case 'graze':
      return { id: 'graze', pitch: 0, gain: 1 };
    case 'enemy_hit':
      return { id: e.armored ? 'hit_armored' : 'hit_core', pitch: 0, gain: 1 };
    case 'enemy_destroyed':
      return {
        id: e.size === 'large' ? 'explode_large' : e.size === 'medium' ? 'explode_medium' : 'explode_small',
        pitch: 0,
        gain: 1,
      };
    case 'boss_warning':
      return { id: 'boss_warning', pitch: 0, gain: 1 };
    case 'boss_spawned':
      return { id: 'boss_spawn', pitch: 0, gain: 1 };
    case 'boss_hardpoint_destroyed':
      return { id: 'boss_hardpoint', pitch: 0, gain: 1 };
    case 'boss_armor_broken':
      return { id: 'boss_armor_break', pitch: 0, gain: 1 };
    case 'boss_defeated':
      return { id: 'boss_defeat_chain', pitch: 0, gain: 1 };
    case 'pickup_collected': {
      switch (e.kind) {
        case 'power':
          return { id: 'pickup_power', pitch: 0, gain: 1 };
        case 'medal':
          return { id: 'medal_chain', pitch: medalChainPitch(e.chain ?? 0), gain: 1 };
        case 'bomb':
          return { id: 'pickup_bomb', pitch: 0, gain: 1 };
        case 'shield':
          return { id: 'pickup_shield', pitch: 0, gain: 1 };
        default:
          return { id: 'pickup_generic', pitch: 0, gain: 1 };
      }
    }
    case 'medal_missed':
      return { id: 'medal_missed', pitch: 0, gain: 1 };
    case 'extend_awarded':
      return { id: 'extend', pitch: 0, gain: 1 };
    case 'retrofit_offer_opened':
      return { id: 'retrofit_open', pitch: 0, gain: 1 };
    case 'retrofit_selected':
      return { id: 'retrofit_select', pitch: 0, gain: 1 };
    case 'sector_cleared':
      return { id: 'sector_clear', pitch: 0, gain: 1 };
    case 'ui_nav':
    case 'ui_confirm':
    case 'ui_cancel':
    case 'ui_error':
      return { id: e.type, pitch: 0, gain: 1 };
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

export const GRAZE_COOLDOWN_S = 0.05;
export const MAX_OVERLAPPING_EXPLOSIONS = 3;
/** Explosions at or above this priority (bombs, boss) bypass the overlap cap. */
const EXPLOSION_CAP_EXEMPT_PRIORITY = 8;

export interface SfxTrigger {
  readonly sfx: SfxId;
  readonly gain: number;
  readonly pitch: number;
  readonly pan: number;
  readonly priority: number;
}

export interface SfxRouteResult {
  readonly triggers: SfxTrigger[];
  readonly ducks: DuckSpec[];
}

export class SfxRouter {
  private readonly bank: Readonly<Record<SfxId, SfxDef>>;
  private readonly lastFired = new Map<string, number>();
  private lastGraze = -Infinity;
  private readonly explosionEnds: number[] = [];
  private readonly result: SfxRouteResult = { triggers: [], ducks: [] };

  constructor(bank: Readonly<Record<SfxId, SfxDef>> = SFX_BANK) {
    this.bank = bank;
  }

  /** Number of capped explosions still sounding at `now`. */
  activeExplosions(now: number): number {
    this.pruneExplosions(now);
    return this.explosionEnds.length;
  }

  reset(): void {
    this.lastFired.clear();
    this.lastGraze = -Infinity;
    this.explosionEnds.length = 0;
  }

  /**
   * Route one tick's events at AudioContext time `now` (seconds).
   * The returned object is reused between calls — consume it before the next call.
   */
  route(events: readonly AudioSimEvent[], now: number): SfxRouteResult {
    const res = this.result;
    res.triggers.length = 0;
    res.ducks.length = 0;
    this.pruneExplosions(now);
    for (const e of events) {
      const r = sfxForEvent(e);
      if (!r) continue;
      const def = this.bank[r.id];
      if (!def || !this.admit(def, e, now)) continue;
      res.triggers.push({
        sfx: def.id,
        gain: r.gain,
        pitch: r.pitch,
        pan: e.pan !== undefined ? Math.max(-1, Math.min(1, e.pan)) : 0,
        priority: def.priority,
      });
      if (def.duck) res.ducks.push(def.duck);
    }
    return res;
  }

  private admit(def: SfxDef, e: AudioSimEvent, now: number): boolean {
    if (def.category === 'graze') {
      // Global (not per-pilot) cap: max one graze tick per 50 ms.
      if (now - this.lastGraze < GRAZE_COOLDOWN_S - 1e-9) return false;
      this.lastGraze = now;
      return true;
    }
    if (def.category === 'explosion' && def.priority < EXPLOSION_CAP_EXEMPT_PRIORITY) {
      if (this.explosionEnds.length >= MAX_OVERLAPPING_EXPLOSIONS) return false;
      this.explosionEnds.push(now + sfxDuration(def));
      return true;
    }
    if (def.cooldown > 0) {
      const key = `${def.id}:${e.pilot ?? 0}`;
      const last = this.lastFired.get(key);
      if (last !== undefined && now - last < def.cooldown - 1e-9) return false;
      this.lastFired.set(key, now);
    }
    return true;
  }

  private pruneExplosions(now: number): void {
    const ends = this.explosionEnds;
    let w = 0;
    for (let r = 0; r < ends.length; r++) {
      const t = ends[r] as number;
      if (t > now) ends[w++] = t;
    }
    ends.length = w;
  }
}
