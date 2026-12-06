/**
 * SFX bank + `SfxRouter`: maps `AudioSimEvent[]` to synth triggers with per-category
 * rate limits (graze ≤ 1 / 50 ms, ≤ 3 overlapping explosions), per-SFX cooldowns and
 * music-duck requests (−3 dB Level Up, −4 dB Shatter, −5 dB Bomb, −6 dB Boss Defeat).
 *
 * v0.2 escalation: tier-scaled shots (`shot_*_hi` at Lv 3–4, ≤ +2 dB), power sub-step
 * pickups climbing `+0 / +4 / +7` semitones, `weapon_level_up` FM fanfare (D5→F#5→A5→D6,
 * higher for Lv 3, +1 octave + crash for MAX POWER), subtle `weapon_level_down` tick and
 * a Lv 4 kill crunch accent.
 *
 * Pure TypeScript (no DOM) so it is shared with the worklet and headless tests.
 */
import type { AudioSimEvent, DuckSpec, SfxCategory, SfxDef, SfxId, SfxStep } from './types';

/** Backwards-compatible alias — all SFX ids are now unified in canonical `SfxId`. */
export type SfxIdV2 = SfxId;
/** Backwards-compatible alias — all SFX bank keys are canonical `SfxId`. */
export type SfxBankId = SfxId;

/** Canonical playfield width in Q24.8 fixed-point (`270 px × 256`), duplicated locally to stay `AUDIO_WORKLET_PURE`. */
export const AUDIO_PLAYFIELD_W_FX = 69_120;
/** Maximum positional stereo pan derived from `SimEvent.xFx` (±0.45). */
export const MAX_EVENT_PAN = 0.45;

/**
 * Derive stereo pan in `[-0.45, +0.45]` from a Q24.8 `xFx` coordinate.
 * Strictly returns `0` (center) when `xFx <= 0` or missing so non-positional
 * events (e.g. boss alarms with default `xFx = 0`) never pan hard-left.
 */
export function panFromXFx(xFx: number | undefined): number {
  if (xFx === undefined || !Number.isFinite(xFx) || xFx <= 0) return 0;
  const norm = (xFx / AUDIO_PLAYFIELD_W_FX) * 2 - 1;
  return Math.max(-MAX_EVENT_PAN, Math.min(MAX_EVENT_PAN, norm * MAX_EVENT_PAN));
}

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

/** Shot SFX retrigger windows matched to the v0.2 cadences (Beam 20/s, Shark Fire 12/s). */
export const BEAM_SHOT_COOLDOWN_S = 0.08;
export const FLAME_SHOT_COOLDOWN_S = 0.065;
/**
 * Level-up fanfare dedupe window (seconds). Unlike the per-pilot shot cooldowns this one is
 * GLOBAL (per sound): when both Local 2P pilots level up on the same `P` icon, ONE clean
 * fanfare plays instead of two identical overlapping copies.
 */
export const LEVEL_UP_COOLDOWN_S = 0.15;
/** SFX whose cooldown is shared by both pilots (keyed per sound, not per pilot). */
export const GLOBAL_COOLDOWN_SFX: ReadonlySet<SfxId> = new Set<SfxId>(['weapon_level_up', 'weapon_level_max']);
/** Level-up fanfare: brief −3 dB music duck for 0.45 s. */
export const LEVEL_UP_DUCK: DuckSpec = { db: -3, hold: 0.45 };

const SPECS: Readonly<Record<SfxId, SfxSpec>> = {
  // --- Player weapons (low priority, rate-limited for low fatigue) ---
  shot_shark: { priority: 1, category: 'shot', cooldown: 0.07, steps: [s('sfx_zap', 84, 0, 0.05, 0.8)] },
  shot_spread: {
    priority: 1,
    category: 'shot',
    cooldown: 0.09,
    steps: [s('sfx_spread', 88, 0, 0.05, 0.9), s('sfx_spread', 95, 0.012, 0.04, 0.45)],
  },
  shot_flame: { priority: 1, category: 'shot', cooldown: FLAME_SHOT_COOLDOWN_S, steps: [s('psg_flame', 60, 0, 0.06, 0.8)] },
  shot_beam: { priority: 1, category: 'shot', cooldown: BEAM_SHOT_COOLDOWN_S, steps: [s('sfx_beam', 81, 0, 0.07, 0.9)] },
  // Lv 3–4: same voice + a sub-octave / low layer for harmonic weight (gain capped by the router).
  shot_spread_hi: {
    priority: 1,
    category: 'shot',
    cooldown: 0.09,
    steps: [s('sfx_spread', 88, 0, 0.05, 0.9), s('sfx_spread', 95, 0.012, 0.04, 0.45), s('sfx_spread', 76, 0, 0.06, 0.45)],
  },
  shot_flame_hi: {
    priority: 1,
    category: 'shot',
    cooldown: FLAME_SHOT_COOLDOWN_S,
    steps: [s('psg_flame', 60, 0, 0.06, 0.8), s('psg_flame_low', 48, 0, 0.07, 0.6)],
  },
  shot_beam_hi: {
    priority: 1,
    category: 'shot',
    cooldown: BEAM_SHOT_COOLDOWN_S,
    steps: [s('sfx_beam', 81, 0, 0.07, 0.9), s('sfx_beam', 69, 0, 0.07, 0.45)],
  },
  wingman_shot: {
    priority: 2,
    category: 'shot',
    cooldown: 0.09,
    steps: [s('sfx_zap', 91, 0, 0.04, 0.65)],
  },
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
  /** Lv 4 kill accent: meaty low crunch layered under the explosion. */
  kill_crunch: {
    priority: 3,
    category: 'hit',
    cooldown: 0.06,
    steps: [s('sfx_crunch', 43, 0, 0.06, 0.9), s('sfx_brass_stab', 38, 0, 0.05, 0.35)],
  },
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

  // --- Evolution procs (globally capped at 2 / 100 ms sliding window) ---
  proc_arc_chain: {
    priority: 3,
    category: 'proc',
    steps: [s('sfx_glass', 91, 0, 0.035, 0.75), s('sfx_zap', 86, 0.015, 0.04, 0.6)],
  },
  proc_napalm_ignite: {
    priority: 3,
    category: 'proc',
    steps: [s('psg_flame_low', 48, 0, 0.09, 0.85), s('sfx_crunch', 45, 0, 0.05, 0.5)],
  },
  proc_flak_burst: {
    priority: 3,
    category: 'proc',
    steps: [s('psg_explode_small', 60, 0, 0.08, 0.7), s('sfx_crunch', 55, 0, 0.04, 0.6)],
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
  boss_phase_shift: {
    priority: 8,
    category: 'alert',
    steps: [
      s('sfx_sweep_up', 55, 0, 0.25, 0.85),
      s('sfx_brass_stab', 67, 0.12, 0.22, 0.9),
      s('sfx_brass_stab', 74, 0.16, 0.28, 0.95),
    ],
  },
  boss_attack_cue: {
    priority: 7,
    category: 'alert',
    cooldown: 0.15,
    steps: [s('sfx_ping', 84, 0, 0.07, 0.8), s('sfx_alarm', 79, 0.06, 0.1, 0.75)],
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
  /** MAX surplus `P`: the power triad crowned with a bell shimmer. */
  pickup_power_surplus: {
    priority: 5,
    category: 'pickup',
    steps: [
      s('sfx_blip', 86, 0, 0.05),
      s('sfx_blip', 90, 0.05, 0.05),
      s('sfx_blip', 93, 0.1, 0.05),
      s('sfx_blip', 98, 0.15, 0.12),
      s('sfx_bell', 98, 0.15, 0.25, 0.7),
      s('sfx_bell', 105, 0.21, 0.35, 0.6),
    ],
  },
  /** Rising FM sweep + bright brass/bell power-chord arpeggio: D5 → F#5 → A5 → D6. */
  weapon_level_up: {
    priority: 9,
    category: 'alert',
    cooldown: LEVEL_UP_COOLDOWN_S,
    duck: LEVEL_UP_DUCK,
    steps: [
      s('sfx_sweep_up', 62, 0, 0.2, 0.7),
      s('sfx_brass_stab', 74, 0.08, 0.07, 0.85, -0.15),
      s('sfx_brass_stab', 78, 0.14, 0.07, 0.88, 0.15),
      s('sfx_brass_stab', 81, 0.2, 0.07, 0.92, -0.1),
      s('sfx_brass_stab', 86, 0.26, 0.28, 1),
      s('sfx_bell', 98, 0.26, 0.3, 0.65),
    ],
  },
  /** MAX POWER!: the same fanfare +1 octave, with a PSG crash shimmer. */
  weapon_level_max: {
    priority: 9,
    category: 'alert',
    cooldown: LEVEL_UP_COOLDOWN_S,
    duck: LEVEL_UP_DUCK,
    steps: [
      s('sfx_sweep_up', 74, 0, 0.2, 0.75),
      s('sfx_brass_stab', 86, 0.08, 0.07, 0.85, -0.15),
      s('sfx_brass_stab', 90, 0.14, 0.07, 0.88, 0.15),
      s('sfx_brass_stab', 93, 0.2, 0.07, 0.92, -0.1),
      s('sfx_brass_stab', 98, 0.26, 0.34, 1),
      s('sfx_brass_stab', 74, 0.26, 0.34, 0.7),
      s('sfx_bell', 110, 0.26, 0.4, 0.6),
      s('psg_crash', 60, 0.26, 0.6, 0.55),
    ],
  },
  /** Brief, subtle downward pitch tick (power lost on death). */
  weapon_level_down: {
    priority: 4,
    category: 'system',
    steps: [s('sfx_blip', 74, 0, 0.04, 0.55), s('sfx_blip', 67, 0.05, 0.08, 0.45)],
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
  ui_craft: {
    priority: 5,
    category: 'ui',
    steps: [s('psg_metal', 76, 0, 0.06, 0.8), s('sfx_bell', 88, 0.05, 0.18, 0.75)],
  },
  ui_blueprint_unlock: {
    priority: 6,
    category: 'ui',
    steps: [
      s('sfx_bell', 81, 0, 0.08, 0.75),
      s('sfx_bell', 85, 0.06, 0.08, 0.8),
      s('sfx_bell', 93, 0.12, 0.26, 0.9),
    ],
  },
  ui_rank_up: {
    priority: 6,
    category: 'ui',
    steps: [
      s('sfx_brass_stab', 74, 0, 0.08, 0.8),
      s('sfx_brass_stab', 78, 0.07, 0.08, 0.85),
      s('sfx_brass_stab', 86, 0.14, 0.28, 0.95),
      s('sfx_bell', 98, 0.14, 0.3, 0.7),
    ],
  },
  ui_threat_select: {
    priority: 5,
    category: 'ui',
    steps: [s('sfx_brass_stab', 52, 0, 0.1, 0.8), s('sfx_brass_stab', 58, 0.07, 0.14, 0.85)],
  },
  ui_contract_complete: {
    priority: 6,
    category: 'ui',
    steps: [
      s('sfx_blip', 81, 0, 0.06, 0.8),
      s('sfx_blip', 88, 0.06, 0.06, 0.85),
      s('sfx_bell', 93, 0.12, 0.28, 0.9),
    ],
  },
};

/** Bank entry alias (canonical `SfxDef`). */
export type SfxBankDef = SfxDef;

function buildBank(): Readonly<Record<SfxId, SfxDef>> {
  const out = {} as Record<SfxId, SfxDef>;
  for (const id of Object.keys(SPECS) as SfxId[]) {
    const spec = SPECS[id];
    const base: SfxDef = { id, priority: spec.priority, category: spec.category, cooldown: spec.cooldown ?? 0, steps: spec.steps };
    out[id] = spec.duck ? { ...base, duck: spec.duck } : base;
  }
  return Object.freeze(out);
}

/** All SFX definitions keyed by canonical `SfxId` (shared by worklet + router + tests). */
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

/** `power_pickup` sub-step pitch ladder by `chain` (pProgress): +0 / +4 / +7 semitones. */
export const POWER_STEP_PITCH: readonly [number, number, number] = [0, 4, 7];
/** Lv 3 fanfare is transposed up a 4th. */
export const LEVEL_UP_LV3_PITCH = 5;
/** Maximum tier boost on shot SFX (ear-fatigue guard). */
export const MAX_SHOT_BOOST_DB = 2;
/** Shot gain by weapon level (Lv 1–2 unity, Lv 3 +1 dB, Lv 4 +2 dB). */
export function shotTierGain(level: number): number {
  const db = level >= 4 ? MAX_SHOT_BOOST_DB : level === 3 ? 1 : 0;
  return Math.pow(10, db / 20);
}
/** Subtle hit gain by weapon tier (`enemy_hit.chain`): +6% per tier above Lv 1 (≤ +1.4 dB). */
export function hitTierGain(chain: number | undefined): number {
  const tier = Math.max(1, Math.min(4, Math.floor(chain ?? 1) || 1));
  return 1 + 0.06 * (tier - 1);
}

/** Map one audio event to an SFX (or null when the event is silent). */
export function sfxForEvent(e: AudioSimEvent): SfxResolve | null {
  switch (e.type) {
    case 'player_shot_fired': {
      const w = e.weapon ?? '';
      const level = e.value ?? 0;
      const hi = level >= 3;
      const id: SfxId = w.includes('spread')
        ? hi
          ? 'shot_spread_hi'
          : 'shot_spread'
        : w.includes('flame')
          ? hi
            ? 'shot_flame_hi'
            : 'shot_flame'
          : w.includes('beam')
            ? hi
              ? 'shot_beam_hi'
              : 'shot_beam'
            : 'shot_shark';
      return { id, pitch: e.pilot === 1 ? 2 : 0, gain: shotTierGain(level) };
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
      return { id: e.armored ? 'hit_armored' : 'hit_core', pitch: 0, gain: hitTierGain(e.chain) };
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
          // v0.2: every physical `P` also raises `power_pickup` or `weapon_level_up` — never double-trigger.
          return null;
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
    case 'power_pickup': {
      if (e.kind === 'surplus') return { id: 'pickup_power_surplus', pitch: 0, gain: 1 };
      const step = Math.max(0, Math.min(POWER_STEP_PITCH.length - 1, Math.floor(e.chain ?? 0)));
      return { id: 'pickup_power', pitch: POWER_STEP_PITCH[step] ?? 0, gain: 1 };
    }
    case 'weapon_level_up': {
      const level = e.value ?? 0;
      if (e.kind === 'max' || level >= 4) return { id: 'weapon_level_max', pitch: 0, gain: 1 };
      return { id: 'weapon_level_up', pitch: level >= 3 ? LEVEL_UP_LV3_PITCH : 0, gain: 1 };
    }
    case 'weapon_level_down':
      return { id: 'weapon_level_down', pitch: 0, gain: 1 };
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
    case 'evolution_proc': {
      const k = e.kind ?? '';
      if (k.includes('arc')) return { id: 'proc_arc_chain', pitch: 0, gain: 1 };
      if (k.includes('napalm')) return { id: 'proc_napalm_ignite', pitch: 0, gain: 1 };
      return { id: 'proc_flak_burst', pitch: 0, gain: 1 };
    }
    case 'wingman_fired':
      return { id: 'wingman_shot', pitch: e.pilot === 1 ? 2 : 0, gain: 0.8 };
    case 'boss_phase_shift':
      return { id: 'boss_phase_shift', pitch: 0, gain: 1 };
    case 'boss_attack_cue':
      return { id: 'boss_attack_cue', pitch: 0, gain: 1 };
    case 'ui_nav':
    case 'ui_confirm':
    case 'ui_cancel':
    case 'ui_error':
    case 'ui_craft':
    case 'ui_blueprint_unlock':
    case 'ui_rank_up':
    case 'ui_threat_select':
    case 'ui_contract_complete':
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
/** Global sliding window cap across all `'proc'` category SFX (`proc_arc_chain`, `proc_napalm_ignite`, `proc_flak_burst`). */
export const MAX_PROCS_PER_WINDOW = 2;
export const PROC_WINDOW_S = 0.1;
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

/** Lv 4 kills add the `kill_crunch` accent (tier from `enemy_destroyed.chain` or this tick's hits). */
export const KILL_CRUNCH_MIN_TIER = 4;

export class SfxRouter {
  private readonly bank: Readonly<Record<SfxId, SfxDef>>;
  private readonly lastFired = new Map<string, number>();
  private lastGraze = -Infinity;
  private readonly explosionEnds: number[] = [];
  private readonly procTimes: number[] = [];
  private readonly result: SfxRouteResult = { triggers: [], ducks: [] };

  constructor(bank: Readonly<Record<SfxId, SfxDef>> = SFX_BANK) {
    this.bank = bank;
  }

  /** Number of capped explosions still sounding at `now`. */
  activeExplosions(now: number): number {
    this.pruneExplosions(now);
    return this.explosionEnds.length;
  }

  /** Number of `'proc'` triggers inside the current 100 ms sliding window at `now`. */
  activeProcs(now: number): number {
    this.pruneProcs(now);
    return this.procTimes.length;
  }

  reset(): void {
    this.lastFired.clear();
    this.lastGraze = -Infinity;
    this.explosionEnds.length = 0;
    this.procTimes.length = 0;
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
    this.pruneProcs(now);
    let hitTier = 0;
    for (const e of events) {
      if (e.type === 'enemy_hit') hitTier = Math.max(hitTier, e.chain ?? 0);
      const r = sfxForEvent(e);
      if (!r) continue;
      const admitted = this.push(r.id, r.gain, r.pitch, e, now);
      if (admitted && e.type === 'enemy_destroyed' && Math.max(e.chain ?? 0, hitTier) >= KILL_CRUNCH_MIN_TIER) {
        this.push('kill_crunch', 1, 0, e, now);
      }
    }
    return res;
  }

  private push(id: SfxId, gain: number, pitch: number, e: AudioSimEvent, now: number): boolean {
    const def = this.bank[id];
    if (!def || !this.admit(id, def, e, now)) return false;
    const res = this.result;
    const hasCenteredStep = def.steps.some((st) => st.pan === 0);
    const pan =
      e.pan !== undefined
        ? Math.max(-1, Math.min(1, e.pan))
        : hasCenteredStep
          ? panFromXFx(e.xFx)
          : 0;
    res.triggers.push({
      sfx: id,
      gain,
      pitch,
      pan,
      priority: def.priority,
    });
    if (def.duck) res.ducks.push(def.duck);
    return true;
  }

  private admit(id: SfxId, def: SfxDef, e: AudioSimEvent, now: number): boolean {
    if (def.category === 'graze') {
      // Global (not per-pilot) cap: max one graze tick per 50 ms.
      if (now - this.lastGraze < GRAZE_COOLDOWN_S - 1e-9) return false;
      this.lastGraze = now;
      return true;
    }
    if (def.category === 'proc') {
      // Global sliding window cap across all evolution procs: max 2 per 100 ms.
      this.pruneProcs(now);
      if (this.procTimes.length >= MAX_PROCS_PER_WINDOW) return false;
      this.procTimes.push(now);
      return true;
    }
    if (def.category === 'explosion' && def.priority < EXPLOSION_CAP_EXEMPT_PRIORITY) {
      if (this.explosionEnds.length >= MAX_OVERLAPPING_EXPLOSIONS) return false;
      this.explosionEnds.push(now + sfxDuration(def));
      return true;
    }
    if (def.cooldown > 0) {
      const key = GLOBAL_COOLDOWN_SFX.has(id) ? id : `${id}:${e.pilot ?? 0}`;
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

  private pruneProcs(now: number): void {
    const times = this.procTimes;
    let w = 0;
    for (let r = 0; r < times.length; r++) {
      const t = times[r] as number;
      if (now - t < PROC_WINDOW_S - 1e-9) times[w++] = t;
    }
    times.length = w;
  }
}
