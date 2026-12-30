/**
 * Fire Sharker — audio layer shared types.
 *
 * The audio layer is a strictly read-only consumer of simulation output. To keep
 * `src/audio/**` decoupled from in-flight sim schemas, it declares its own
 * structural `AudioSimEvent` view of the canonical `SimEvent` union: any canonical
 * event object carrying a matching `type` (plus optional payload fields) is
 * assignable to it.
 */

import type { TrackId, UiCueType } from '@content/types';
export type { TrackId, UiCueType } from '@content/types';

// ---------------------------------------------------------------------------
// Sim → Audio events
// ---------------------------------------------------------------------------

/** Canonical `SimEvent['type']` values the audio layer reacts to. */
export type AudioSimEventType =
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
  | 'boon_picked'
  | 'hammer_picked'
  | 'boss_enrage'
  | 'boss_wind_cue'
  | 'player_chilled'
  | 'beam_cancelled'
  | 'miniboss_warning'
  | 'victory_flyoff'
  | 'sector_start'
  | 'aoe_pulse'
  | 'squadron_wiped';

export type AudioEventType = AudioSimEventType | UiCueType;

export type ExplosionSize = 'small' | 'medium' | 'large';

/**
 * Structural, read-only view of a canonical `SimEvent` (or UI cue).
 * All payload fields are optional so every canonical union member is assignable.
 */
export interface AudioSimEvent {
  readonly type: AudioEventType;
  /** Pilot index (0 = P1, 1 = P2). */
  readonly pilot?: number;
  /** Weapon id for `player_shot_fired` / `weapon_swapped` (e.g. `wpn_spread`). */
  readonly weapon?: string;
  /** `enemy_hit`: true when the hit landed on armor (dull ping) vs exposed core (crunch). */
  readonly armored?: boolean;
  /** `enemy_destroyed`: explosion class. */
  readonly size?: ExplosionSize;
  /**
   * Sub-kind payload. `pickup_collected`: pickup kind (`power`, `medal`, `bomb`, `shield`, ...).
   * Known values: `evolution_proc` → `'arc_chain' | 'napalm_ignite' | 'flak_burst' |
   * 'backdraft' | 'buckshot' | 'rail_pierce' | 'wildfire_arc'`; `wingman_fired` → `'flank_turrets' |
   * 'micro_missile' | 'point_defense'`; `boss_attack_cue` → `'beam_charge' | 'beam_fire' |
   * 'shutter_clang' | 'mine_deploy'`; `avionics_activated` → `'afterburner' | 'drone_focus'`;
   * `bomb_detonated` → `'score_emp' | 'napalm_barrage' | 'standard'`; `weapon_level_up` → `'level' | 'max'`;
   * `power_pickup` → `'substep' | 'substep_near' | 'surplus'`; `aoe_pulse` → `'inferno_blast' |
   * 'volt_blast' | 'breach_blast' | 'buckshot_blast'`.
   */
  readonly kind?: string;
  /** `pickup_collected` (medal): current medal-chain index → climbing bell pitch; `enemy_hit`: weaponLevel. */
  readonly chain?: number;
  /** Numeric payload (e.g., `weaponLevel` on `player_shot_fired`/`weapon_level_up`/`weapon_level_down`, score on `power_pickup`). */
  readonly value?: number;
  /** Optional world-space Q24.8 x coordinate. */
  readonly xFx?: number;
  /** Optional world-space Q24.8 y coordinate. */
  readonly yFx?: number;
  /** Optional stereo hint in `[-1, 1]` (derived from screen x by the caller). */
  readonly pan?: number;
}

// ---------------------------------------------------------------------------
// Synth patches
// ---------------------------------------------------------------------------

/** The 8 YM2612 operator routing algorithms. */
export type YmAlgorithm = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
/** YM2612 OP1 self-feedback level (0 = off … 7 = 4π, noise-like). */
export type FmFeedback = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/**
 * One YM2612-style operator. Envelope times are "60 dB fall" times in seconds
 * (the chip's envelope is linear in dB, i.e. exponential in amplitude).
 */
export interface FmOperatorSpec {
  /** Frequency multiple: 0 = ×0.5, 1..15 = ×n (YM2612 MUL). */
  readonly mul: number;
  /** Detune step −3..+3 (YM2612 DT1, a few cents per step). */
  readonly dt: number;
  /** Total level attenuation 0..127 in 0.75 dB steps (YM2612 TL). */
  readonly tl: number;
  /** Attack time to full level, seconds (0 = instant). */
  readonly attack: number;
  /** First decay (D1R) 60 dB fall time, seconds (0 = jump straight to sustain level). */
  readonly decay: number;
  /** Sustain level 0..15 in 3 dB steps (YM2612 SL; 15 = −93 dB). */
  readonly sl: number;
  /** Second decay (D2R) 60 dB fall time during sustain, seconds (0 = hold). */
  readonly sustainDecay: number;
  /** Release (RR) 60 dB fall time, seconds. */
  readonly release: number;
}

export interface PitchSweepSpec {
  /** Initial pitch offset in semitones (positive = drops to the note, negative = rises). */
  readonly semitones: number;
  /** Exponential time constant in seconds. */
  readonly time: number;
}

export interface VibratoSpec {
  readonly rate: number;
  readonly cents: number;
  /** Delay before vibrato fades in, seconds. */
  readonly delay: number;
}

export interface FmPatch {
  readonly kind: 'fm';
  readonly name: string;
  readonly alg: YmAlgorithm;
  readonly fb: FmFeedback;
  /** OP1 (feedback op), OP2, OP3, OP4 — routed per `alg`. */
  readonly ops: readonly [FmOperatorSpec, FmOperatorSpec, FmOperatorSpec, FmOperatorSpec];
  /** Linear output gain. */
  readonly gain: number;
  readonly pitchSweep?: PitchSweepSpec;
  readonly vibrato?: VibratoSpec;
}

/** SN76489 PSG generator modes (16-bit Sega LFSR variant for noise). */
export type PsgMode = 'white' | 'periodic' | 'square';
/** SN76489 noise clock rate bits (`ctrl & 0x03`: 0=/512, 1=/1024, 2=/2048, 3=Tone2 or /512 fallback). */
export type PsgNoiseRate = 0 | 1 | 2 | 3;

export interface PsgPatch {
  readonly kind: 'psg';
  readonly name: string;
  readonly mode: PsgMode;
  /**
   * Fixed noise clock divider: shift rate = 3_579_545 / (32 × divider) Hz.
   * Omit to track the played note (periodic noise period = 16 shifts).
   */
  readonly divider?: number;
  readonly attack: number;
  /** 60 dB decay time, seconds (rendered through the PSG's 16-step 2 dB volume ladder). */
  readonly decay: number;
  /** Sustain attenuation 0..15 in 2 dB PSG steps (15 = off). */
  readonly sustain: number;
  readonly release: number;
  readonly gain: number;
  readonly pitchSweep?: PitchSweepSpec;
}

export type SynthPatch = FmPatch | PsgPatch;

// ---------------------------------------------------------------------------
// SFX
// ---------------------------------------------------------------------------

export type SfxId =
  | 'shot_shark'
  | 'shot_spread'
  | 'shot_flame'
  | 'shot_beam'
  | 'shot_seeker'
  | 'shot_flamer'
  | 'shot_chakram'
  | 'shot_spread_hi'
  | 'shot_flame_hi'
  | 'shot_beam_hi'
  | 'shot_seeker_hi'
  | 'shot_flamer_hi'
  | 'shot_chakram_hi'
  | 'shot_spread_max'
  | 'shot_flame_max'
  | 'shot_beam_max'
  | 'shot_seeker_max'
  | 'shot_flamer_max'
  | 'shot_chakram_max'
  | 'wingman_shot'
  | 'wingman_flank_dart'
  | 'wingman_missile_launch'
  | 'wingman_pd_zap'
  | 'weapon_swap'
  | 'avionics'
  | 'avio_afterburner_dash'
  | 'avio_drone_focus'
  | 'avio_stasis'
  | 'module_dive_planes'
  | 'module_flywheel'
  | 'module_breakaway'
  | 'module_reserve_pump'
  | 'sovereign_guard'
  | 'trophy_unlock'
  | 'trophy_trigger'
  | 'retrofit_reroll'
  | 'hazard_eruption'
  | 'hazard_sonar'
  | 'hazard_laser'
  | 'bomb_launch'
  | 'bomb_detonate'
  | 'bomb_score_emp'
  | 'bomb_napalm_barrage'
  | 'deathbomb_save'
  | 'shield_shatter'
  | 'shield_ready'
  | 'player_death'
  | 'player_respawn'
  | 'beacon_spawn'
  | 'beacon_touch'
  | 'graze'
  | 'hit_armored'
  | 'hit_core'
  | 'kill_crunch'
  | 'kill_crunch_max'
  | 'aoe_inferno_blast'
  | 'aoe_volt_blast'
  | 'aoe_breach_blast'
  | 'aoe_buckshot_blast'
  | 'explode_small'
  | 'explode_medium'
  | 'explode_large'
  | 'proc_arc_chain'
  | 'proc_napalm_ignite'
  | 'proc_flak_burst'
  | 'proc_wildfire_arc'
  | 'chakram_catch'
  | 'evol_buckshot_blast'
  | 'evol_rail_pierce'
  | 'evol_backdraft_burst'
  | 'boss_warning'
  | 'boss_spawn'
  | 'boss_hardpoint'
  | 'boss_armor_break'
  | 'boss_phase_shift'
  | 'boss_enrage'
  | 'boss_wind_cue'
  | 'boss_attack_cue'
  | 'boss_beam_charge'
  | 'boss_beam_fire'
  | 'boss_shutter_clang'
  | 'boss_mine_deploy'
  | 'boss_defeat_chain'
  | 'boss_impact'
  | 'boss_blast_1'
  | 'boss_blast_2'
  | 'boss_blast_3'
  | 'boss_blast_4'
  | 'boss_reactor'
  | 'player_chilled'
  | 'sector_start'
  | 'miniboss_caution'
  | 'victory_flyoff'
  | 'pickup_power'
  | 'pickup_power_near'
  | 'pickup_power_surplus'
  | 'weapon_level_up'
  | 'weapon_level_up_hi'
  | 'weapon_level_max'
  | 'weapon_level_down'
  | 'pickup_bomb'
  | 'pickup_shield'
  | 'pickup_generic'
  | 'medal_chain'
  | 'medal_missed'
  | 'extend'
  | 'retrofit_open'
  | 'retrofit_select'
  | 'boon_picked'
  | 'hammer_picked'
  | 'sector_retreat'
  | 'sector_clear'
  | 'ui_nav'
  | 'ui_confirm'
  | 'ui_cancel'
  | 'ui_error'
  | 'ui_threat_select';

export type SfxCategory =
  | 'shot'
  | 'graze'
  | 'hit'
  | 'explosion'
  | 'proc'
  | 'alert'
  | 'pickup'
  | 'system'
  | 'ui';

export interface SfxStep {
  readonly patch: string;
  /** MIDI note number. */
  readonly note: number;
  /** Offset from trigger time, seconds. */
  readonly at: number;
  /** Key-on duration, seconds (release tail follows). */
  readonly dur: number;
  readonly vel: number;
  readonly pan: number;
}

export interface DuckSpec {
  /** Music attenuation in dB (negative). */
  readonly db: number;
  /** Hold time in seconds before recovering. */
  readonly hold: number;
}

export interface SfxDef {
  readonly id: SfxId;
  /** 0..10; priority 10 voices are never stolen. */
  readonly priority: number;
  readonly category: SfxCategory;
  /** Minimum retrigger interval, seconds (per pilot). */
  readonly cooldown: number;
  readonly duck?: DuckSpec;
  readonly steps: readonly SfxStep[];
}

// ---------------------------------------------------------------------------
// Music
// ---------------------------------------------------------------------------

export interface DrumHit {
  readonly patch: string;
  readonly note: number;
  readonly vel: number;
}

export interface TrackChannel {
  /** Music voice 0..5 (FM) or 6 (PSG). */
  readonly channel: number;
  /** Default patch for note tokens. */
  readonly patch: string;
  /** Channel velocity scale 0..1. */
  readonly volume: number;
  readonly pan: number;
  /** Drum-token map (e.g. `k`, `s`, `H`) for percussion channels. */
  readonly drums?: Readonly<Record<string, DrumHit>>;
}

/**
 * A section of `bars` bars. Each pattern is a whitespace-separated token list with
 * exactly `bars × stepsPerBar` steps (`|` separators are ignored; default 16 sixteenths):
 * `D4` / `F#4` / `Bb3` note-on (suffix `!` = accent), `-` hold, `.` rest/release,
 * or a drum token from the channel's `drums` map.
 */
export interface TrackSection {
  readonly name: string;
  readonly bars: number;
  readonly patterns: Readonly<Partial<Record<number, string>>>;
  /** Optional per-channel patch overrides for this section. */
  readonly channelPatches?: Readonly<Partial<Record<number, string>>>;
}

export type TrackLoopMode = 'loop' | 'once';
export type TrackStepsPerBar = 12 | 16;

export interface TrackData {
  readonly id: TrackId;
  readonly title: string;
  readonly bpm: number;
  readonly key: string;
  /** Steps per bar: 16 (4/4 sixteenths, default) or 12 (12/8 triplet feel). */
  readonly stepsPerBar?: TrackStepsPerBar;
  /** `'loop'` (default) repeats `loop` sections forever; `'once'` plays through and stops. */
  readonly loopMode?: TrackLoopMode;
  /** Optional track to start automatically after a `'once'` track finishes. */
  readonly thenTrack?: TrackId;
  readonly channels: readonly TrackChannel[];
  /** Played once. */
  readonly intro: readonly TrackSection[];
  /** Looped forever after the intro (or played once if `loopMode === 'once'`). */
  readonly loop: readonly TrackSection[];
}

/**
 * Tick-accurate YM2612 + SN76489 register-stream track (used by the authentic
 * 1990 Fire Shark Mega Drive Classic OST).
 */
export interface FmStreamTrackDef {
  readonly kind: 'stream';
  readonly id: TrackId;
  readonly title: string;
  readonly key: string;
  /** Exact YM2612 Timer-A tick rate in Hz (58.9734 Hz on PAL Mega Drive 7,600,489 Hz with 0x24=0x20, 0x25=0x01 -> TA=129). */
  readonly tickRateHz: number;
  /** `'loop'` (default) wraps `loopEndTick -> loopStartTick`; `'once'` plays through and stops. */
  readonly loopMode?: TrackLoopMode;
  /** Optional track to start automatically after a `'once'` track finishes. */
  readonly thenTrack?: TrackId;
  /** Tick index where the loop restarts (`0 <= loopStartTick < loopEndTick`). */
  readonly loopStartTick: number;
  /** Exclusive end tick of the track / loop cycle. */
  readonly loopEndTick: number;
  /** Patch names referenced by `patchIdx` in `fmNotes`. */
  readonly patchTable: readonly string[];
  /**
   * Compact packed FM note events: flat groups of 6 integers
   * `[tick, durTicks, channel(0..5), patchIdx, midiCents(Math.round(midi * 100)), panQ(-100..100)]`.
   */
  readonly fmNotes: readonly number[];
  /**
   * Optional live FM pitch-bend / vibrato updates without retriggering envelopes:
   * flat groups of 3 integers `[tick, channel(0..5), midiCents]`.
   */
  readonly fmBends?: readonly number[];
  /**
   * Optional SN76489 PSG3 white-noise drum bursts:
   * flat groups of 2 integers `[tick, envIdx]` indexing `psgEnvelopes`.
   */
  readonly psgNoise?: readonly number[];
  /**
   * SN76489 PSG3 attenuation envelopes indexed by `envIdx` in `psgNoise`.
   * Each envelope is flat pairs `[offsetTick, att(0..15), ...]`.
   */
  readonly psgEnvelopes?: readonly (readonly number[])[];
  /**
   * Optional initial SN76489 PSG3 noise control byte (`0xE0..0xE7`).
   * Bit 2 = white(1) / periodic(0); bits 0..1 = rate (`0`: /512, `1`: /1024, `2`: /2048, `3`: Tone2 or /512 fallback).
   * Defaults to `0xE7` (white noise, rate 3 -> `/512` fallback when Tone2 is unused).
   */
  readonly psgNoiseControl?: number;
  /**
   * Optional mid-track SN76489 PSG3 noise control writes (`0xE0..0xE7`):
   * flat groups of 2 integers `[tick, ctrl]`.
   */
  readonly psgNoiseControls?: readonly number[];
}

/** Canonical union for FM track definitions used by `tracks/registry.ts`. */
export type FmTrackDef = TrackData | FmStreamTrackDef;

/** Narrow a `FmTrackDef` to a tick-accurate `FmStreamTrackDef`. */
export function isStreamTrack(track: FmTrackDef): track is FmStreamTrackDef {
  return 'kind' in track && track.kind === 'stream';
}

/** Explicit streaming override for a `TrackId` (`.ogg` with optional `.m4a` fallback URLs). */
export interface OggTrackOverride {
  readonly url: string;
  readonly fallbackUrls?: readonly string[];
  readonly loop?: boolean;
  readonly loopStartSec?: number;
  readonly loopEndSec?: number;
  /** Linear gain multiplier for this streaming track (`[0, 1.5]`, defaults to `1`). */
  readonly gain?: number;
  readonly onended?: () => void;
}

// ---------------------------------------------------------------------------
// Worklet protocol
// ---------------------------------------------------------------------------

export const FM_PROCESSOR_NAME = 'fire-sharker-fm';

/** `time` is AudioContext time in seconds; `<= currentTime` (e.g. 0) means "now". */
export type WorkletInMessage =
  | {
      readonly type: 'noteOn';
      readonly time: number;
      readonly channel: number;
      readonly patch: string;
      readonly note: number;
      readonly velocity: number;
      /** Core pattern notes pair their scheduled key-off with this attack. */
      readonly generation?: number;
      readonly pan?: number;
      /** Optional auto key-off after this many seconds. */
      readonly duration?: number;
    }
  | { readonly type: 'noteOff'; readonly time: number; readonly channel: number; readonly generation?: number }
  | {
      readonly type: 'pitch';
      readonly time: number;
      readonly channel: number;
      /** Exact fractional MIDI note number (e.g. `67.10` for G4 +10c). */
      readonly note: number;
    }
  | {
      readonly type: 'psgNoise';
      readonly time: number;
      /** SN76489 attenuation 0..15 (0 = max, 15 = silent). */
      readonly att: number;
      /**
       * Optional SN76489 noise control byte (`0xE0..0xE7`): bit 2 = white(1)/periodic(0),
       * bits 0..1 = rate (`0`: /512, `1`: /1024, `2`: /2048, `3`: Tone2 or /512 fallback).
       */
      readonly ctrl?: number;
      /** Optional SN76489 noise rate (`0`: /512, `1`: /1024, `2`: /2048, `3`: Tone2 or /512 fallback). */
      readonly noiseRate?: PsgNoiseRate;
      /** Optional SN76489 clock divider in `/32` units (default 16 = `/512`, ~6,991.3 Hz). */
      readonly divider?: number;
      /** Optional periodic noise mode (default false = white noise). */
      readonly periodic?: boolean;
      /** Optional linear output gain (default 0.42). */
      readonly gain?: number;
      /** Optional stereo pan in `[-1, 1]`. */
      readonly pan?: number;
    }
  | {
      readonly type: 'registerPatches';
      readonly patches: Readonly<Record<string, SynthPatch>>;
    }
  | {
      readonly type: 'sfxTrigger';
      readonly time: number;
      readonly sfx: SfxId;
      readonly gain: number;
      /** Transpose in semitones. */
      readonly pitch: number;
      readonly pan: number;
    }
  | { readonly type: 'setMix'; readonly music: number; readonly sfx: number }
  | {
      readonly type: 'allNotesOff';
      readonly scope: 'music' | 'sfx' | 'all';
      /** Also drop not-yet-due queued events (prevents burst notes on resume). */
      readonly clearQueue: boolean;
    }
  | { readonly type: 'batch'; readonly messages: readonly WorkletInMessage[] };
