/**
 * SFX bank + `SfxRouter`: maps `AudioSimEvent[]` to synth triggers with per-category
 * rate limits (graze ≤ 1 / 50 ms, ≤ 3 overlapping explosions), per-SFX cooldowns and
 * music-duck requests (−3 dB Level Up, −4 dB Shatter, −5 dB Bomb, −6 dB Boss Defeat).
 *
 * v0.5 escalation: smooth 6-tier shot/hit gain curves (≤ +2 dB), 3-band weapon shot timbres
 * (`_lo` Lv 1–2 / `_hi` Lv 3–4 / `_max` Lv 5–6; ≤ 3 active voices/shot), 1989 Fire Shark Flamer
 * (`shot_flamer*` replacing `shot_rail*`), 5-step pentatonic `P` pip ladder (`+0/+2/+4/+7/+9 st`)
 * with pre-level-up `sfx_bell` glint, 5-step ascending level-up fanfare ladder (`+0/+2/+5/+7/+12 st`),
 * Lv 6 sub-harmonic `kill_crunch_max`, `wildfire_arc` ember crackle, and 75 ms-throttled `aoe_pulse`.
 *
 * v1.0 full bank: 22 rich layered YM2612/PSG cues — six evolution procs (all `category: 'proc'`,
 * globally capped at 2 / 100 ms), per-pilot-cooldown wingmen at priority 1–2, Afterburner /
 * Drone Focus avionics, layered Score EMP / Napalm Barrage smart bombs, boss combat cues and
 * UI fanfares — routed by `SimEvent.kind`.
 *
 * Pure TypeScript (no DOM) so it is shared with the worklet and headless tests.
 */
import { finiteClamp } from './fmCore';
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

const BOSS_IMPACT: SfxSpec = {
  priority: 10, category: 'explosion', duck: { db: -6, hold: 2.6 },
  steps: [s('sfx_boom', 40, 0, 0.12, 0.5), s('psg_metal', 72, 0, 0.1)],
};

/** Four alternating blasts, leaving the deepest and loudest hit for the reactor. */
function bossBlast(k: number): SfxSpec {
  const pan = k % 2 === 0 ? -0.35 + k * 0.1 : 0.35 - k * 0.1;
  return {
    priority: 10, category: 'explosion',
    steps: [
      s('sfx_boom', 40 - k * 3, 0, 0.25 + k * 0.05, 0.5 + k * 0.08, pan),
      s(k < 3 ? 'psg_explode' : 'psg_explode_big', 60, 0, 0.3 + k * 0.08, 0.5 + k * 0.06, -pan),
    ],
  };
}

const WRECK_SFX = {
  boss_blast_1: bossBlast(1),
  boss_blast_2: bossBlast(2),
  boss_blast_3: bossBlast(3),
  boss_blast_4: bossBlast(4),
  boss_reactor: {
    priority: 10, category: 'explosion',
    // Release the noise attack before the clear card's first note, eight ticks later.
    steps: [s('sfx_boom', 24, 0, 1), s('psg_crash', 60, 0, 1.2), s('psg_explode_big', 60, 0, 0.1)],
  },
} satisfies Record<string, SfxSpec>;

// LivingWorld wreck ages and the second phase of the ArcadeBanners clear card.
const WRECK_BEATS = new Map<number, keyof typeof WRECK_SFX>([
  [12, 'boss_blast_1'], [28, 'boss_blast_2'], [44, 'boss_blast_3'], [56, 'boss_blast_4'], [68, 'boss_reactor'],
]);
const CLEAR_BANNER_AGE = 76;

/** Only isolated SFX previews run on the synth clock. Model eight frozen ticks at 60 Hz. */
function bossChainPreview(): SfxStep[] {
  const steps = [...BOSS_IMPACT.steps];
  for (const [age, id] of WRECK_BEATS) {
    for (const step of WRECK_SFX[id].steps) steps.push({ ...step, at: (8 + age) / 60 });
  }
  return steps;
}

/** Shot SFX retrigger windows matched to v0.5 cadences so sustained 2P release tails stay <= 6/25 voices. */
export const BEAM_SHOT_COOLDOWN_S = 0.095;
export const FLAME_SHOT_COOLDOWN_S = 0.095;
export const SEEKER_SHOT_COOLDOWN_S = 0.09;
export const FLAMER_SHOT_COOLDOWN_S = 0.09;
export const CHAKRAM_SHOT_COOLDOWN_S = 0.095;
/** Low-priority AoE Overhaul blast pop throttle window (75 ms). */
export const AOE_PULSE_COOLDOWN_S = 0.075;
/**
 * Level-up fanfare dedupe window (seconds). Unlike the per-pilot shot cooldowns this one is
 * GLOBAL (per sound): when both Local 2P pilots level up on the same `P` icon, ONE clean
 * fanfare plays instead of two identical overlapping copies.
 */
export const LEVEL_UP_COOLDOWN_S = 0.15;
/** SFX whose cooldown is shared by both pilots (keyed per sound, not per pilot). */
export const GLOBAL_COOLDOWN_SFX: ReadonlySet<SfxId> = new Set<SfxId>([
  'weapon_level_up',
  'weapon_level_up_hi',
  'weapon_level_max',
  'trophy_unlock',
  'trophy_trigger',
]);
/** Level-up fanfare: brief −3 dB music duck for 0.45 s. */
export const LEVEL_UP_DUCK: DuckSpec = { db: -3, hold: 0.45 };
/** Boss WARNING! klaxon duck: −6 dB for 1.5 s so the klaxon commands the mix during the 120t approach. */
export const BOSS_WARNING_DUCK: DuckSpec = { db: -6, hold: 1.5 };

const SPECS: Readonly<Record<SfxId, SfxSpec>> = {
  // --- Player weapons (low priority, rate-limited for low fatigue; <= 3 active voices/shot) ---
  shot_shark: { priority: 1, category: 'shot', cooldown: 0.07, steps: [s('sfx_zap', 84, 0, 0.05, 0.8)] },
  // Band 1 (_lo, Lv 1–2)
  shot_spread: {
    priority: 1,
    category: 'shot',
    cooldown: 0.09,
    steps: [s('sfx_spread', 88, 0, 0.05, 0.9), s('sfx_spread', 95, 0.012, 0.04, 0.45)],
  },
  /** HG-9 Iron Bastion Breach Flak Cannon (Lv 1–2, 5.0 Hz): deep breaching cannon thump + crisp metallic flak pop. */
  shot_flame: {
    priority: 1,
    category: 'shot',
    cooldown: FLAME_SHOT_COOLDOWN_S,
    steps: [s('kick_fm', 38, 0, 0.024, 0.16), s('sfx_flak_pop', 70, 0.004, 0.034, 0.64)],
  },
  shot_beam: { priority: 1, category: 'shot', cooldown: BEAM_SHOT_COOLDOWN_S, steps: [s('sfx_beam', 81, 0, 0.036)] },
  /** VX-5 Volt Wing-Pods (Lv 1–2): crisp twin-cannon FM pulse + snappy electric wing-pod PSG pulse. */
  shot_seeker: {
    priority: 1,
    category: 'shot',
    cooldown: SEEKER_SHOT_COOLDOWN_S,
    steps: [s('sfx_seeker', 84, 0, 0.045, 0.96), s('psg_wasp_pulse', 88, 0.005, 0.04, 0.64)],
  },
  /** 1989 Fire Shark Flamer (Lv 1–2): Alg 1 FB-7 furnace growl (F2) + 16-bit LFSR ember crackle. */
  shot_flamer: {
    priority: 1,
    category: 'shot',
    cooldown: FLAMER_SHOT_COOLDOWN_S,
    steps: [s('sfx_flamer_roar', 41, 0, 0.055, 0.85), s('psg_flamer_crackle', 60, 0.004, 0.045, 0.55)],
  },
  /** KX-6 Kinetic Chakram (Lv 1–2): metallic resonant disc-whir + crisp air-slice. */
  shot_chakram: {
    priority: 1,
    category: 'shot',
    cooldown: CHAKRAM_SHOT_COOLDOWN_S,
    steps: [s('sfx_chakram', 74, 0, 0.062, 0.92), s('psg_chakram_slice', 81, 0.004, 0.046, 0.58)],
  },
  // Band 2 (_mid / _hi, Lv 3–4): harmonic weight & staggered secondary layers (<= 3 voices/shot)
  shot_spread_hi: {
    priority: 1,
    category: 'shot',
    cooldown: 0.09,
    steps: [s('sfx_spread', 88, 0, 0.05, 0.9), s('sfx_spread', 95, 0.012, 0.04, 0.45), s('sfx_spread', 76, 0, 0.06, 0.57)],
  },
  /** HG-9 Iron Bastion Breach Flak Cannon (Lv 3–4, 6.0 Hz): deeper cannon thump + metallic flak crack-pop + breech ring. */
  shot_flame_hi: {
    priority: 1,
    category: 'shot',
    cooldown: FLAME_SHOT_COOLDOWN_S,
    steps: [
      s('kick_fm', 35, 0, 0.026, 0.18),
      s('sfx_flak_pop', 72, 0.003, 0.036, 0.68),
      s('psg_metal', 79, 0.005, 0.028, 0.34),
    ],
  },
  /** Prism Beam (Lv 3–4): fundamental + sub-octave + subtle detuned chorus thickness. */
  shot_beam_hi: {
    priority: 1,
    category: 'shot',
    cooldown: BEAM_SHOT_COOLDOWN_S,
    steps: [s('sfx_beam', 81, 0, 0.036, 0.85), s('sfx_beam', 69, 0, 0.036, 0.45), s('sfx_beam', 81.14, 0, 0.035, 0.4)],
  },
  /** VX-5 Volt Wing-Pods (Lv 3–4): twin cannon + snappy electric pod pulse + staggered fifth pod harmonic. */
  shot_seeker_hi: {
    priority: 1,
    category: 'shot',
    cooldown: SEEKER_SHOT_COOLDOWN_S,
    steps: [
      s('sfx_seeker', 84, 0, 0.045, 0.96),
      s('psg_wasp_pulse', 88, 0.005, 0.04, 0.68),
      s('sfx_seeker', 91, 0.014, 0.042, 0.6),
    ],
  },
  /** 1989 Fire Shark Flamer (Lv 3–4): F2 furnace body + C3 (+10 ms) fifth body + richer crackle. */
  shot_flamer_hi: {
    priority: 1,
    category: 'shot',
    cooldown: FLAMER_SHOT_COOLDOWN_S,
    steps: [
      s('sfx_flamer_roar', 41, 0, 0.058, 0.88),
      s('sfx_flamer_roar', 48, 0.01, 0.052, 0.65),
      s('psg_flamer_crackle', 65, 0.004, 0.055, 0.72),
    ],
  },
  /** KX-6 Kinetic Chakram (Lv 3–4): resonant disc-whir + air-slice + staggered fifth harmonic blade ring. */
  shot_chakram_hi: {
    priority: 1,
    category: 'shot',
    cooldown: CHAKRAM_SHOT_COOLDOWN_S,
    steps: [
      s('sfx_chakram', 74, 0, 0.062, 0.92),
      s('psg_chakram_slice', 81, 0.004, 0.048, 0.62),
      s('sfx_chakram', 81, 0.014, 0.05, 0.52),
    ],
  },
  // Band 3 (_max, Lv 5–6): signature apex overtones (strictly <= 3 simultaneous active voices/shot)
  /** Cyan Storm Fan (Lv 5–6): Alg 5 bright fifth overtone + sub-octave slap + crisp 28 ms snare scatter. */
  shot_spread_max: {
    priority: 1,
    category: 'shot',
    cooldown: 0.09,
    steps: [
      s('sfx_shot_spread_max', 88, 0, 0.055, 0.9),
      s('sfx_spread', 76, 0, 0.06, 0.48),
      // Both pilots start the PSG on the same noise seed, so simultaneous snaps add coherently.
      s('psg_snare_snap', 60, 0.004, 0.028, 0.26),
    ],
  },
  /** HG-9 Iron Bastion Breach Flak Cannon (Lv 5–6, 6.0–7.5 Hz): heavy breaching thump + tungsten flak crack-pop + metallic snap. */
  shot_flame_max: {
    priority: 1,
    category: 'shot',
    cooldown: FLAME_SHOT_COOLDOWN_S,
    steps: [
      s('kick_fm', 33, 0, 0.028, 0.21),
      s('sfx_flak_pop', 74, 0.003, 0.038, 0.72),
      s('psg_metal', 84, 0.005, 0.03, 0.38),
    ],
  },
  /** Emerald Hyper-Prism (Lv 5–6): core + sub-octave + Alg 6 crystal fifth+octave chorus shimmer. */
  shot_beam_max: {
    priority: 1,
    category: 'shot',
    cooldown: BEAM_SHOT_COOLDOWN_S,
    steps: [
      s('sfx_beam', 81, 0, 0.036),
      s('sfx_beam', 69, 0, 0.036, 0.55),
      s('sfx_beam_prism_hi', 81.12, 0.004, 0.042, 0.55),
    ],
  },
  /**
   * VX-5 Volt Wing-Pods (Lv 5–6): crisp twin-cannon + snappy electric wing-pod lattice pulse
   * (strictly <= 3 simultaneous active voices/shot).
   */
  shot_seeker_max: {
    priority: 1,
    category: 'shot',
    cooldown: SEEKER_SHOT_COOLDOWN_S,
    steps: [
      s('psg_wasp_pulse', 88, 0, 0.038, 0.68),
      s('sfx_seeker', 79, 0, 0.04, 0.84),
      s('sfx_seeker', 86, 0.014, 0.038, 0.7, -0.15),
    ],
  },
  /** 1989 Fire Shark Inferno (Lv 5–6): F2 + C3 twin furnace growl + div-3 LFSR boiling fireball crowns. */
  shot_flamer_max: {
    priority: 1,
    category: 'shot',
    cooldown: FLAMER_SHOT_COOLDOWN_S,
    steps: [
      s('sfx_flamer_roar', 41, 0, 0.06, 0.92),
      s('sfx_flamer_roar', 48, 0.01, 0.055, 0.72),
      s('psg_flamer_boil', 72, 0.006, 0.052, 0.75),
    ],
  },
  /** KX-6 Kinetic Chakram (Lv 5–6): full resonant grand disc-whir + octave ring + crisp air-slice (<= 3 voices). */
  shot_chakram_max: {
    priority: 1,
    category: 'shot',
    cooldown: CHAKRAM_SHOT_COOLDOWN_S,
    steps: [
      s('sfx_chakram', 74, 0, 0.062, 0.95),
      s('sfx_chakram', 86, 0.01, 0.052, 0.65),
      s('psg_chakram_slice', 84, 0.004, 0.05, 0.66),
    ],
  },
  wingman_shot: {
    priority: 2,
    category: 'shot',
    cooldown: 0.09,
    steps: [s('sfx_zap', 91, 0, 0.04, 0.65)],
  },
  // v1.0 wingmen: per-pilot cooldowns so twin pods (and Drone Focus's 2× cadence) never flood voices.
  /** Flank Turret darts: bright rising pew + pod metal click. */
  wingman_flank_dart: {
    priority: 2,
    category: 'shot',
    cooldown: 0.1,
    steps: [s('sfx_dart', 86, 0, 0.05, 0.7), s('psg_metal', 93, 0, 0.025, 0.35, 0.3), s('sfx_zap', 74, 0, 0.03, 0.3, -0.2)],
  },
  /** Micro-Missile launch: rising noise whoosh + ignition sweep. */
  wingman_missile_launch: {
    priority: 1,
    category: 'shot',
    cooldown: 0.2,
    steps: [s('psg_missile', 55, 0, 0.2, 0.7), s('sfx_sweep_up', 62, 0, 0.12, 0.35, -0.25)],
  },
  /** Point-Defense intercept: inharmonic shriek + static tick. */
  wingman_pd_zap: {
    priority: 1,
    category: 'shot',
    cooldown: 0.06,
    steps: [s('sfx_pd_zap', 93, 0, 0.03, 0.8), s('psg_static', 100, 0, 0.02, 0.45)],
  },
  weapon_swap: { priority: 5, category: 'system', steps: [s('sfx_blip', 79, 0, 0.04), s('sfx_blip', 86, 0.05, 0.06)] },
  avionics: {
    priority: 6,
    category: 'system',
    steps: [s('sfx_sweep_up', 72, 0, 0.25), s('sfx_bell', 91, 0.12, 0.2, 0.6)],
  },
  // v1.0 active avionics cues
  /** Afterburner Dash: jet roar swell + rising thrust sweep + sub thump. */
  avio_afterburner_dash: {
    priority: 6,
    category: 'system',
    steps: [
      s('psg_afterburner', 60, 0, 0.4, 0.8),
      s('sfx_roar', 48, 0, 0.35, 0.6),
      s('sfx_sweep_up', 48, 0, 0.25, 0.45),
      s('sfx_boom', 36, 0, 0.2, 0.35),
    ],
  },
  /** Drone Focus: three climbing lock-on chirps resolving into a bell + PSG tick. */
  avio_drone_focus: {
    priority: 6,
    category: 'system',
    steps: [
      s('sfx_chirp', 80, 0, 0.05, 0.7, -0.3),
      s('sfx_chirp', 84, 0.07, 0.05, 0.75, 0.3),
      s('sfx_chirp', 88, 0.14, 0.05, 0.8),
      s('sfx_bell', 96, 0.2, 0.3, 0.6),
      s('psg_square', 76, 0.2, 0.04, 0.5),
    ],
  },

  avio_stasis: {
    priority: 6, category: 'system', cooldown: 0.3,
    steps: [s('sfx_emp', 55, 0, 0.19, 0.58), s('sfx_chime', 79, 0.025, 0.13, 0.65)],
  },
  module_dive_planes: {
    priority: 6, category: 'system',
    steps: [s('psg_whoosh', 60, 0, 0.09, 0.45), s('sfx_chirp', 88, 0, 0.05), s('sfx_chirp', 76, 0.055, 0.08)],
  },
  module_flywheel: {
    priority: 6, category: 'system',
    steps: [s('sfx_sweep_up', 67, 0, 0.14, 0.7), s('psg_square', 79, 0.07, 0.025, 0.6), s('psg_square', 86, 0.11, 0.04, 0.6)],
  },
  module_breakaway: {
    priority: 6, category: 'system',
    steps: [s('sfx_clang', 62, 0, 0.08, 0.7), s('psg_metal', 72, 0.055, 0.05, 0.55), s('sfx_zap', 81, 0.09, 0.08)],
  },
  module_reserve_pump: {
    priority: 6, category: 'system',
    steps: [s('kick_fm', 42, 0, 0.06, 0.55), s('kick_fm', 49, 0.08, 0.06, 0.55), s('sfx_blip', 81, 0.13, 0.09)],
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
  // v1.0 layered smart bombs (routed from `bomb_detonated` by `kind`)
  /** Score EMP (legacy `score_emp` bomb kind; its Module retired in Refit v2): long FM sweep + static crackle over the bomb body, crowned by a metallic chime. */
  bomb_score_emp: {
    priority: 10,
    category: 'explosion',
    steps: [
      s('sfx_emp', 72, 0, 0.6, 0.9),
      s('sfx_boom', 33, 0, 0.4, 0.8),
      s('psg_static', 60, 0, 0.25, 0.5, -0.3),
      s('psg_static', 66, 0.12, 0.2, 0.4, 0.3),
      s('sfx_chime', 79, 0.3, 0.35, 0.7, 0.2),
      s('sfx_chime', 86, 0.36, 0.4, 0.6, -0.2),
    ],
  },
  /** Napalm Barrage: sub drop + boom into a long incendiary carpet roar with sizzle. */
  bomb_napalm_barrage: {
    priority: 10,
    category: 'explosion',
    steps: [
      s('sfx_sub_drop', 40, 0, 0.4, 0.9),
      s('sfx_boom', 31, 0, 0.45, 0.9),
      s('psg_roar', 50, 0.05, 0.8, 0.7),
      s('psg_sizzle', 64, 0.12, 0.6, 0.5, -0.25),
      s('psg_sizzle', 70, 0.2, 0.5, 0.45, 0.25),
    ],
  },
  deathbomb_save: {
    priority: 10,
    category: 'alert',
    steps: [s('sfx_bell', 88, 0, 0.12), s('sfx_bell', 95, 0.06, 0.12), s('sfx_bell', 100, 0.12, 0.3)],
  },
  /** Unmistakable dissonant tritone alarm (A5 + D#6, twice, then falling G#5 + D6) over a glass crash. */
  sovereign_guard: {
    priority: 10, category: 'alert', duck: { db: -4, hold: 0.6 },
    steps: [
      s('anvil_clang', 62, 0, 0.13, 0.8), s('psg_metal', 79, 0, 0.06, 0.55),
      s('sfx_brass_stab', 69, 0.04, 0.18, 0.75), s('sfx_chime', 86, 0.08, 0.24),
    ],
  },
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
  /** Lv 4–5 kill accent: meaty low crunch layered under the explosion. */
  kill_crunch: {
    priority: 3,
    category: 'hit',
    cooldown: 0.06,
    steps: [s('sfx_crunch', 43, 0, 0.06, 0.9), s('sfx_brass_stab', 38, 0, 0.05, 0.35)],
  },
  /** Lv 6 MAX kill accent: punchier sub-harmonic crunch + low brass thump layered under the explosion. */
  kill_crunch_max: {
    priority: 3,
    category: 'hit',
    cooldown: 0.06,
    steps: [
      s('sfx_crunch', 43, 0, 0.07, 0.95),
      s('sfx_crunch', 31, 0, 0.08, 0.72),
      s('sfx_brass_stab', 38, 0, 0.065, 0.45),
    ],
  },
  // --- Low-priority AoE Overhaul blast pops (priority 2, 75 ms throttled; never steal explosions/alerts) ---
  /** Inferno AoE blast (`aoe_pulse` `inferno_blast`): crisp fiery pop + ember crackle. */
  aoe_inferno_blast: {
    priority: 2,
    category: 'hit',
    cooldown: AOE_PULSE_COOLDOWN_S,
    steps: [
      s('sfx_flamer_roar', 45, 0, 0.075, 0.75),
      s('psg_flamer_crackle', 66, 0, 0.065, 0.65, -0.15),
      s('psg_flamer_boil', 74, 0.012, 0.05, 0.5, 0.15),
    ],
  },
  /** Volt AoE blast (`aoe_pulse` `volt_blast`): crisp electric discharge snap + static crackle. */
  aoe_volt_blast: {
    priority: 2,
    category: 'hit',
    cooldown: AOE_PULSE_COOLDOWN_S,
    steps: [s('sfx_arc_crack', 84, 0, 0.055, 0.72), s('psg_static', 76, 0.004, 0.045, 0.5, 0.15)],
  },
  /** Breach AoE blast (`aoe_pulse` `breach_blast`): tight concussive flak pop + core punch. */
  aoe_breach_blast: {
    priority: 2,
    category: 'hit',
    cooldown: AOE_PULSE_COOLDOWN_S,
    steps: [
      s('sfx_flak_pop', 72, 0, 0.065, 0.72),
      s('sfx_crunch', 46, 0, 0.055, 0.62, -0.15),
      s('psg_explode_small', 60, 0.006, 0.07, 0.48, 0.15),
    ],
  },
  /** Buckshot AoE blast (`aoe_pulse` `buckshot_blast`): punchy scatter thump + crisp snare burst. */
  aoe_buckshot_blast: {
    priority: 2,
    category: 'hit',
    cooldown: AOE_PULSE_COOLDOWN_S,
    steps: [s('sfx_scatter_thump', 40, 0, 0.08, 0.72), s('psg_snare_snap', 62, 0.004, 0.05, 0.55, 0.15)],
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

  // --- Evolution procs (ALL category 'proc': globally capped at 2 / 100 ms sliding window) ---
  /** Arc-Chain Laser: crisp high-voltage FM zap-crack with static + glass sparkle. */
  proc_arc_chain: {
    priority: 3,
    category: 'proc',
    steps: [
      s('sfx_arc_crack', 88, 0, 0.045, 0.9),
      s('psg_static', 72, 0, 0.04, 0.5, -0.25),
      s('sfx_glass', 91, 0.012, 0.03, 0.5, 0.25),
    ],
  },
  /** Napalm Ignite: resonant low-mid whoosh + ignition crunch + sizzle. */
  proc_napalm_ignite: {
    priority: 3,
    category: 'proc',
    steps: [
      s('psg_whoosh', 45, 0, 0.09, 0.7),
      s('sfx_reso_thump', 43, 0, 0.12, 0.75),
      s('sfx_crunch', 45, 0, 0.05, 0.4, -0.2),
      s('psg_sizzle', 60, 0.035, 0.11, 0.55, 0.2),
    ],
  },
  /** Flak Burst: punchy metallic airburst pop. */
  proc_flak_burst: {
    priority: 3,
    category: 'proc',
    steps: [
      s('sfx_flak_pop', 76, 0, 0.07, 0.85),
      s('psg_explode_small', 60, 0, 0.1, 0.6),
      s('sfx_crunch', 50, 0, 0.04, 0.45, -0.3),
      s('psg_metal', 79, 0.005, 0.06, 0.5, 0.3),
    ],
  },
  /** Wildfire Arc (`ham2_flame_wildfire`): crisp leaping ember crackle. */
  proc_wildfire_arc: {
    priority: 3,
    category: 'proc',
    steps: [
      s('psg_flamer_crackle', 72, 0, 0.055, 0.85),
      s('sfx_flamer_roar', 53, 0, 0.065, 0.65, -0.2),
      s('psg_flamer_boil', 84, 0.016, 0.048, 0.62, 0.2),
    ],
  },
  /** KX-6 Kinetic Catch / Wingmate Relay: crisp ascending metallic chime (C6 → E6 → G6). */
  chakram_catch: {
    priority: 4,
    category: 'proc',
    steps: [
      s('sfx_chakram_chime', 84, 0, 0.055, 0.82),
      s('sfx_chakram_chime', 88, 0.035, 0.055, 0.88),
      s('sfx_chakram_chime', 91, 0.075, 0.095, 0.95),
    ],
  },
  /** Point-Blank Buckshot: heavy double-barrel scatter thump (second barrel 75 ms later). */
  evol_buckshot_blast: {
    priority: 3,
    category: 'proc',
    steps: [
      s('sfx_scatter_thump', 36, 0, 0.16, 1),
      s('psg_explode', 60, 0, 0.14, 0.6, -0.2),
      s('sfx_crunch', 40, 0, 0.06, 0.6, 0.2),
      s('sfx_scatter_thump', 33, 0.075, 0.18, 0.9),
      s('psg_explode', 55, 0.075, 0.16, 0.55, 0.25),
    ],
  },
  /** Rail Pierce: piercing high-velocity railgun crack with a falling tail. */
  evol_rail_pierce: {
    priority: 3,
    category: 'proc',
    steps: [
      s('sfx_rail_crack', 96, 0, 0.04, 0.9),
      s('sfx_zap', 91, 0.005, 0.03, 0.4),
      s('sfx_sweep_down', 88, 0.01, 0.16, 0.5, 0.2),
      s('psg_static', 84, 0, 0.05, 0.45, -0.2),
    ],
  },
  /** Backdraft / Crown Nova: low ignition with a delayed, bright ring of embers. */
  evol_backdraft_burst: {
    priority: 3,
    category: 'proc',
    steps: [
      s('psg_whoomp', 48, 0, 0.09, 0.8),
      s('sfx_backdraft', 38, 0, 0.12, 0.85),
      s('sfx_flamer_roar', 57, 0.04, 0.08, 0.6, -0.25),
      s('psg_sizzle', 62, 0.045, 0.12, 0.5, 0.25),
    ],
  },

  // --- Boss ---
  /** Two-tone industrial klaxon (E5 ↔ Bb4 tritone), three cycles, with −6 dB / 1.5 s music duck. */
  boss_warning: {
    priority: 9,
    category: 'alert',
    duck: BOSS_WARNING_DUCK,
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
  /** Dramatic FM alarm swell: rising sweep into two A4/Eb5 tritone klaxon pairs, then a tritone stab + crash. */
  boss_phase_shift: {
    priority: 10,
    category: 'alert',
    steps: [
      s('sfx_sweep_up', 48, 0, 0.45, 0.8),
      s('sfx_alarm', 69, 0.3, 0.28, 0.9, -0.3),
      s('sfx_alarm', 75, 0.3, 0.28, 0.9, 0.3),
      s('sfx_alarm', 69, 0.62, 0.28, 0.95, -0.3),
      s('sfx_alarm', 75, 0.62, 0.28, 0.95, 0.3),
      s('sfx_alarm', 68, 0.94, 0.5, 1),
      s('sfx_alarm', 74, 0.94, 0.5, 0.9),
      s('psg_crash', 60, 0.94, 0.6, 0.5),
    ],
  },
  /** Boss enrage overclock power-up surge: rising whine + sweep + roar into arc snap & overload stab. */
  boss_enrage: {
    priority: 9,
    category: 'alert',
    cooldown: 0.25,
    steps: [
      s('sfx_whine', 55, 0, 0.45, 0.85),
      s('sfx_sweep_up', 52, 0.05, 0.4, 0.8, -0.25),
      s('sfx_roar', 45, 0.12, 0.45, 0.75, 0.25),
      s('sfx_arc_crack', 86, 0.32, 0.12, 0.85, -0.2),
      s('sfx_alarm', 74, 0.38, 0.32, 0.9, -0.25),
      s('sfx_alarm', 80, 0.38, 0.32, 0.85, 0.25),
      s('sfx_boom', 33, 0.38, 0.38, 0.85),
      s('psg_crash', 60, 0.38, 0.45, 0.55),
    ],
  },
  /** Arctic crosswind gust whistle (S5 boss wind telegraph). */
  boss_wind_cue: {
    priority: 7,
    category: 'alert',
    cooldown: 0.3,
    steps: [
      s('sfx_wind_whistle', 82, 0, 0.32, 0.75),
      s('psg_whoosh', 66, 0, 0.36, 0.55, -0.25),
      s('sfx_wind_whistle', 87, 0.06, 0.26, 0.5, 0.25),
    ],
  },
  // Distinguish the low volcanic roar, two sonar echoes and clipped rail warning.
  hazard_eruption: {
    priority: 7, category: 'alert', cooldown: 0.16,
    steps: [s('sfx_roar', 43, 0, 0.23, 0.75), s('psg_flame', 60, 0, 0.2, 0.6), s('sfx_alarm', 60, 0.08, 0.11, 0.65)],
  },
  hazard_sonar: {
    priority: 7, category: 'alert', cooldown: 0.16,
    steps: [s('sfx_ping', 86, 0, 0.13), s('sfx_ping', 86, 0.115, 0.11, 0.55), s('sfx_ping', 86, 0.23, 0.08, 0.3)],
  },
  hazard_laser: {
    priority: 7, category: 'alert', cooldown: 0.16,
    steps: [s('psg_square', 78, 0, 0.035, 0.7), s('psg_square', 84, 0.055, 0.035, 0.7), s('sfx_beam', 90, 0.105, 0.12, 0.85)],
  },
  boss_attack_cue: {
    priority: 7,
    category: 'alert',
    cooldown: 0.15,
    steps: [s('sfx_ping', 84, 0, 0.07, 0.8), s('sfx_alarm', 79, 0.06, 0.1, 0.75)],
  },
  // v1.0 boss combat cues (routed from `boss_attack_cue` by `kind`)
  /** Beam charge: slow capacitor whine swelling up 19 semitones over an accelerating PSG tick ramp. */
  boss_beam_charge: {
    priority: 7,
    category: 'alert',
    cooldown: 0.2,
    steps: [
      s('sfx_whine', 62, 0, 0.8, 0.85),
      s('psg_square', 55, 0, 0.08, 0.4, -0.25),
      s('psg_square', 58, 0.16, 0.08, 0.45, 0.25),
      s('psg_square', 62, 0.32, 0.08, 0.5, -0.25),
      s('psg_square', 65, 0.48, 0.08, 0.55, 0.25),
      s('psg_square', 69, 0.64, 0.08, 0.6),
    ],
  },
  /** Beam fire: heavy sustained additive discharge over a big debris wash + falling tail. */
  boss_beam_fire: {
    priority: 8,
    category: 'alert',
    cooldown: 0.1,
    steps: [
      s('sfx_discharge', 50, 0, 0.55, 1),
      s('psg_explode_big', 60, 0, 0.5, 0.5),
      s('sfx_boom', 36, 0, 0.3, 0.7, -0.2),
      s('sfx_sweep_down', 80, 0.02, 0.3, 0.4, 0.25),
    ],
  },
  /** Armored shutter: metallic clang + ricochet ping. */
  boss_shutter_clang: {
    priority: 7,
    category: 'alert',
    cooldown: 0.12,
    steps: [
      s('sfx_clang', 67, 0, 0.3, 0.9),
      s('psg_metal', 72, 0, 0.08, 0.6),
      s('sfx_ping', 79, 0.02, 0.15, 0.6, -0.3),
      s('sfx_clang', 55, 0.04, 0.25, 0.5),
      s('sfx_sweep_up', 86, 0.06, 0.14, 0.45, 0.35),
    ],
  },
  /** Mine deploy: mechanical lock / deploy clunk with a servo whoosh. */
  boss_mine_deploy: {
    priority: 7,
    category: 'alert',
    cooldown: 0.1,
    steps: [
      s('sfx_clunk', 45, 0, 0.09, 0.9),
      s('psg_metal', 64, 0, 0.05, 0.6, -0.2),
      s('sfx_clunk', 52, 0.09, 0.07, 0.7, 0.2),
      s('psg_metal', 76, 0.09, 0.04, 0.5, 0.2),
      s('psg_whoosh', 50, 0.12, 0.15, 0.35),
    ],
  },
  boss_defeat_chain: { ...BOSS_IMPACT, steps: bossChainPreview() },
  boss_impact: BOSS_IMPACT,
  ...WRECK_SFX,
  /** Crystalline frost chime when pilot enters an S5 cryo zone. */
  player_chilled: {
    priority: 6,
    category: 'alert',
    cooldown: 0.25,
    steps: [
      s('sfx_frost_chime', 93, 0, 0.2, 0.8),
      s('sfx_glass', 100, 0, 0.04, 0.65, -0.2),
      s('sfx_frost_chime', 98, 0.045, 0.22, 0.75, 0.2),
      s('psg_static', 96, 0.01, 0.06, 0.28),
    ],
  },
  /** Subtle 0.18 s arcade radar chirp on Sector Start title card. */
  sector_start: {
    priority: 6,
    category: 'system',
    cooldown: 0.2,
    steps: [s('sfx_radar_ping', 86, 0, 0.06, 0.55), s('sfx_radar_ping', 93, 0.09, 0.09, 0.65)],
  },
  /** 0.45 s 2-ping caution radar alert for mid-sector Elite Mini-Bosses. */
  miniboss_caution: {
    priority: 8,
    category: 'alert',
    cooldown: 0.2,
    steps: [
      s('sfx_radar_ping', 84, 0, 0.14, 0.85),
      s('sfx_alarm', 78, 0, 0.12, 0.45, -0.25),
      s('psg_square', 96, 0.02, 0.04, 0.4, 0.25),
      s('sfx_radar_ping', 91, 0.24, 0.21, 0.95),
      s('sfx_alarm', 84, 0.24, 0.18, 0.5, 0.25),
      s('psg_square', 96, 0.26, 0.05, 0.45, -0.25),
    ],
  },
  /** Supersonic afterburner climb sweep for the 180-tick Plane Victory Dance fly-off. */
  victory_flyoff: {
    priority: 9,
    category: 'alert',
    steps: [
      s('sfx_boom', 36, 0, 0.16, 0.7),
      s('sfx_mach_climb', 76, 0, 0.55, 0.9),
      s('psg_afterburner', 64, 0, 0.55, 0.75, -0.25),
      s('psg_whoosh', 68, 0.04, 0.55, 0.65, 0.25),
      s('sfx_bell', 98, 0.22, 0.35, 0.5),
    ],
  },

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
  /** Pre-level-up `P` pip (`substep_near`): the power triad layered with a crisp 80 ms bell glint. */
  pickup_power_near: {
    priority: 5,
    category: 'pickup',
    steps: [
      s('sfx_blip', 86, 0, 0.05),
      s('sfx_blip', 90, 0.05, 0.05),
      s('sfx_blip', 93, 0.1, 0.05),
      s('sfx_blip', 98, 0.15, 0.12),
      s('sfx_bell', 98, 0.15, 0.08, 0.65),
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
  /** Lv 4→5 fanfare (+7 st at route time): D-major brass arpeggio crowned with an apex bell glint. */
  weapon_level_up_hi: {
    priority: 9,
    category: 'alert',
    cooldown: LEVEL_UP_COOLDOWN_S,
    duck: LEVEL_UP_DUCK,
    steps: [
      s('sfx_sweep_up', 62, 0, 0.2, 0.72),
      s('sfx_brass_stab', 74, 0.08, 0.07, 0.85, -0.15),
      s('sfx_brass_stab', 78, 0.14, 0.07, 0.88, 0.15),
      s('sfx_brass_stab', 81, 0.2, 0.07, 0.92, -0.1),
      s('sfx_brass_stab', 86, 0.26, 0.3, 1),
      s('sfx_bell', 98, 0.26, 0.32, 0.7),
      s('sfx_bell', 105, 0.3, 0.22, 0.55, 0.15),
    ],
  },
  /** MAX POWER! (Lv 5→6 / `kind: 'max'`): full +12 st octave brass arpeggio + fifth chord dyad + PSG crash + bell tail. */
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
      s('sfx_brass_stab', 93, 0.26, 0.34, 0.75, 0.18),
      s('sfx_brass_stab', 74, 0.26, 0.34, 0.7, -0.18),
      s('sfx_bell', 110, 0.26, 0.4, 0.6),
      s('sfx_bell', 105, 0.33, 0.42, 0.5, 0.15),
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
  retrofit_select: {
    priority: 6, category: 'system',
    steps: [s('psg_metal', 60, 0, 0.025, 0.45), s('sfx_blip', 86, 0, 0.05), s('sfx_bell', 93, 0.055, 0.18)],
  },
  retrofit_reroll: {
    priority: 6, category: 'system',
    steps: [s('psg_square', 88, 0, 0.03, 0.6), s('psg_square', 83, 0.04, 0.03, 0.6), s('sfx_blip', 76, 0.08, 0.07)],
  },
  trophy_unlock: {
    priority: 8, category: 'system', cooldown: 0.35,
    steps: [
      s('sfx_brass_stab', 62, 0, 0.2, 0.7), s('sfx_bell', 81, 0.06, 0.14),
      s('sfx_bell', 86, 0.13, 0.14), s('sfx_chime', 90, 0.2, 0.32),
    ],
  },
  trophy_trigger: {
    priority: 7, category: 'system', cooldown: 0.18,
    steps: [s('psg_square', 81, 0, 0.035, 0.5), s('sfx_chime', 90, 0.035, 0.14, 0.8)],
  },
  /** Draft pick: radiant harmonic swell resolving into a bright chime triad. */
  boon_picked: {
    priority: 7,
    category: 'system',
    steps: [
      s('sfx_sweep_up', 62, 0, 0.16, 0.55),
      s('sfx_bell', 74, 0, 0.14, 0.75, -0.2),
      s('sfx_bell', 78, 0.045, 0.14, 0.8, 0.2),
      s('sfx_bell', 81, 0.09, 0.18, 0.85, -0.15),
      s('sfx_chime', 86, 0.135, 0.32, 0.9),
      s('sfx_bell', 98, 0.16, 0.35, 0.65, 0.2),
    ],
  },
  /** Weapon Hammer picked: heavy anvil strike blooming into a rich D-major forge brass chord. */
  hammer_picked: {
    priority: 8,
    category: 'system',
    steps: [
      s('anvil_clang', 69, 0, 0.24, 0.95),
      s('sfx_boom', 38, 0, 0.28, 0.65),
      s('psg_metal', 81, 0, 0.08, 0.55, -0.2),
      s('sfx_clang', 62, 0.03, 0.32, 0.75, 0.2),
      s('sfx_brass_stab', 62, 0.09, 0.42, 0.85, -0.2),
      s('sfx_brass_stab', 69, 0.09, 0.42, 0.85, 0.2),
      s('sfx_brass_stab', 74, 0.11, 0.44, 0.9),
      s('sfx_brass_stab', 78, 0.11, 0.44, 0.85, -0.15),
      s('sfx_bell', 86, 0.14, 0.5, 0.8, 0.15),
    ],
  },
  sector_retreat: {
    priority: 8,
    category: 'alert',
    steps: [s('sfx_blip', 69, 0, 0.10, 0.7), s('sfx_blip', 62, 0.16, 0.26, 0.6)],
  },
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
  /** Menacing low FM brass stab: D2 + Ab2 + D3 tritone cluster dropping a semitone, over a sub boom. */
  ui_threat_select: {
    priority: 5,
    category: 'ui',
    steps: [
      s('sfx_brass_stab', 38, 0, 0.22, 1),
      s('sfx_brass_stab', 44, 0, 0.22, 0.9),
      s('sfx_brass_stab', 50, 0, 0.22, 0.8),
      s('sfx_boom', 31, 0, 0.3, 0.45),
      s('sfx_brass_stab', 37, 0.16, 0.3, 0.85, -0.15),
      s('sfx_brass_stab', 43, 0.16, 0.3, 0.75, 0.15),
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

/** 5-step pentatonic `power_pickup` sub-step pitch ladder by `chain` (pProgress): +0/+2/+4/+7/+9 st. */
export const POWER_STEP_PITCH: readonly [number, number, number, number, number] = [0, 2, 4, 7, 9];
/** Lv 2→3 level-up fanfare pitch offset (+2 st). */
export const LEVEL_UP_LV2_PITCH = 2;
/** Lv 3→4 fanfare pitch offset (+5 st, preserved constant name). */
export const LEVEL_UP_LV3_PITCH = 5;
/** Lv 4→5 (`weapon_level_up_hi`) fanfare pitch offset (+7 st). */
export const LEVEL_UP_LV5_PITCH = 7;
/** Effective sounding semitone progression across all 5 level-ups (Lv 1→2 … Lv 5→6 MAX). */
export const LEVEL_UP_PITCH_LADDER: readonly [number, number, number, number, number] = [0, 2, 5, 7, 12];
/** Maximum tier boost on shot SFX (ear-fatigue guard). */
export const MAX_SHOT_BOOST_DB = 2;
/** Smooth 6-tier shot dB table across weapon levels 1..6 (strictly <= MAX_SHOT_BOOST_DB). */
export const SHOT_TIER_DB: readonly [number, number, number, number, number, number] = [
  0,
  0.35,
  0.8,
  1.25,
  1.65,
  MAX_SHOT_BOOST_DB,
];
/** Smooth 6-tier shot gain (Lv 1: 0.0 dB → Lv 6: +2.00 dB; legacy/unleveled stays unity). */
export function shotTierGain(level: number): number {
  if (!Number.isFinite(level) || level <= 1) return 1;
  const idx = Math.max(0, Math.min(SHOT_TIER_DB.length - 1, Math.floor(level) - 1));
  return Math.pow(10, (SHOT_TIER_DB[idx] ?? 0) / 20);
}
/** Maximum linear dB boost on hit SFX across Lv 1..6. */
export const MAX_HIT_BOOST_DB = 2;
/** Linear 6-tier hit gain by weapon level (`enemy_hit.chain`): 0.0 dB at Lv 1 → +2.0 dB at Lv 6. */
export function hitTierGain(chain: number | undefined): number {
  const raw = chain ?? 1;
  const tier = Number.isFinite(raw) ? Math.max(1, Math.min(6, Math.floor(raw) || 1)) : 1;
  const db = ((tier - 1) / 5) * MAX_HIT_BOOST_DB;
  return Math.pow(10, db / 20);
}

// Carry through a Seeker volley (8 ticks) with a little scheduling slack.
// Keep the first contact at tier gain, then vary the repeats by at most 30 cents.
const HIT_REPEAT_S = 0.18;
const HIT_REPEATS = [
  { gain: 0.56, pitch: -0.24 },
  { gain: 0.47, pitch: 0.16 },
  { gain: 0.52, pitch: -0.11 },
  { gain: 0.49, pitch: 0.3 },
] as const;

/** One per pilot. Snapshot only primitives from admitted hits in the reusable event ring. */
class HitHistory {
  private uid = 0;
  private armored = false;
  private at = -Infinity;
  private next = 0;

  reset(): void {
    this.at = -Infinity;
  }

  contact(e: AudioSimEvent, now: number) {
    const uid = e.value ?? 0; // enemy_hit.value is the target UID, chain is weapon level.
    const armored = e.armored ?? false;
    const repeat = uid > 0 && uid === this.uid && armored === this.armored && now - this.at < HIT_REPEAT_S;
    this.uid = uid;
    this.armored = armored;
    this.at = now;
    if (!repeat) {
      this.next = 0;
      return undefined;
    }
    const variant = HIT_REPEATS[this.next];
    this.next = (this.next + 1) % HIT_REPEATS.length;
    return variant;
  }
}

// Reuse short bank voices with a different register from sustained fire. The
// router budgets the event itself so a borrowed shot never silences the gun.
// Match the previous proc loudness independently of the stronger top-tier shots.
const PROC_CUES = new Map<string, SfxResolve>([
  ['flak_burst', { id: 'proc_flak_burst', pitch: 0, gain: 1 }],
  ['ordnance_cut', { id: 'wingman_pd_zap', pitch: -7, gain: 1 }],
  ['overhaul_splash', { id: 'aoe_breach_blast', pitch: 5, gain: 1 }],
  ['rail_slug', { id: 'evol_rail_pierce', pitch: 0, gain: 1 }],
  ['prism_refract', { id: 'shot_beam_max', pitch: 12, gain: 0.65 }],
  ['tesla_node', { id: 'proc_arc_chain', pitch: 0, gain: 1 }],
  ['cinder_burst', { id: 'proc_flak_burst', pitch: 5, gain: 1 }],
  ['plasma_burst', { id: 'shot_flame_max', pitch: 7, gain: 0.54 }],
  ['slag_anchor', { id: 'proc_flak_burst', pitch: -3, gain: 1 }],
  ['supernova_split', { id: 'shot_flamer_max', pitch: 12, gain: 0.9 }],
  ['crown_nova', { id: 'evol_backdraft_burst', pitch: 0, gain: 1 }],
  ['solar_flare', { id: 'aoe_inferno_blast', pitch: 7, gain: 1 }],
  // Roster v2 VX-5 Volt Wing-Pods procs
  ['focus_array', { id: 'proc_arc_chain', pitch: 7, gain: 0.9 }],
  ['brake_snap', { id: 'aoe_volt_blast', pitch: 3, gain: 0.95 }],
  ['volt_overdrive', { id: 'shot_seeker_max', pitch: 5, gain: 0.72 }],
  ['pod_cutter', { id: 'wingman_pd_zap', pitch: 4, gain: 0.78 }],
  // Roster v2 KX-6 Kinetic Chakram procs
  ['glaive_guillotine', { id: 'shot_chakram_max', pitch: -5, gain: 0.92 }],
  ['apex_saw', { id: 'wingman_flank_dart', pitch: 7, gain: 0.78 }],
  ['chakram_catch', { id: 'chakram_catch', pitch: 0, gain: 1 }],
  ['chakram_relay', { id: 'chakram_catch', pitch: 5, gain: 1 }],
  ['chakram_miss', { id: 'weapon_level_down', pitch: -2, gain: 1 }],
]);

function resolveProc(kind: string | undefined): SfxResolve {
  const cue = PROC_CUES.get(kind ?? '');
  if (cue) return cue;
  // Pre-Refit / retired names and unknown events.
  let id: SfxId = 'proc_flak_burst';
  switch (kind) {
    case 'breach_beacon': return { id: 'sector_start', pitch: -5, gain: 1 };
    case 'swarm_echo': return { id: 'shot_seeker_max', pitch: -7, gain: 0.54 };
    case 'wildfire_arc': id = 'proc_wildfire_arc'; break;
    case 'arc_chain': id = 'proc_arc_chain'; break;
    case 'napalm_ignite': id = 'proc_napalm_ignite'; break;
    case 'backdraft':
    case 'backdraft_burst': id = 'evol_backdraft_burst'; break;
    case 'buckshot':
    case 'buckshot_blast': id = 'evol_buckshot_blast'; break;
    case 'rail_pierce': id = 'evol_rail_pierce'; break;
  }
  return { id, pitch: 0, gain: 1 };
}

export function procSfxForKind(kind: string | undefined): SfxId {
  return resolveProc(kind).id;
}

/** `aoe_pulse.kind` → low-priority 75 ms-throttled AoE blast pop/crackle. */
export function aoePulseSfxForKind(kind: string | undefined): SfxId {
  const k = kind ?? '';
  if (k.includes('volt')) return 'aoe_volt_blast';
  if (k.includes('breach')) return 'aoe_breach_blast';
  if (k.includes('buckshot')) return 'aoe_buckshot_blast';
  // Refit v2 Carpet Run: each walking blast reuses the breach thump (no new sample).
  if (k.includes('carpet')) return 'aoe_breach_blast';
  return 'aoe_inferno_blast';
}

/** `wingman_fired.kind` → wingman SFX (per-pilot cooldown lives on the bank entry). */
export function wingmanSfxForKind(kind: string | undefined): SfxId {
  const k = kind ?? '';
  if (k.includes('missile')) return 'wingman_missile_launch';
  if (k.includes('defense')) return 'wingman_pd_zap';
  if (k.includes('flank') || k.includes('turret') || k.includes('dart')) return 'wingman_flank_dart';
  return 'wingman_shot';
}

/** `boss_attack_cue.kind` → boss combat cue (unknown / legacy kinds keep the generic cue). */
export function bossCueSfxForKind(kind: string | undefined): SfxId {
  const k = kind ?? '';
  if (k === 'slag_jet') return 'hazard_eruption';
  if (k === 'lightning_column' || k === 'vortex_field') return 'hazard_sonar';
  if (k === 'solid_wall' || k === 'sniper_lock') return 'hazard_laser';
  if (k === 'charge_lunge') return 'boss_beam_fire';
  if (k === 'wall_block') return 'hit_armored';
  if (k === 'guard_reflect') return 'boss_shutter_clang';
  if (k.includes('charge')) return 'boss_beam_charge';
  if (k.includes('beam')) return 'boss_beam_fire';
  if (k.includes('shutter')) return 'boss_shutter_clang';
  if (k.includes('mine')) return 'boss_mine_deploy';
  return 'boss_attack_cue';
}

/** `avionics_activated.kind` (`loadout.activeKind`) → avionics cue. */
export function avionicsSfxForKind(kind: string | undefined): SfxId {
  const k = kind ?? '';
  // Module install accents supplied by the controller, before the generic focus match.
  if (k === 'sys_focus_dive_planes') return 'module_dive_planes';
  if (k === 'sys_focus_flywheel') return 'module_flywheel';
  if (k === 'sys_hull_breakaway') return 'module_breakaway';
  if (k === 'sys_warhead_reserve_pump') return 'module_reserve_pump';
  if (k.includes('afterburner')) return 'avio_afterburner_dash';
  // Refit v2 Actives reuse existing cues: the Hijack ram rides the dash whoosh, the capture tether the PD zap,
  // and Phantom Echo uses a pitched crystalline shimmer/chime rather than the generic avionics fallback.
  if (k.includes('hijack_ram')) return 'avio_afterburner_dash';
  if (k.includes('hijack')) return 'wingman_pd_zap';
  if (k.includes('echo')) return 'player_chilled';
  if (k.includes('stasis')) return 'avio_stasis';
  if (k.includes('drone') || k.includes('focus')) return 'avio_drone_focus';
  return 'avionics';
}

/** `bomb_detonated.kind` (`'score_emp' | 'napalm_barrage' | 'carpet' | 'split' | 'standard'`) → layered smart-bomb SFX (Carpet Run and Split Charges keep the standard bomb cue). */
export function bombSfxForKind(kind: string | undefined): SfxId {
  const k = kind ?? '';
  if (k.includes('emp')) return 'bomb_score_emp';
  if (k.includes('napalm')) return 'bomb_napalm_barrage';
  return 'bomb_detonate';
}

/** Map one audio event to an SFX (or null when the event is silent). */
export function sfxForEvent(e: AudioSimEvent): SfxResolve | null {
  switch (e.type) {
    case 'player_shot_fired': {
      const w = e.weapon ?? '';
      const level = e.value ?? 0;
      const band = level >= 5 ? 2 : level >= 3 ? 1 : 0;
      const id: SfxId = w.includes('spread')
        ? band === 2
          ? 'shot_spread_max'
          : band === 1
            ? 'shot_spread_hi'
            : 'shot_spread'
        : w.includes('flamer')
          ? band === 2
            ? 'shot_flamer_max'
            : band === 1
              ? 'shot_flamer_hi'
              : 'shot_flamer'
          : w.includes('flame')
            ? band === 2
              ? 'shot_flame_max'
              : band === 1
                ? 'shot_flame_hi'
                : 'shot_flame'
            : w.includes('beam')
              ? band === 2
                ? 'shot_beam_max'
                : band === 1
                  ? 'shot_beam_hi'
                  : 'shot_beam'
              : w.includes('seeker')
                ? band === 2
                  ? 'shot_seeker_max'
                  : band === 1
                    ? 'shot_seeker_hi'
                    : 'shot_seeker'
                : w.includes('chakram')
                  ? band === 2
                    ? 'shot_chakram_max'
                    : band === 1
                      ? 'shot_chakram_hi'
                      : 'shot_chakram'
                  : 'shot_shark';
      return { id, pitch: e.pilot === 1 ? 2 : 0, gain: shotTierGain(level) };
    }
    case 'weapon_swapped':
      return { id: 'weapon_swap', pitch: 0, gain: 1 };
    case 'avionics_activated': {
      const id = avionicsSfxForKind(e.kind);
      const isEcho = (e.kind ?? '').includes('echo');
      return { id, pitch: isEcho ? -5 : 0, gain: isEcho ? 0.9 : 1 };
    }
    case 'bomb_launched':
      return { id: 'bomb_launch', pitch: 0, gain: 1 };
    case 'bomb_detonated':
      return { id: bombSfxForKind(e.kind), pitch: 0, gain: 1 };
    case 'deathbomb_save':
      return { id: 'deathbomb_save', pitch: 0, gain: 1 };
    case 'shield_shatter':
      return { id: e.kind === 'sovereign_guard' ? 'sovereign_guard' : 'shield_shatter', pitch: 0, gain: 1 };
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
      return e.kind === 'timeout' ? null : { id: 'boss_defeat_chain', pitch: 0, gain: 1 };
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
        case 'shield_cell':
          return { id: 'pickup_shield', pitch: 0, gain: 1 };
        default:
          return { id: 'pickup_generic', pitch: 0, gain: 1 };
      }
    }
    case 'power_pickup': {
      if (e.kind === 'surplus') return { id: 'pickup_power_surplus', pitch: 0, gain: 1 };
      const step = Math.max(0, Math.min(POWER_STEP_PITCH.length - 1, Math.floor((e.chain ?? 1) - 1)));
      const id: SfxId = e.kind === 'substep_near' ? 'pickup_power_near' : 'pickup_power';
      return { id, pitch: POWER_STEP_PITCH[step] ?? 0, gain: 1 };
    }
    case 'weapon_level_up': {
      const level = e.value ?? 0;
      if (e.kind === 'max' || level >= 6) {
        return { id: 'weapon_level_max', pitch: 0, gain: 1 };
      }
      if (level === 5) {
        return { id: 'weapon_level_up_hi', pitch: LEVEL_UP_LV5_PITCH, gain: 1 };
      }
      if (level === 4) {
        return { id: 'weapon_level_up', pitch: LEVEL_UP_LV3_PITCH, gain: 1 };
      }
      if (level === 3) {
        return { id: 'weapon_level_up', pitch: LEVEL_UP_LV2_PITCH, gain: 1 };
      }
      return { id: 'weapon_level_up', pitch: 0, gain: 1 };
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
      return { id: e.kind === 'reroll' ? 'retrofit_reroll' : 'retrofit_select', pitch: 0, gain: 1 };
    case 'sector_cleared':
      return { id: e.kind === 'timeout' ? 'sector_retreat' : 'sector_clear', pitch: 0, gain: 1 };
    case 'evolution_proc':
      return resolveProc(e.kind);
    case 'wingman_fired':
      return { id: wingmanSfxForKind(e.kind), pitch: e.pilot === 1 ? 2 : 0, gain: 0.8 };
    case 'boss_phase_shift':
      return { id: 'boss_phase_shift', pitch: 0, gain: 1 };
    case 'boss_attack_cue':
      return { id: bossCueSfxForKind(e.kind), pitch: 0, gain: 1 };
    case 'boon_picked':
      if (e.kind === 'trophy_unlock' || e.kind === 'trophy_trigger') return { id: e.kind, pitch: 0, gain: 1 };
      return { id: 'boon_picked', pitch: 0, gain: 1 };
    case 'hammer_picked':
      return { id: 'hammer_picked', pitch: 0, gain: 1 };
    case 'boss_enrage':
      return { id: 'boss_enrage', pitch: 0, gain: 1 };
    case 'boss_wind_cue':
      return { id: 'boss_wind_cue', pitch: 0, gain: 1 };
    case 'player_chilled':
      return { id: 'player_chilled', pitch: 0, gain: 1 };
    case 'miniboss_warning':
      return { id: 'miniboss_caution', pitch: 0, gain: 1 };
    case 'victory_flyoff':
      return { id: 'victory_flyoff', pitch: 0, gain: 1 };
    case 'sector_start':
      return { id: 'sector_start', pitch: 0, gain: 1 };
    case 'aoe_pulse':
      // Carpet Run walks six blasts on top of the bomb cue: keep each one under it.
      return { id: aoePulseSfxForKind(e.kind), pitch: 0, gain: e.kind === 'carpet_blast' ? 0.7 : 1 };
    case 'squadron_wiped':
      return { id: 'boon_picked', pitch: 2, gain: 0.85 };
    case 'beam_cancelled':
      return null;
    case 'ui_nav':
    case 'ui_confirm':
    case 'ui_cancel':
    case 'ui_error':
    case 'ui_threat_select':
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
/** Global sliding window cap across both pilots and all evolution effects. */
export const MAX_PROCS_PER_WINDOW = 2;
/** Per-pilot proc slot reservation in 2P co-op so neither pilot can starve the partner. */
export const MAX_PROCS_PER_PILOT_2P = 1;
export const PROC_WINDOW_S = 0.1;
/** Per-pilot cooldown for Kinetic Tempo cues exempt from the 2 / 100 ms spam cap. */
export const TEMPO_PROC_COOLDOWN_S = 0.05;
const TEMPO_PROC_KINDS: ReadonlySet<string> = new Set([
  'chakram_catch',
  'chakram_relay',
  'chakram_miss',
]);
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

/** Lv 4–5 kills add `kill_crunch`; Lv 6 kills add sub-harmonic `kill_crunch_max`. */
export const KILL_CRUNCH_MIN_TIER = 4;
export const KILL_CRUNCH_MAX_TIER = 6;

/** Post-step simulation tick and the renderer's grace-clock age (held during hit-stop). */
export interface BossWreckFrame {
  readonly tick: number;
  readonly age: number;
}

interface PendingWreck {
  tick: number;
  age: number;
  readonly pan: number;
  readonly clearPan: number | null;
}

export class SfxRouter {
  private readonly bank: Readonly<Record<SfxId, SfxDef>>;
  private readonly lastFired = new Map<string, number>();
  private readonly hits = [new HitHistory(), new HitHistory()] as const;
  private lastGraze = -Infinity;
  private readonly explosionEnds: number[] = [];
  private readonly procTimesByPilot: readonly [number[], number[]] = [[], []];
  private coopMode = false;
  private wreck: PendingWreck | null = null;
  private readonly result: SfxRouteResult = { triggers: [], ducks: [] };

  constructor(bank: Readonly<Record<SfxId, SfxDef>> = SFX_BANK) {
    this.bank = bank;
  }

  /** Number of capped explosions still sounding at `now`. */
  activeExplosions(now: number): number {
    this.pruneExplosions(now);
    return this.explosionEnds.length;
  }

  /** Number of evolution triggers inside the current 100 ms sliding window at `now`. */
  activeProcs(now: number): number {
    this.pruneProcs(now);
    return this.procTimesByPilot[0].length + this.procTimesByPilot[1].length;
  }

  /** Enable/disable 2P co-op proc slot reservation (1 slot per pilot from tick 0 vs 2 solo slots). */
  setCoopMode(coop: boolean): void {
    this.coopMode = coop;
  }

  get hasPendingWreck(): boolean {
    return this.wreck !== null;
  }

  /** Cancel the rest of the destruction sequence without resetting cooldowns. */
  clearPendingDelayed(): void {
    this.wreck = null;
  }

  reset(): void {
    this.lastFired.clear();
    for (const history of this.hits) history.reset();
    this.lastGraze = -Infinity;
    this.explosionEnds.length = 0;
    this.procTimesByPilot[0].length = 0;
    this.procTimesByPilot[1].length = 0;
    this.clearPendingDelayed();
  }

  /**
   * Route one tick's events at AudioContext time `now` (seconds).
   * Pass null outside a live wreck. UI and isolated previews omit the frame entirely.
   * The returned object is reused between calls — consume it before the next call.
   */
  route(events: readonly AudioSimEvent[], now: number, frame?: BossWreckFrame | null): SfxRouteResult {
    const res = this.result;
    res.triggers.length = 0;
    res.ducks.length = 0;
    this.pruneExplosions(now);
    this.pruneProcs(now);
    let defeat: AudioSimEvent | undefined;
    let clear: AudioSimEvent | undefined;
    // Reserve this tick's free slots for larger kills without reordering the
    // sim ring or stealing tails from explosions already playing.
    // Also detect paired `glaive_guillotine` + `wpn_chakram` shot events per pilot so the
    // heavy Guillotine cue replaces that pilot's standard chakram shot instead of double-triggering (>3 voices).
    let large = 0;
    let medium = 0;
    let guillotineProcMask = 0;
    let chakramShotMask = 0;
    for (const e of events) {
      if (e.type === 'boss_defeated') defeat = e;
      if (e.type === 'sector_cleared') clear = e;
      if (e.type === 'evolution_proc' && e.kind === 'glaive_guillotine') {
        guillotineProcMask |= 1 << (e.pilot ?? 0);
      } else if (e.type === 'player_shot_fired' && e.weapon === 'wpn_chakram') {
        chakramShotMask |= 1 << (e.pilot ?? 0);
      }
      if (e.type !== 'enemy_destroyed') continue;
      if (e.size === 'large') large++;
      else if (e.size === 'medium') medium++;
    }
    const pairedGuillotineMask = guillotineProcMask & chakramShotMask;
    const timeout = defeat?.kind === 'timeout' || clear?.kind === 'timeout';
    if (frame === null || timeout) this.clearPendingDelayed();
    else if (frame) this.advanceWreck(frame, defeat, clear, now);

    const free = MAX_OVERLAPPING_EXPLOSIONS - this.explosionEnds.length;
    let smallSlots = free - large - medium;
    let mediumSlots = free - large;
    for (const e of events) {
      if (e.type === 'enemy_destroyed' && e.size !== 'large') {
        if (e.size === 'medium' ? mediumSlots-- <= 0 : smallSlots-- <= 0) continue;
      }
      if (e.type === 'boss_defeated' && (frame !== undefined || timeout)) continue;
      if (e.type === 'sector_cleared' && frame && !timeout) continue;
      const pilotBit = 1 << (e.pilot ?? 0);
      // Paired `glaive_guillotine` replaces the same-pilot `wpn_chakram` shot cue (<= 3 voices total).
      if (e.type === 'evolution_proc' && e.kind === 'glaive_guillotine' && (pairedGuillotineMask & pilotBit) !== 0) {
        continue;
      }
      let r = sfxForEvent(e);
      if (e.type === 'player_shot_fired' && e.weapon === 'wpn_chakram' && (pairedGuillotineMask & pilotBit) !== 0 && r !== null) {
        const guillotine = PROC_CUES.get('glaive_guillotine');
        if (guillotine) {
          r = { id: guillotine.id, pitch: guillotine.pitch + r.pitch, gain: guillotine.gain * r.gain };
        }
      }
      if (!r) continue;
      const admitted = this.push(r.id, r.gain, r.pitch, e, now);
      if (admitted && e.type === 'enemy_destroyed') {
        const killTier = e.chain ?? 0;
        if (killTier >= KILL_CRUNCH_MAX_TIER) {
          this.push('kill_crunch_max', 1, 0, e, now);
        } else if (killTier >= KILL_CRUNCH_MIN_TIER) {
          this.push('kill_crunch', 1, 0, e, now);
        }
      }
    }
    return res;
  }

  private resolvePan(def: SfxDef, e: AudioSimEvent): number {
    const hasCenteredStep = def.steps.some((st) => st.pan === 0);
    return e.pan !== undefined
      ? finiteClamp(e.pan, -1, 1, 0)
      : hasCenteredStep
        ? panFromXFx(e.xFx)
        : 0;
  }

  private advanceWreck(
    frame: BossWreckFrame, defeat: AudioSimEvent | undefined, clear: AudioSimEvent | undefined, now: number,
  ): void {
    const { tick, age } = frame;
    if (age === 0 && defeat && !this.wreck) {
      // The sim reuses event slots. Keep only the two pan values, including a centered Core clear.
      this.wreck = {
        tick, age,
        pan: this.resolvePan(this.bank.boss_impact, defeat),
        clearPan: clear ? this.resolvePan(this.bank.sector_clear, clear) : null,
      };
      this.pushResolved('boss_impact', 1, 0, this.wreck.pan, 0, now);
      return;
    }

    const wreck = this.wreck;
    if (!wreck || tick <= wreck.tick || age <= wreck.age) return;
    wreck.tick = tick;
    wreck.age = age;
    // Every fixed step reaches this point, even on a slow render frame. Skip beats
    // missed while audio was unavailable instead of playing a backlog on resume.
    const id = WRECK_BEATS.get(age);
    if (id) this.pushResolved(id, 1, 0, wreck.pan, 0, now);
    if (age === CLEAR_BANNER_AGE && wreck.clearPan !== null) {
      this.pushResolved('sector_clear', 1, 0, wreck.clearPan, 0, now);
    }
    if (age >= CLEAR_BANNER_AGE) this.clearPendingDelayed();
  }

  private push(id: SfxId, gain: number, pitch: number, e: AudioSimEvent, now: number): boolean {
    const def = this.bank[id];
    if (!def) return false;
    return this.pushResolved(id, gain, pitch, this.resolvePan(def, e), e.pilot ?? 0, now, e);
  }

  private pushResolved(id: SfxId, gain: number, pitch: number, pan: number, pilot: number, now: number, event?: AudioSimEvent): boolean {
    const def = this.bank[id];
    if (!def) return false;
    if (event?.type === 'evolution_proc') {
      if (event.kind !== undefined && TEMPO_PROC_KINDS.has(event.kind)) {
        if (!this.admit(id, def, pilot, now, `proc:${event.kind}:${pilot}`, TEMPO_PROC_COOLDOWN_S)) return false;
      } else if (!this.admitProc(pilot, now)) {
        return false;
      }
    } else {
      const cooldownKey =
        event?.type === 'avionics_activated' && (event.kind ?? '').includes('echo')
          ? `avio_echo:${pilot}`
          : undefined;
      if (!this.admit(id, def, pilot, now, cooldownKey)) return false;
    }
    if (event?.type === 'enemy_hit') {
      const repeat = this.hits[pilot]?.contact(event, now);
      if (repeat) {
        gain *= repeat.gain;
        // Opposite detuning keeps synchronized co-op repeats from doubling in unison.
        pitch += pilot === 1 ? -repeat.pitch : repeat.pitch;
      }
    }
    const res = this.result;
    res.triggers.push({
      sfx: id,
      gain: finiteClamp(gain, 0, Infinity, 1),
      pitch: finiteClamp(pitch, -Infinity, Infinity, 0),
      pan: finiteClamp(pan, -1, 1, 0),
      priority: def.priority,
    });
    if (def.duck) res.ducks.push(def.duck);
    return true;
  }

  private admitProc(pilot: number, now: number): boolean {
    const p = pilot === 1 ? 1 : 0;
    const mine = this.procTimesByPilot[p];
    const other = this.procTimesByPilot[p === 0 ? 1 : 0];
    const total = mine.length + other.length;
    if (this.coopMode) {
      if (mine.length >= MAX_PROCS_PER_PILOT_2P || total >= MAX_PROCS_PER_WINDOW) return false;
      mine.push(now);
      return true;
    }
    if (total >= MAX_PROCS_PER_WINDOW) return false;
    mine.push(now);
    return true;
  }

  private admit(
    id: SfxId,
    def: SfxDef,
    pilot: number,
    now: number,
    cooldownKey?: string,
    cooldownOverride?: number,
  ): boolean {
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
    const cooldown = cooldownOverride ?? def.cooldown;
    if (cooldown > 0) {
      const key = cooldownKey ?? (GLOBAL_COOLDOWN_SFX.has(id) ? id : `${id}:${pilot}`);
      const last = this.lastFired.get(key);
      if (last !== undefined && now - last < cooldown - 1e-9) return false;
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
    for (const times of this.procTimesByPilot) {
      let w = 0;
      for (let r = 0; r < times.length; r++) {
        const t = times[r] as number;
        if (now - t < PROC_WINDOW_S - 1e-9) times[w++] = t;
      }
      times.length = w;
    }
  }
}
