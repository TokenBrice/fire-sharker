// Fire Sharker v0.4 — shared Settings panel (Pause + Title Options overlay).
//
// Every setting is ONE spatial-nav row adjusted with ←/→ (gamepad D-pad / keyboard arrows) and toggled /
// cycled with confirm. Includes `AUDIO ALERT BANNERS` (`audioAlertBanners`) alongside `REDUCED FLASH` and
// `COLOR-BLIND`.
import type { GameActions } from '@app/hudStore';
import type { ColorBlindMode, DisplayScaleMode, GraphicsQuality, ScreenShakeMode, UserSettingsSave } from '@content/saveTypes';
import type { FocusNavItemProps } from '../nav/useFocusNav';
import { PRECISION_DODGE_DESC, PRECISION_DODGE_KEYS, PRECISION_DODGE_LABEL } from '../format';
import { Icon, cx } from '../kit';

export type SettingKey =
  | 'sound'
  | 'master'
  | 'music'
  | 'sfx'
  | 'graphics'
  | 'scaling'
  | 'hitbox'
  | 'shake'
  | 'flash'
  | 'fireOpacity'
  | 'audioAlerts'
  | 'colorblind';

export const SETTING_ROWS: readonly SettingKey[] = [
  'sound',
  'master',
  'music',
  'sfx',
  'graphics',
  'scaling',
  'hitbox',
  'shake',
  'flash',
  'fireOpacity',
  'audioAlerts',
  'colorblind',
];
export const SETTINGS_ROW_COUNT = SETTING_ROWS.length;

const GRAPHICS_CYCLE: readonly GraphicsQuality[] = ['auto', 'high', 'balanced', 'retro'];
const SCALING_CYCLE: readonly DisplayScaleMode[] = ['auto', 'sharp_fit', 'integer'];
const SHAKE_CYCLE: readonly ScreenShakeMode[] = ['full', 'reduced', 'off'];
const COLOR_CYCLE: readonly ColorBlindMode[] = ['off', 'deuteranopia', 'protanopia', 'tritanopia', 'high_contrast'];
export const VOLUME_STEP = 0.1;

/** Test ids per row (`pause-*` on Pause, `options-*` on Title). */
const ROW_TESTID: Readonly<Record<SettingKey, string>> = {
  sound: 'mute',
  master: 'master',
  music: 'music',
  sfx: 'sfx',
  graphics: 'graphics',
  scaling: 'scaling',
  hitbox: 'hitbox',
  shake: 'shake',
  flash: 'flash',
  fireOpacity: 'fire-opacity',
  audioAlerts: 'audio-alerts',
  colorblind: 'colorblind',
};

const ROW_LABEL: Readonly<Record<SettingKey, string>> = {
  sound: 'SOUND',
  master: 'MASTER',
  music: 'MUSIC',
  sfx: 'SFX',
  graphics: 'GRAPHICS',
  scaling: 'SCALING',
  hitbox: 'ALWAYS SHOW HITBOX',
  shake: 'SCREEN SHAKE',
  flash: 'REDUCED FLASH',
  fireOpacity: 'PLAYER FIRE OPACITY',
  audioAlerts: 'AUDIO ALERT BANNERS',
  colorblind: 'COLOR-BLIND',
};

const ROW_TITLE: Partial<Readonly<Record<SettingKey, string>>> = {
  hitbox: `Always show ship hitbox (also visible while holding ${PRECISION_DODGE_LABEL}: ${PRECISION_DODGE_DESC})`,
};

const VOLUME_KEY: Partial<Record<SettingKey, 'masterVolume' | 'musicVolume' | 'sfxVolume'>> = {
  master: 'masterVolume',
  music: 'musicVolume',
  sfx: 'sfxVolume',
};

const stepList = <T,>(list: readonly T[], cur: T, dir: -1 | 1): T => {
  const i = list.indexOf(cur);
  return list[(((i < 0 ? 0 : i) + dir) % list.length + list.length) % list.length] ?? cur;
};

export const stepVolume = (v: number, dir: -1 | 1): number => Math.round(Math.min(1, Math.max(0, v + dir * VOLUME_STEP)) * 10) / 10;

export const stepFireOpacity = (v: number, dir: -1 | 1): number =>
  Math.round(Math.min(1, Math.max(0.5, v + dir * VOLUME_STEP)) * 10) / 10;

/** ←/→ adjustment for one row (pure). `null` = no change (e.g. volume already at a bound). */
export function adjustSetting(s: UserSettingsSave, key: SettingKey, dir: -1 | 1): Partial<UserSettingsSave> | null {
  const vk = VOLUME_KEY[key];
  if (vk !== undefined) {
    const next = stepVolume(s[vk], dir);
    return next === s[vk] ? null : { [vk]: next };
  }
  switch (key) {
    case 'sound':
      return { muted: !s.muted };
    case 'graphics':
      return { graphicsQuality: stepList(GRAPHICS_CYCLE, s.graphicsQuality, dir) };
    case 'scaling':
      return { displayScaleMode: stepList(SCALING_CYCLE, s.displayScaleMode, dir) };
    case 'hitbox':
      return { alwaysShowHitbox: !s.alwaysShowHitbox };
    case 'flash':
      return { reducedFlash: !s.reducedFlash };
    case 'fireOpacity': {
      const cur = s.playerFireOpacity ?? 1;
      const next = stepFireOpacity(cur, dir);
      return next === cur ? null : { playerFireOpacity: next };
    }
    case 'audioAlerts':
      return { audioAlertBanners: !s.audioAlertBanners };
    case 'shake':
      return { screenShake: stepList(SHAKE_CYCLE, s.screenShake, dir) };
    case 'colorblind':
      return { colorBlindMode: stepList(COLOR_CYCLE, s.colorBlindMode, dir) };
    default:
      return null;
  }
}

/** Confirm / click on a row: toggles and cycles forward; volume rows step up (wrapping 100% → 0%). */
export function activateSetting(s: UserSettingsSave, key: SettingKey): Partial<UserSettingsSave> | null {
  const vk = VOLUME_KEY[key];
  if (vk !== undefined) return { [vk]: s[vk] >= 1 ? 0 : stepVolume(s[vk], 1) };
  if (key === 'fireOpacity') {
    const cur = s.playerFireOpacity ?? 1;
    return { playerFireOpacity: cur >= 1 ? 0.5 : stepFireOpacity(cur, 1) };
  }
  return adjustSetting(s, key, 1);
}

function rowValue(s: UserSettingsSave, key: SettingKey): { readonly text: string; readonly on: boolean; readonly pct?: number } {
  const vk = VOLUME_KEY[key];
  if (vk !== undefined) {
    const pct = Math.round(s[vk] * 100);
    return { text: `${pct}%`, on: pct > 0 && !s.muted, pct };
  }
  switch (key) {
    case 'sound':
      return { text: s.muted ? 'MUTED' : 'ON', on: !s.muted };
    case 'graphics':
      return { text: s.graphicsQuality.toUpperCase(), on: s.graphicsQuality !== 'retro' };
    case 'scaling':
      return { text: s.displayScaleMode.replace('_', ' ').toUpperCase(), on: true };
    case 'hitbox':
      return { text: s.alwaysShowHitbox ? 'ON' : 'OFF', on: s.alwaysShowHitbox };
    case 'flash':
      return { text: s.reducedFlash ? 'ON' : 'OFF', on: s.reducedFlash };
    case 'fireOpacity': {
      const pct = Math.round((s.playerFireOpacity ?? 1) * 100);
      return { text: `${pct}%`, on: true, pct };
    }
    case 'audioAlerts':
      return { text: s.audioAlertBanners ? 'ON' : 'OFF', on: s.audioAlertBanners };
    case 'shake':
      return { text: s.screenShake.toUpperCase(), on: s.screenShake !== 'off' };
    case 'colorblind':
      return { text: s.colorBlindMode.replace('_', ' ').toUpperCase(), on: s.colorBlindMode !== 'off' };
    default:
      return { text: '', on: false };
  }
}

export interface SettingsPanelProps {
  readonly settings: UserSettingsSave;
  readonly actions: Pick<GameActions, 'updateSettings' | 'playUiCue'>;
  /** Nav props for row `i` (0..SETTINGS_ROW_COUNT-1). */
  readonly nav: (row: number) => FocusNavItemProps;
  /** Test-id prefix: `pause` keeps `pause-mute` / `pause-hitbox` / … hooks. */
  readonly idPrefix: 'pause' | 'options';
  readonly className?: string;
}

/** Apply a patch with the cabinet cue (shared by row clicks, ←/→ and the mouse steppers). */
export function applySetting(actions: SettingsPanelProps['actions'], patch: Partial<UserSettingsSave> | null): boolean {
  if (patch === null) {
    actions.playUiCue('ui_error');
    return false;
  }
  actions.playUiCue('ui_nav');
  actions.updateSettings(patch);
  return true;
}

export function SettingsPanel(p: SettingsPanelProps) {
  const s = p.settings;
  return (
    <div className={cx('fs-settings-panel', p.className)} role="group" aria-label="Settings">
      {SETTING_ROWS.map((key, row) => {
        const nav = p.nav(row);
        const v = rowValue(s, key);
        const isVolume = VOLUME_KEY[key] !== undefined;
        const isSlider = isVolume || key === 'fireOpacity';
        const isToggle = key === 'sound' || key === 'hitbox' || key === 'flash' || key === 'audioAlerts';
        const head = row === 0 ? 'AUDIO' : row === 4 ? 'DISPLAY & ACCESSIBILITY' : null;
        return (
          <div key={key} className="fs-settings-group" data-group-head={head ?? undefined}>
            {head !== null && <span className="fs-settings-head">{head}</span>}
            <div
              ref={nav.ref}
              tabIndex={nav.tabIndex}
              onFocus={nav.onFocus}
              onPointerMove={nav.onPointerMove}
              data-nav-index={nav['data-nav-index']}
              data-focused={nav['data-focused']}
              data-nav-zone={nav['data-nav-zone']}
              data-testid={`${p.idPrefix}-${ROW_TESTID[key]}`}
              data-setting={key}
              className={cx('fs-setting-row', isVolume && 'is-volume', v.on && 'is-on', isVolume && s.muted && 'is-muted')}
              role={isSlider ? 'slider' : isToggle ? 'switch' : 'button'}
              aria-label={ROW_LABEL[key]}
              title={ROW_TITLE[key]}
              aria-checked={isToggle ? v.on : undefined}
              aria-valuemin={isSlider ? (key === 'fireOpacity' ? 50 : 0) : undefined}
              aria-valuemax={isSlider ? 100 : undefined}
              aria-valuenow={isSlider ? v.pct : undefined}
              aria-valuetext={isSlider ? v.text : undefined}
              onClick={() => applySetting(p.actions, activateSetting(s, key))}
            >
              <span className="fs-setting-label">
                {key === 'sound' && <Icon name={s.muted ? 'muted' : 'sound'} size={14} />}
                {ROW_LABEL[key]}
              </span>
              <span className="fs-setting-control">
                <button
                  type="button"
                  tabIndex={-1}
                  className="fs-step"
                  aria-label={`${ROW_LABEL[key]} decrease`}
                  onClick={(e) => {
                    e.stopPropagation();
                    applySetting(p.actions, adjustSetting(s, key, -1));
                  }}
                >
                  <Icon name={isVolume ? 'minus' : 'chevronLeft'} size={12} />
                </button>
                {isVolume ? (
                  <span className="fs-setting-meter" aria-hidden="true" style={{ ['--fill' as string]: `${v.pct ?? 0}%` }}>
                    {Array.from({ length: 10 }, (_, i) => (
                      <i key={i} className={i < Math.round((v.pct ?? 0) / 10) ? 'on' : undefined} />
                    ))}
                  </span>
                ) : (
                  <span className={cx('fs-setting-value', v.on ? 'is-on' : 'is-off')}>{v.text}</span>
                )}
                <button
                  type="button"
                  tabIndex={-1}
                  className="fs-step"
                  aria-label={`${ROW_LABEL[key]} increase`}
                  onClick={(e) => {
                    e.stopPropagation();
                    applySetting(p.actions, adjustSetting(s, key, 1));
                  }}
                >
                  <Icon name={isVolume ? 'plus' : 'chevronRight'} size={12} />
                </button>
                {isVolume && <span className="fs-setting-num">{v.text}</span>}
              </span>
            </div>
          </div>
        );
      })}
      <div className="fs-controls-note" data-testid={`${p.idPrefix}-precision-dodge-note`}>
        <strong>{PRECISION_DODGE_LABEL}</strong> ({PRECISION_DODGE_KEYS}): {PRECISION_DODGE_DESC}
      </div>
    </div>
  );
}
