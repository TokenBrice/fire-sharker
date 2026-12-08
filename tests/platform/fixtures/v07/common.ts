// Shared building blocks for the v0.7 legacy save fixtures. Every value is a literal so the
// fixtures are byte-stable across runs (`updatedAtIso` is frozen, no `Date`/`Math.random`).
import type { UserSettingsSave } from '../../../../src/content/saveTypes';
import type { ResolvedPilotLoadout } from './legacySchema';

/** Every one of the 14 settings differs from the v0.7 `storageV4` defaults. */
export function buildCustomSettings(): UserSettingsSave {
  return {
    alwaysShowHitbox: true,
    screenShake: 'reduced',
    reducedFlash: true,
    colorBlindMode: 'tritanopia',
    audioAlertBanners: false,
    defaultAutofire: false,
    stickDeadzone: 0.33,
    masterVolume: 0.55,
    musicVolume: 0.2,
    sfxVolume: 0.65,
    muted: true,
    graphicsQuality: 'balanced',
    displayScaleMode: 'integer',
    keyBindings: {
      p1_fire: ['KeyZ', 'Space', 'ShiftLeft'],
      p1_bomb: ['KeyX', 'KeyC'],
      pause: ['Escape', 'KeyP'],
    },
  } satisfies UserSettingsSave;
}

/**
 * `buildCustomSettings()` as `storageV4` decodes it (v0.8 merge): the legacy saves predate the v0.8
 * fields, so `playerFireOpacity` takes its 100% default and the scale-policy revision is stamped. The
 * explicit `'integer'` scale choice is kept (only the old `'sharp_fit'` default migrates to `'auto'`).
 */
export function buildDecodedCustomSettings(): UserSettingsSave {
  return { ...buildCustomSettings(), playerFireOpacity: 1, displayScaleModeRev: 1, crtMode: 'off' /* c1 */ };
}

/** `chassis_balanced` + `wpn_spread` exactly as `resolvePilotLoadout` materializes it for the sim. */
export function buildResolvedLoadout(overrides: Partial<ResolvedPilotLoadout> = {}): ResolvedPilotLoadout {
  return {
    airframeId: 'chassis_balanced',
    primaryWeaponId: 'wpn_spread',
    primaryEvolutionId: null,
    secondaryWeaponId: null,
    secondaryEvolutionId: null,
    shieldCore: null,
    wingman: null,
    ordnance: null,
    avionics: null,
    weaponMasteryBps: 0,
    primaryMasteryBps: 0,
    secondaryMasteryBps: 0,
    primaryMasteryFlags: 0,
    secondaryMasteryFlags: 0,
    verticalDpsBonusBps: 0,
    capacitorRateBonusBps: 0,
    grazeCapacitorDrawbackBps: 0,
    maxShieldCharges: 1,
    startingBombs: 1,
    maxBombs: 2,
    moveSpeedFx: 640,
    focusSpeedFx: 320,
    swapRampTicks: 15,
    avionicsCooldownTicks: 0,
    activeKind: 'none',
    dashTicks: 0,
    dashSpeedFx: 0,
    droneFocusDurationTicks: 0,
    droneFocusResetsWingmanCooldown: false,
    bombBossDamageCapSub: 60_000,
    empBulletCap: 50,
    empSalvagePerBullet: 0,
    empOrdnanceSalvage: 0,
    powerRetentionSubProgressBps: 0,
    powerRetentionDropsShard: false,
    shatterLockoutTicks: 180,
    shatterClearsOrdnance: false,
    shatterRamBoost: false,
    wingmanKind: 'none',
    ordnanceKind: 'none',
    medalTractorRadiusFx: 0,
    medalTractorPullMask: 0,
    flags: 0,
    ...overrides,
  };
}

export const FIXTURE_TIMESTAMPS = {
  v1UpdatedAtIso: '2026-01-15T09:30:00.000Z',
  v2UpdatedAtIso: '2026-03-02T18:45:00.000Z',
  v3UpdatedAtIso: '2026-05-20T12:00:00.000Z',
  legacyV04V3UpdatedAtIso: '2026-04-01T08:15:00.000Z',
  checkpointSavedAtIso: '2026-05-21T22:10:00.000Z',
  futureV5UpdatedAtIso: '2027-03-01T00:00:00.000Z',
} as const;
