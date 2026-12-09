// @vitest-environment jsdom
// c1 (v0.8 D12) — CRT FILTER settings row: gated behind `?v8art=1` (MERGE_REVIEW P1-2), cycle,
// persisted value text, and the "why it is off" note.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import type { UserSettingsSave } from '@content/saveTypes';
import {
  SETTING_ROWS,
  SettingsPanel,
  V8_SETTING_ROWS,
  activateSetting,
  activeSettingRows,
  adjustSetting,
  crtInactiveReason,
} from '@ui/settings/SettingsPanel';
import type { FocusNavItemProps } from '@ui/nav/useFocusNav';
import { createHudFixture } from './hudFixture';

const nav = (row: number): FocusNavItemProps => ({
  ref: () => undefined,
  tabIndex: -1,
  'data-nav-index': row,
  'data-focused': false,
  onPointerMove: () => undefined,
  onFocus: () => undefined,
});

const html = (settings: UserSettingsSave): string =>
  renderToStaticMarkup(
    createElement(SettingsPanel, {
      settings,
      actions: { updateSettings: () => undefined, playUiCue: () => undefined },
      nav,
      idPrefix: 'pause',
    }),
  );

function setSearch(search: string): void {
  window.history.replaceState(null, '', `/${search}`);
}

describe('c1 — CRT FILTER settings row', () => {
  afterEach(() => {
    setSearch('');
  });

  it('is hidden when ?v8art=1 is off so flag-off settings stay at v0.7 parity (12 rows)', () => {
    setSearch('');
    expect(SETTING_ROWS).toHaveLength(12);
    expect(SETTING_ROWS).not.toContain('crt');
    expect(activeSettingRows()).toEqual(SETTING_ROWS);
    const s = createHudFixture().settings;
    const out = html({ ...s, crtMode: 'scanlines' });
    expect(out).not.toContain('pause-crt');
    expect(out).not.toContain('CRT FILTER');
    expect(out).not.toContain('pause-crt-why');
  });

  it('sits in DISPLAY right after SCALING under ?v8art=1 and cycles off → scanlines → crt (←/→ and confirm)', () => {
    setSearch('?v8art=1');
    expect(activeSettingRows()).toEqual(V8_SETTING_ROWS);
    expect(V8_SETTING_ROWS).toHaveLength(13);
    expect(V8_SETTING_ROWS.indexOf('crt')).toBe(V8_SETTING_ROWS.indexOf('scaling') + 1);
    const s = createHudFixture().settings;
    expect(adjustSetting({ ...s, crtMode: 'off' }, 'crt', 1)).toEqual({ crtMode: 'scanlines' });
    expect(adjustSetting({ ...s, crtMode: 'scanlines' }, 'crt', 1)).toEqual({ crtMode: 'crt' });
    expect(adjustSetting({ ...s, crtMode: 'crt' }, 'crt', 1)).toEqual({ crtMode: 'off' });
    expect(adjustSetting({ ...s, crtMode: 'off' }, 'crt', -1)).toEqual({ crtMode: 'crt' });
    // A pre-c1 settings record (no crtMode) behaves as 'off'.
    const { crtMode: _drop, ...legacy } = { ...s, crtMode: undefined };
    expect(activateSetting(legacy as UserSettingsSave, 'crt')).toEqual({ crtMode: 'scanlines' });
  });

  it('renders the row with its value and a focusable nav slot under ?v8art=1', () => {
    setSearch('?v8art=1');
    const s = createHudFixture().settings;
    const off = html({ ...s, crtMode: 'off' });
    expect(off).toMatch(/data-testid="pause-crt"[^>]*data-setting="crt"/);
    expect(off).toContain('CRT FILTER');
    expect(off).toMatch(/fs-setting-value is-off">OFF</);
    expect(off).not.toContain('pause-crt-why');
    const row = V8_SETTING_ROWS.indexOf('crt');
    expect(off).toContain(`data-nav-index="${row}"`);
  });

  it('says why a requested mode is off (scale below 3×, retro graphics), and nothing when it runs', () => {
    setSearch('?v8art=1');
    expect(crtInactiveReason('off', 'auto', 2)).toBeNull();
    expect(crtInactiveReason('scanlines', 'auto', 3)).toBeNull();
    expect(crtInactiveReason('crt', 'high', 4)).toBeNull();
    expect(crtInactiveReason('scanlines', 'auto', 2.8)).toBe('OFF BELOW 3× SCALE (NOW 2.8×)');
    expect(crtInactiveReason('crt', 'auto', 2)).toBe('OFF BELOW 3× SCALE (NOW 2×)');
    expect(crtInactiveReason('crt', 'retro', 4)).toBe('OFF IN RETRO GRAPHICS');
    // jsdom window is 1024×768 at dpr 1 → 2× logical: the row shows the note.
    const s = createHudFixture().settings;
    const out = html({ ...s, crtMode: 'scanlines' });
    expect(out).toMatch(/fs-setting-value is-on">SCANLINES</);
    expect(out).toMatch(/data-testid="pause-crt-why">OFF BELOW 3× SCALE/);
    expect(out).toContain('data-crt-inactive="true"');
  });
});
