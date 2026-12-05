// Fire Sharker v0.1 — Hangar LOADOUT tab: airframe, primary/secondary hardpoints with
// evolutions, and the 4 module slots (Z / A cycles a slot through owned modules).
import type { AirframeId, EvolutionId, WeaponId } from '@content/types';
import { AIRFRAMES } from '@content/airframes';
import { EVOLUTIONS } from '@content/weapons';
import { SLICE_UNLOCK_SECONDARY } from '@content/modules';
import { STRINGS_EN } from '@content/strings.en';
import { Badge, NavButton, cx } from '../kit';
import { MODULE_SLOT_LABEL, MODULE_SLOT_ORDER, MODULE_TIER_SHORT, WEAPON_HUE, WEAPON_ORDER, WEAPON_SHORT, formatSeconds } from '../format';
import { equipEvolutionPatch, nextModuleOption, ownedModuleOptions, primaryWeaponPatch, secondaryWeaponPatch } from './hangarModel';
import { createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

const AIRFRAME_ORDER: readonly AirframeId[] = ['chassis_balanced', 'chassis_interceptor', 'chassis_gunship', 'chassis_phantom'];
const EVOS_BY_WEAPON: Readonly<Record<WeaponId, readonly EvolutionId[]>> = {
  wpn_spread: ['evol_spread_flak', 'evol_spread_buckshot'],
  wpn_flame: ['evol_flame_backdraft', 'evol_flame_napalm'],
  wpn_beam: ['evol_beam_pierce', 'evol_beam_arc'],
};

const speedPx = (fx: number): string => (fx / 256).toFixed(2);

export function LoadoutPanel({ save, pilot, loadout, actions, nav, goToTab }: HangarPanelProps) {
  const alloc = createAllocator(nav);
  const slot = pilot === 0 ? 'p1' : 'p2';
  const secondaryUnlocked = save.secondaryHardpointUnlocked || SLICE_UNLOCK_SECONDARY;
  const patch = (p: Parameters<typeof actions.updatePilotLoadout>[1]): void => {
    if (Object.keys(p).length === 0) return;
    actions.playUiCue('ui_confirm');
    actions.updatePilotLoadout(pilot, p);
  };

  const evolutionRow = (hardpoint: 'primary' | 'secondary', weaponId: WeaponId | null, current: EvolutionId | null) => {
    const evos = weaponId === null ? [] : (EVOS_BY_WEAPON[weaponId] ?? []);
    const off = weaponId === null;
    return (
      <div className="fs-chip-row" role="group" aria-label={`${hardpoint} evolution`}>
        <NavButton
          nav={alloc.next()}
          disabled={off}
          className={cx('fs-chip', current === null && 'is-selected')}
          pressed={current === null}
          testId={`${hardpoint}-evolution-none`}
          onActivate={() => patch(equipEvolutionPatch(loadout, null, hardpoint))}
        >
          BASE
        </NavButton>
        {evos.map((id) => {
          const owned = save.unlockedEvolutions.includes(id);
          return (
            <NavButton
              key={id}
              nav={alloc.next()}
              disabled={!owned}
              className={cx('fs-chip', current === id && 'is-selected', !owned && 'is-locked')}
              pressed={current === id}
              testId={`${hardpoint}-evolution-${id}`}
              title={STRINGS_EN.evolutions[id].desc}
              onActivate={() => patch(equipEvolutionPatch(loadout, id, hardpoint))}
            >
              {STRINGS_EN.evolutions[id].name.toUpperCase()}
              <small>{owned ? `TIER ${EVOLUTIONS[id].techTier}` : 'CRAFT IN EVOLUTIONS'}</small>
            </NavButton>
          );
        })}
      </div>
    );
  };

  const view = (
    <div className="fs-tab-panel fs-loadout" data-testid="panel-loadout">
      <section className="fs-hangar-section" aria-labelledby="lo-airframe">
        <h3 id="lo-airframe" className="fs-section-head">
          <span className={cx('fs-pilot-tag', `is-${slot}`)}>{pilot === 0 ? '1P' : '2P'}</span> {STRINGS_EN.hangar.airframe}
        </h3>
        <div className="fs-card-row">
          {AIRFRAME_ORDER.map((id) => {
            const def = AIRFRAMES[id];
            const unlocked = save.unlockedAirframes.includes(id);
            const selected = loadout.airframeId === id;
            return (
              <NavButton
                key={id}
                nav={alloc.next()}
                disabled={!unlocked}
                className={cx('fs-airframe-card', selected && 'is-selected', !unlocked && 'is-locked')}
                pressed={selected}
                testId={`airframe-${id}`}
                title={STRINGS_EN.airframes[id].desc}
                onActivate={() => {
                  actions.playUiCue('ui_confirm');
                  actions.selectAirframe(pilot, id);
                }}
              >
                <span className="fs-card-title">{STRINGS_EN.airframes[id].name.toUpperCase()}</span>
                <span className="fs-stat-line">
                  SPD {speedPx(def.moveSpeedFx)} · FOC {speedPx(def.focusSpeedFx)}
                </span>
                <span className="fs-stat-line">
                  BOMBS {def.startingBombs}/{def.maxBombs} · SWAP {formatSeconds(def.swapRampTicks)}
                </span>
                {def.capacitorRateBonusBps > 0 && <span className="fs-stat-line tone-emerald">CAP +{def.capacitorRateBonusBps / 100}%</span>}
                {id === 'chassis_phantom' && (
                  <Badge tone="crimson" testId="phantom-tradeoff">
                    TRADE-OFF · 1 MAX SHIELD · NO CAP UPGRADES
                  </Badge>
                )}
                {!unlocked && <Badge tone="off">{STRINGS_EN.hangar.locked}</Badge>}
                {selected && <Badge tone="emerald">{STRINGS_EN.hangar.equipped}</Badge>}
              </NavButton>
            );
          })}
        </div>
      </section>

      <section className="fs-hangar-section" aria-labelledby="lo-primary">
        <h3 id="lo-primary" className="fs-section-head">
          {STRINGS_EN.hangar.primaryWeapon}
        </h3>
        <div className="fs-chip-row" role="group" aria-label="Primary weapon">
          {WEAPON_ORDER.map((id) => {
            const unlocked = save.unlockedWeapons.includes(id);
            const selected = loadout.primaryWeaponId === id;
            return (
              <NavButton
                key={id}
                nav={alloc.next()}
                disabled={!unlocked}
                className={cx('fs-chip fs-weapon-chip', `hue-${WEAPON_HUE[id]}`, selected && 'is-selected', !unlocked && 'is-locked')}
                pressed={selected}
                testId={`primary-${id}`}
                title={STRINGS_EN.weapons[id].desc}
                onActivate={() => patch(primaryWeaponPatch(loadout, id))}
              >
                {WEAPON_SHORT[id]}
                {loadout.secondaryWeaponId === id && <small>SWAPS WITH 2ND</small>}
              </NavButton>
            );
          })}
        </div>
        {evolutionRow('primary', loadout.primaryWeaponId, loadout.primaryEvolutionId)}
      </section>

      <section className="fs-hangar-section" aria-labelledby="lo-secondary">
        <h3 id="lo-secondary" className="fs-section-head">
          {STRINGS_EN.hangar.secondaryWeapon} <Badge tone="cyan">0.25s SWAP</Badge>
          {!secondaryUnlocked && <Badge tone="off">HARDPOINT LOCKED</Badge>}
        </h3>
        <div className="fs-chip-row" role="group" aria-label="Secondary weapon">
          <NavButton
            nav={alloc.next()}
            disabled={!secondaryUnlocked}
            className={cx('fs-chip', loadout.secondaryWeaponId === null && 'is-selected')}
            pressed={loadout.secondaryWeaponId === null}
            testId="secondary-none"
            onActivate={() => patch(secondaryWeaponPatch(loadout, null))}
          >
            {STRINGS_EN.hangar.none}
          </NavButton>
          {WEAPON_ORDER.map((id) => {
            const usable = secondaryUnlocked && save.unlockedWeapons.includes(id) && id !== loadout.primaryWeaponId;
            const selected = loadout.secondaryWeaponId === id;
            return (
              <NavButton
                key={id}
                nav={alloc.next()}
                disabled={!usable}
                className={cx('fs-chip fs-weapon-chip', `hue-${WEAPON_HUE[id]}`, selected && 'is-selected', !usable && 'is-locked')}
                pressed={selected}
                testId={`secondary-${id}`}
                onActivate={() => patch(secondaryWeaponPatch(loadout, id))}
              >
                {WEAPON_SHORT[id]}
                {id === loadout.primaryWeaponId && <small>ON PRIMARY</small>}
              </NavButton>
            );
          })}
        </div>
        {evolutionRow('secondary', loadout.secondaryWeaponId, loadout.secondaryEvolutionId)}
      </section>

      <section className="fs-hangar-section" aria-labelledby="lo-modules">
        <h3 id="lo-modules" className="fs-section-head">
          MODULE SLOTS <span className="fs-dim">· Z/A CYCLES OWNED MODULES</span>
        </h3>
        <div className="fs-slot-grid">
          {MODULE_SLOT_ORDER.map((ms) => {
            const cur = loadout.modules[ms];
            const options = ownedModuleOptions(save, ms);
            const empty = options.length === 0;
            return (
              <NavButton
                key={ms}
                nav={alloc.next()}
                className={cx('fs-slot-card', cur !== null && 'is-filled', cur?.tier === 'prototype' && 'is-proto')}
                testId={`slot-${ms}`}
                onActivate={() => {
                  if (empty) {
                    actions.playUiCue('ui_nav');
                    goToTab('modules');
                    return;
                  }
                  const next = nextModuleOption(cur, options);
                  actions.playUiCue('ui_confirm');
                  actions.equipModule(pilot, ms, next?.moduleId ?? null, next?.tier);
                }}
              >
                <span className="fs-slot-label">{MODULE_SLOT_LABEL[ms]}</span>
                {cur !== null ? (
                  <span className="fs-slot-value">
                    {STRINGS_EN.modules[cur.moduleId].name.toUpperCase()} <Badge tone={cur.tier === 'prototype' ? 'crimson' : cur.tier === 'military' ? 'amber' : 'cyan'}>{MODULE_TIER_SHORT[cur.tier]}</Badge>
                  </span>
                ) : (
                  <span className="fs-slot-value fs-dim">{empty ? 'NONE OWNED · CRAFT ▸' : 'EMPTY'}</span>
                )}
              </NavButton>
            );
          })}
        </div>
      </section>
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
