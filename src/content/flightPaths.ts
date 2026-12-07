// Fire Sharker v0.6 — Deterministic integer piecewise-spline flight-path library (Toaplan Level Engine §2.1).
//
// Pure authored content: zero imports, zero DOM, zero PixiJS, zero Math.*, zero float literals.
// Headings are Angle1024 (0 = +X right, 256 = +Y down, 512 = -X left, 768 = -Y up); positions are Q24.8 Fx
// (256 = 1 px) on the 270x360 px playfield. Every built-in path spawns off-screen, enters the visible playfield,
// fires on-screen, and leaves the playfield moving outward within FLIGHT_PATH_TOTAL_TICKS_MAX.

/** Minimum leg length in ticks. */
export const FLIGHT_PATH_STEP_TICKS_MIN = 1;
/** Maximum leg length in ticks (6.0 s at 60 Hz). */
export const FLIGHT_PATH_STEP_TICKS_MAX = 360;
/** Maximum total path length in ticks (12.0 s at 60 Hz). */
export const FLIGHT_PATH_TOTAL_TICKS_MAX = 720;
/** Minimum per-leg `speedBps` (25% of the host's base speed). */
export const FLIGHT_PATH_SPEED_BPS_MIN = 2_500;
/** Maximum per-leg `speedBps` (250% of the host's base speed). */
export const FLIGHT_PATH_SPEED_BPS_MAX = 25_000;
/** Reference cruise speed (1 px/tick = 60 px/s) the built-in choreography is authored against. */
export const FLIGHT_PATH_REF_SPEED_FX = 256;

export interface SplineStepDef {
  /** Travel heading in Angle1024 units: 0 = +X right, 256 = +Y down, 512 = -X left, 768 = -Y up. */
  readonly angle1024: number;
  /** Number of 60 Hz ticks this leg lasts (1..360). */
  readonly durationTicks: number;
  /** True while the enemy's weapons are live during this leg. */
  readonly fireActive?: boolean;
  /** Hold position for this leg (the heading still aims the sprite and its guns). */
  readonly pause?: boolean;
  /**
   * Leg speed in basis points of the host's base flight speed (10_000 = 100%).
   * Built-in paths are authored against `FLIGHT_PATH_REF_SPEED_FX`; omit to fly at the host's base speed.
   */
  readonly speedBps?: number;
}

export interface SplinePathDef {
  /** Stable identifier: built-ins match their `FlightPathId` key; imported ROM campaigns use their own ids. */
  readonly id: string;
  /** Spawn X in Q24.8 Fx (256 = 1 px). Omit to use the spawner's column. */
  readonly startXFx?: number;
  /** Spawn Y in Q24.8 Fx. Omit to use the spawner's row. */
  readonly startYFx?: number;
  /** Ordered legs; the path completes when the last leg ends. */
  readonly steps: readonly SplineStepDef[];
}

export const FLIGHT_PATH_IDS = [
  'sweep_right_wave',
  'sweep_left_wave',
  'sweep_right_low',
  'sweep_left_low',
  's_curve_left',
  's_curve_right',
  'pincer_left_to_right',
  'pincer_right_to_left',
  'pincer_dive_left',
  'pincer_dive_right',
  'uturn_left_high',
  'uturn_right_high',
  'uturn_center_left',
  'uturn_center_right',
  'ace_loop_cw',
  'ace_loop_ccw',
  'figure8_patrol_left',
  'figure8_patrol_right',
  'flank_entry_left',
  'flank_entry_right',
  'rear_climb_left',
  'rear_climb_right',
  'bomber_cruise_sweep',
  'bomber_pause_broadside',
  'carrier_launch_left',
  'carrier_launch_right',
  'dive_hook_left',
  'dive_hook_right',
] as const;

export type FlightPathId = (typeof FLIGHT_PATH_IDS)[number];

export const BUILTIN_FLIGHT_PATHS: Readonly<Record<FlightPathId, SplinePathDef>> = {
  // ---- Opening horizontal cross-screen biplane flocks (1.25x) ----
  // Left-edge entry at y=44 px: dips 24 px, rises back, exits right at y=73 px.
  sweep_right_wave: {
    id: 'sweep_right_wave',
    startXFx: -4_096,
    startYFx: 11_264,
    steps: [
      { angle1024: 64, durationTicks: 50, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 50, fireActive: true, speedBps: 12_500 },
      { angle1024: 960, durationTicks: 50, fireActive: true, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 50, fireActive: true, speedBps: 12_500 },
      { angle1024: 64, durationTicks: 60, fireActive: true, speedBps: 12_500 },
    ],
  },
  // Right-edge entry at y=44 px: dips 24 px, rises back, exits left at y=73 px.
  sweep_left_wave: {
    id: 'sweep_left_wave',
    startXFx: 73_216,
    startYFx: 11_264,
    steps: [
      { angle1024: 448, durationTicks: 50, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 50, fireActive: true, speedBps: 12_500 },
      { angle1024: 576, durationTicks: 50, fireActive: true, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 50, fireActive: true, speedBps: 12_500 },
      { angle1024: 448, durationTicks: 60, fireActive: true, speedBps: 12_500 },
    ],
  },
  // Top entry at x=36 px: straight drop, 8-leg quarter turn to the right, low pass at y=214 px, exits right.
  sweep_right_low: {
    id: 'sweep_right_low',
    startXFx: 9_216,
    startYFx: -3_072,
    steps: [
      { angle1024: 256, durationTicks: 90, speedBps: 12_500 },
      { angle1024: 224, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 160, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 96, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 64, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 32, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 56, fireActive: true, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 56, fireActive: true, speedBps: 12_500 },
    ],
  },
  // Top entry at x=234 px: straight drop, 8-leg quarter turn to the left, low pass at y=214 px, exits left.
  sweep_left_low: {
    id: 'sweep_left_low',
    startXFx: 59_904,
    startYFx: -3_072,
    steps: [
      { angle1024: 256, durationTicks: 90, speedBps: 12_500 },
      { angle1024: 288, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 352, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 416, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 448, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 480, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 56, fireActive: true, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 56, fireActive: true, speedBps: 12_500 },
    ],
  },

  // ---- Classic curved S-waves (1.25x) ----
  // Top-center entry: sine with 47 px lobes (left, right, left), exits bottom at x=88 px.
  s_curve_left: {
    id: 's_curve_left',
    startXFx: 34_560,
    startYFx: -3_072,
    steps: [
      { angle1024: 256, durationTicks: 24, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 16, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 36, fireActive: true, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 36, fireActive: true, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 36, fireActive: true, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 90, fireActive: true, speedBps: 12_500 },
    ],
  },
  // Top-center entry: sine with 47 px lobes (right, left, right), exits bottom at x=182 px.
  s_curve_right: {
    id: 's_curve_right',
    startXFx: 34_560,
    startYFx: -3_072,
    steps: [
      { angle1024: 256, durationTicks: 24, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 16, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 36, fireActive: true, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 36, fireActive: true, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 36, fireActive: true, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 90, fireActive: true, speedBps: 12_500 },
    ],
  },

  // ---- Cross-screen pincers (1.5x) ----
  // Left-edge entry at y=80 px: shallow dive that steepens to 45 deg through the center, exits right at y=258 px.
  pincer_left_to_right: {
    id: 'pincer_left_to_right',
    startXFx: -3_072,
    startYFx: 20_480,
    steps: [
      { angle1024: 64, durationTicks: 70, speedBps: 15_000 },
      { angle1024: 96, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 128, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 96, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 64, durationTicks: 50, fireActive: true, speedBps: 15_000 },
    ],
  },
  // Right-edge entry at y=80 px: shallow dive that steepens to 45 deg through the center, exits left at y=258 px.
  pincer_right_to_left: {
    id: 'pincer_right_to_left',
    startXFx: 72_192,
    startYFx: 20_480,
    steps: [
      { angle1024: 448, durationTicks: 70, speedBps: 15_000 },
      { angle1024: 416, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 384, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 416, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 448, durationTicks: 50, fireActive: true, speedBps: 15_000 },
    ],
  },
  // Left-edge entry at y=40 px: curls from a flat run into a vertical dive at x=142 px, exits the bottom.
  pincer_dive_left: {
    id: 'pincer_dive_left',
    startXFx: -3_072,
    startYFx: 10_240,
    steps: [
      { angle1024: 32, durationTicks: 40, speedBps: 15_000 },
      { angle1024: 96, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 160, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 224, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 256, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 256, durationTicks: 90, fireActive: true, speedBps: 15_000 },
    ],
  },
  // Right-edge entry at y=40 px: curls from a flat run into a vertical dive at x=128 px, exits the bottom.
  pincer_dive_right: {
    id: 'pincer_dive_right',
    startXFx: 72_192,
    startYFx: 10_240,
    steps: [
      { angle1024: 480, durationTicks: 40, speedBps: 15_000 },
      { angle1024: 416, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 352, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 288, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 256, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 256, durationTicks: 90, fireActive: true, speedBps: 15_000 },
    ],
  },

  // ---- Graceful U-turn flank loops (1.25x) ----
  // Top entry at x=210 px: 126 px-wide hairpin left (bottom y=76 px), climbs out the top at x=84 px.
  uturn_left_high: {
    id: 'uturn_left_high',
    startXFx: 53_760,
    startYFx: -3_072,
    steps: [
      { angle1024: 256, durationTicks: 30, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 20, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 448, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 576, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 640, durationTicks: 20, speedBps: 12_500 },
      { angle1024: 704, durationTicks: 20, speedBps: 12_500 },
      { angle1024: 768, durationTicks: 40, speedBps: 12_500 },
    ],
  },
  // Top entry at x=60 px: 126 px-wide hairpin right (bottom y=76 px), climbs out the top at x=186 px.
  uturn_right_high: {
    id: 'uturn_right_high',
    startXFx: 15_360,
    startYFx: -3_072,
    steps: [
      { angle1024: 256, durationTicks: 30, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 20, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 64, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 960, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 896, durationTicks: 20, speedBps: 12_500 },
      { angle1024: 832, durationTicks: 20, speedBps: 12_500 },
      { angle1024: 768, durationTicks: 40, speedBps: 12_500 },
    ],
  },
  // Top entry at x=200 px: deep hairpin left (bottom y=118 px), fast 1.5x climb out the top at x=74 px.
  uturn_center_left: {
    id: 'uturn_center_left',
    startXFx: 51_200,
    startYFx: -3_072,
    steps: [
      { angle1024: 256, durationTicks: 64, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 20, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 448, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 576, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 640, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 704, durationTicks: 20, speedBps: 12_500 },
      { angle1024: 768, durationTicks: 120, speedBps: 15_000 },
    ],
  },
  // Top entry at x=70 px: deep hairpin right (bottom y=118 px), fast 1.5x climb out the top at x=196 px.
  uturn_center_right: {
    id: 'uturn_center_right',
    startXFx: 17_920,
    startYFx: -3_072,
    steps: [
      { angle1024: 256, durationTicks: 64, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 20, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 64, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 960, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 896, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 832, durationTicks: 20, speedBps: 12_500 },
      { angle1024: 768, durationTicks: 120, speedBps: 15_000 },
    ],
  },

  // ---- 360 deg Ace figure-8 & barrel loops (1.25x) ----
  // Top entry at x=170 px: 16-leg clockwise barrel loop (r=57 px), breaks right and exits at y=128 px.
  ace_loop_cw: {
    id: 'ace_loop_cw',
    startXFx: 43_520,
    startYFx: -3_072,
    steps: [
      { angle1024: 256, durationTicks: 80, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 448, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 576, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 640, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 704, durationTicks: 18, speedBps: 12_500 },
      { angle1024: 768, durationTicks: 18, speedBps: 12_500 },
      { angle1024: 832, durationTicks: 18, speedBps: 12_500 },
      { angle1024: 896, durationTicks: 18, speedBps: 12_500 },
      { angle1024: 960, durationTicks: 18, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 18, speedBps: 12_500 },
      { angle1024: 64, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 64, durationTicks: 16, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 80, speedBps: 12_500 },
    ],
  },
  // Top entry at x=100 px: 16-leg counter-clockwise barrel loop (r=57 px), breaks left and exits at y=128 px.
  ace_loop_ccw: {
    id: 'ace_loop_ccw',
    startXFx: 25_600,
    startYFx: -3_072,
    steps: [
      { angle1024: 256, durationTicks: 80, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 64, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 960, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 896, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 832, durationTicks: 18, speedBps: 12_500 },
      { angle1024: 768, durationTicks: 18, speedBps: 12_500 },
      { angle1024: 704, durationTicks: 18, speedBps: 12_500 },
      { angle1024: 640, durationTicks: 18, speedBps: 12_500 },
      { angle1024: 576, durationTicks: 18, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 18, speedBps: 12_500 },
      { angle1024: 448, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 18, fireActive: true, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 16, fireActive: true, speedBps: 12_500 },
      { angle1024: 448, durationTicks: 16, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 80, speedBps: 12_500 },
    ],
  },
  // Top-center entry: clockwise loop (left), counter-clockwise loop (right), peels off left at y=137 px.
  figure8_patrol_left: {
    id: 'figure8_patrol_left',
    startXFx: 34_560,
    startYFx: -3_072,
    steps: [
      { angle1024: 256, durationTicks: 72, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 448, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 576, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 640, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 704, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 768, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 832, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 896, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 960, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 64, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 64, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 960, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 896, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 832, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 768, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 704, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 640, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 576, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 448, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 448, durationTicks: 20, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 80, speedBps: 12_500 },
    ],
  },
  // Top-center entry: counter-clockwise loop (right), clockwise loop (left), peels off right at y=137 px.
  figure8_patrol_right: {
    id: 'figure8_patrol_right',
    startXFx: 34_560,
    startYFx: -3_072,
    steps: [
      { angle1024: 256, durationTicks: 72, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 64, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 960, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 896, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 832, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 768, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 704, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 640, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 576, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 448, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 448, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 576, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 640, durationTicks: 12, fireActive: true, speedBps: 12_500 },
      { angle1024: 704, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 768, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 832, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 896, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 960, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 64, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 12, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 20, fireActive: true, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 64, durationTicks: 20, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 80, speedBps: 12_500 },
    ],
  },

  // ---- Rear/side flank ambushes ----
  // Left-edge entry low at y=250 px (1.5x): climbing hook that steepens to vertical, exits the top at x=182 px.
  flank_entry_left: {
    id: 'flank_entry_left',
    startXFx: -3_072,
    startYFx: 64_000,
    steps: [
      { angle1024: 992, durationTicks: 50, fireActive: true, speedBps: 15_000 },
      { angle1024: 960, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 896, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 832, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 768, durationTicks: 130, speedBps: 15_000 },
    ],
  },
  // Right-edge entry low at y=250 px (1.5x): climbing hook that steepens to vertical, exits the top at x=88 px.
  flank_entry_right: {
    id: 'flank_entry_right',
    startXFx: 72_192,
    startYFx: 64_000,
    steps: [
      { angle1024: 544, durationTicks: 50, fireActive: true, speedBps: 15_000 },
      { angle1024: 576, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 640, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 704, durationTicks: 40, fireActive: true, speedBps: 15_000 },
      { angle1024: 768, durationTicks: 130, speedBps: 15_000 },
    ],
  },
  // Bottom entry at x=40 px (1.25x): climbs from behind the player, arches over at y=197 px, dives back out the bottom.
  rear_climb_left: {
    id: 'rear_climb_left',
    startXFx: 10_240,
    startYFx: 95_232,
    steps: [
      { angle1024: 768, durationTicks: 80, speedBps: 12_500 },
      { angle1024: 832, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 896, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 960, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 0, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 64, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 128, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 192, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 90, speedBps: 12_500 },
    ],
  },
  // Bottom entry at x=230 px (1.25x): climbs from behind the player, arches over at y=197 px, dives back out the bottom.
  rear_climb_right: {
    id: 'rear_climb_right',
    startXFx: 58_880,
    startYFx: 95_232,
    steps: [
      { angle1024: 768, durationTicks: 80, speedBps: 12_500 },
      { angle1024: 704, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 640, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 576, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 512, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 448, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 384, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 320, durationTicks: 30, fireActive: true, speedBps: 12_500 },
      { angle1024: 256, durationTicks: 90, speedBps: 12_500 },
    ],
  },

  // ---- Heavy bomber / cruiser patrol arcs ----
  // Left-edge entry at y=60 px (0.75x): five legs steepening from 11 to 34 degrees cross the center, exits right.
  bomber_cruise_sweep: {
    id: 'bomber_cruise_sweep',
    startXFx: -4_096,
    startYFx: 15_360,
    steps: [
      { angle1024: 32, durationTicks: 90, fireActive: true, speedBps: 7_500 },
      { angle1024: 48, durationTicks: 90, fireActive: true, speedBps: 7_500 },
      { angle1024: 64, durationTicks: 90, fireActive: true, speedBps: 7_500 },
      { angle1024: 80, durationTicks: 90, fireActive: true, speedBps: 7_500 },
      { angle1024: 96, durationTicks: 90, fireActive: true, speedBps: 7_500 },
    ],
  },
  // Top entry at x=135 px (0.5x): curves down to (150, 84) px, holds a 2 s broadside, resumes and exits right.
  bomber_pause_broadside: {
    id: 'bomber_pause_broadside',
    startXFx: 34_560,
    startYFx: -3_072,
    steps: [
      { angle1024: 256, durationTicks: 100, speedBps: 5_000 },
      { angle1024: 224, durationTicks: 50, fireActive: true, speedBps: 5_000 },
      { angle1024: 192, durationTicks: 50, fireActive: true, speedBps: 5_000 },
      { angle1024: 160, durationTicks: 120, fireActive: true, pause: true },
      { angle1024: 160, durationTicks: 50, fireActive: true, speedBps: 5_000 },
      { angle1024: 128, durationTicks: 50, fireActive: true, speedBps: 5_000 },
      { angle1024: 96, durationTicks: 50, fireActive: true, speedBps: 5_000 },
      { angle1024: 64, durationTicks: 50, fireActive: true, speedBps: 5_000 },
      { angle1024: 32, durationTicks: 120, speedBps: 5_000 },
    ],
  },
  // Left-edge entry at y=116 px (0.5x): flat carrier cruise with a gentle 5 px swell, exits right.
  carrier_launch_left: {
    id: 'carrier_launch_left',
    startXFx: -6_144,
    startYFx: 29_696,
    steps: [
      { angle1024: 16, durationTicks: 180, fireActive: true, speedBps: 5_000 },
      { angle1024: 0, durationTicks: 180, fireActive: true, speedBps: 5_000 },
      { angle1024: 1008, durationTicks: 180, fireActive: true, speedBps: 5_000 },
      { angle1024: 0, durationTicks: 90, fireActive: true, speedBps: 5_000 },
    ],
  },
  // Right-edge entry at y=116 px (0.5x): flat carrier cruise with a gentle 5 px swell, exits left.
  carrier_launch_right: {
    id: 'carrier_launch_right',
    startXFx: 75_264,
    startYFx: 29_696,
    steps: [
      { angle1024: 496, durationTicks: 180, fireActive: true, speedBps: 5_000 },
      { angle1024: 512, durationTicks: 180, fireActive: true, speedBps: 5_000 },
      { angle1024: 528, durationTicks: 180, fireActive: true, speedBps: 5_000 },
      { angle1024: 512, durationTicks: 90, fireActive: true, speedBps: 5_000 },
    ],
  },

  // ---- Dive-then-breakaway squadrons (1.5x) ----
  // Top entry at x=200 px: 190-tick dive at the player's column, hooks left above the bottom edge, exits left at y=315 px.
  dive_hook_left: {
    id: 'dive_hook_left',
    startXFx: 51_200,
    startYFx: -3_072,
    steps: [
      { angle1024: 272, durationTicks: 60, fireActive: true, speedBps: 15_000 },
      { angle1024: 304, durationTicks: 60, fireActive: true, speedBps: 15_000 },
      { angle1024: 288, durationTicks: 70, fireActive: true, speedBps: 15_000 },
      { angle1024: 320, durationTicks: 16, fireActive: true, speedBps: 15_000 },
      { angle1024: 416, durationTicks: 20, fireActive: true, speedBps: 15_000 },
      { angle1024: 480, durationTicks: 24, speedBps: 15_000 },
      { angle1024: 512, durationTicks: 60, speedBps: 15_000 },
    ],
  },
  // Top entry at x=70 px: 190-tick dive at the player's column, hooks right above the bottom edge, exits right at y=315 px.
  dive_hook_right: {
    id: 'dive_hook_right',
    startXFx: 17_920,
    startYFx: -3_072,
    steps: [
      { angle1024: 240, durationTicks: 60, fireActive: true, speedBps: 15_000 },
      { angle1024: 208, durationTicks: 60, fireActive: true, speedBps: 15_000 },
      { angle1024: 224, durationTicks: 70, fireActive: true, speedBps: 15_000 },
      { angle1024: 192, durationTicks: 16, fireActive: true, speedBps: 15_000 },
      { angle1024: 96, durationTicks: 20, fireActive: true, speedBps: 15_000 },
      { angle1024: 32, durationTicks: 24, speedBps: 15_000 },
      { angle1024: 0, durationTicks: 60, speedBps: 15_000 },
    ],
  },
};

const CUSTOM_PATH_PREFIX = 'custom:';
const CUSTOM_INDEX_PATTERN = /^custom:(\d+)$/;

/** Built-in path lookup by `FlightPathId`. Unknown and prototype keys resolve to `undefined`. */
export function getBuiltinFlightPath(id: string): SplinePathDef | undefined {
  return Object.prototype.hasOwnProperty.call(BUILTIN_FLIGHT_PATHS, id)
    ? BUILTIN_FLIGHT_PATHS[id as FlightPathId]
    : undefined;
}

/**
 * Resolves a spline reference: named built-in ids hit the library, `'custom:N'` indexes the caller's
 * `customPaths` (imported ROM campaigns). Out-of-range, malformed, or unknown references resolve to `undefined`.
 */
export function resolveFlightPath(id: string, customPaths?: readonly SplinePathDef[]): SplinePathDef | undefined {
  if (!id.startsWith(CUSTOM_PATH_PREFIX)) return getBuiltinFlightPath(id);
  const match = CUSTOM_INDEX_PATTERN.exec(id);
  if (match === null || customPaths === undefined) return undefined;
  const index = Number(match[1]);
  return Number.isSafeInteger(index) ? customPaths[index] : undefined;
}
