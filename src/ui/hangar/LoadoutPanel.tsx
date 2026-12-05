// Fire Sharker v0.2 — Hangar LOADOUT tab: airframe bays (with real unlock paths), Primary / Secondary
// hardpoints + their Evolution branches, and the 4 module slots (each opens its MODULES section — no more
// blind cycling). Every stop feeds the live Inspector through its `HangarSubject`.
import type { AirframeId, EvolutionId, ModuleSlot, WeaponId } from '@content/types';
import { SLICE_UNLOCK_SECONDARY } from '@content/modules';
import { STRINGS_EN } from '@content/strings.en';
import { Badge, Icon, NavButton, cx } from '../kit';
import { MODULE_SLOT_LABEL, MODULE_SLOT_ORDER, MODULE_TIER_SHORT, WEAPON_HUE, WEAPON_ORDER, WEAPON_SHORT, formatCount } from '../format';
import { ShipSchematic } from '../viz/ShipSchematic';
import {
  AIRFRAME_ORDER,
  airframeUnlockInfo,
  equipEvolutionPatch,
  ownedModuleOptions,
  primaryWeaponPatch,
  secondaryWeaponPatch,
} from './hangarModel';
import { StateRibbon, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

const EVOS_BY_WEAPON: Readonly<Record<WeaponId, readonly EvolutionId[]>> = {
  wpn_spread: ['evol_spread_flak', 'evol_spread_buckshot'],
  wpn_flame: ['evol_flame_backdraft', 'evol_flame_napalm'],
  wpn_beam: ['evol_beam_pierce', 'evol_beam_arc'],
};

const TIER_TONE = { standard: 'cyan', military: 'amber', prototype: 'crimson' } as const;

export interface LoadoutPanelProps extends HangarPanelProps {
  /** Unlock + equip an affordable airframe straight from its card (same path as the bay's UNLOCK CTA). */
  readonly onUnlockAirframe: (id: AirframeId) => void;
}

export function LoadoutPanel({ save, pilot, loadout, actions, nav, browseSlot, onUnlockAirframe }: LoadoutPanelProps) {
  const alloc = createAllocator(nav);
  const tag = pilot === 0 ? '1P' : '2P';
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
      <div className="fs-hangar-chiprow is-evo" role="group" aria-label={`${hardpoint} evolution`}>
        <NavButton
          nav={alloc.next({ kind: 'weapon', id: weaponId, hardpoint })}
          disabled={off}
          className={cx('fs-hangar-chip', current === null && 'is-selected')}
          pressed={current === null}
          testId={`${hardpoint}-evolution-none`}
          onActivate={() => patch(equipEvolutionPatch(loadout, null, hardpoint))}
        >
          BASE
          <small>NO BRANCH</small>
        </NavButton>
        {evos.map((id) => {
          const owned = save.unlockedEvolutions.includes(id);
          return (
            <NavButton
              key={id}
              nav={alloc.next({ kind: 'evolution', id })}
              disabled={!owned}
              className={cx('fs-hangar-chip', current === id && 'is-selected', !owned && 'is-locked')}
              pressed={current === id}
              testId={`${hardpoint}-evolution-${id}`}
              onActivate={() => patch(equipEvolutionPatch(loadout, id, hardpoint))}
            >
              {STRINGS_EN.evolutions[id].name.toUpperCase()}
              <small>{owned ? 'OWNED' : 'NOT CRAFTED'}</small>
            </NavButton>
          );
        })}
      </div>
    );
  };

  const view = (
    <div className="fs-hangar-pane fs-hangar-loadout" data-testid="panel-loadout">
      <section className="fs-hangar-block" aria-labelledby="lo-airframe">
        <h3 id="lo-airframe" className="fs-hangar-blockhead">
          <span className={cx('fs-pilot-tag', `is-p${pilot + 1}`)}>{tag}</span> AIRFRAME
          <span className="fs-hangar-blockhint">4 CHASSIS · EVERY ONE UNLOCKABLE</span>
        </h3>
        <div className="fs-hangar-afgrid">
          {AIRFRAME_ORDER.map((id) => {
            const info = airframeUnlockInfo(save, id);
            const unlocked = info.state === 'unlocked';
            const selected = loadout.airframeId === id;
            return (
              <NavButton
                key={id}
                nav={alloc.next({ kind: 'airframe', id })}
                disabled={info.state === 'locked'}
                className={cx('fs-hangar-afcard', selected && 'is-selected', !unlocked && 'is-locked', info.state === 'affordable' && 'is-affordable')}
                pressed={selected}
                testId={`airframe-${id}`}
                onActivate={() => {
                  if (info.state === 'affordable') {
                    onUnlockAirframe(id);
                    return;
                  }
                  actions.playUiCue('ui_confirm');
                  actions.selectAirframe(pilot, id);
                }}
              >
                <span className="fs-hangar-afthumb" aria-hidden="true">
                  <ShipSchematic airframeId={id} compact />
                </span>
                <span className="fs-hangar-afname">{STRINGS_EN.airframes[id].name.toUpperCase()}</span>
                {selected ? (
                  <StateRibbon ribbon={{ label: 'EQUIPPED', tone: 'emerald' }} />
                ) : unlocked ? (
                  <StateRibbon ribbon={{ label: 'OWNED', tone: 'cyan' }} />
                ) : (
                  <StateRibbon
                    ribbon={{
                      label: info.currency === null ? 'LOCKED' : `${info.state === 'affordable' ? 'UNLOCK' : 'LOCKED'} · ${formatCount(info.cost)} ${info.currency === 'salvage' ? 'SALVAGE' : 'FRAGMENTS'}`,
                      tone: info.state === 'affordable' ? 'amber' : 'off',
                    }}
                  />
                )}
                {id === 'chassis_phantom' && (
                  <Badge tone="crimson" testId="phantom-tradeoff" className="fs-hangar-tradeoff">
                    TRADE-OFF · 1 MAX SHIELD · NO GAUGE BONUS
                  </Badge>
                )}
              </NavButton>
            );
          })}
        </div>
      </section>

      <div className="fs-hangar-hardpoints">
        <section className="fs-hangar-block" aria-labelledby="lo-primary">
          <h3 id="lo-primary" className="fs-hangar-blockhead">
            {STRINGS_EN.hangar.primaryWeapon} WEAPON
          </h3>
          <div className="fs-hangar-chiprow" role="group" aria-label="Primary weapon">
            {WEAPON_ORDER.map((id) => {
              const unlocked = save.unlockedWeapons.includes(id);
              const selected = loadout.primaryWeaponId === id;
              return (
                <NavButton
                  key={id}
                  nav={alloc.next({ kind: 'weapon', id, hardpoint: 'primary' })}
                  disabled={!unlocked}
                  className={cx('fs-hangar-chip is-weapon', `hue-${WEAPON_HUE[id]}`, selected && 'is-selected', !unlocked && 'is-locked')}
                  pressed={selected}
                  testId={`primary-${id}`}
                  onActivate={() => patch(primaryWeaponPatch(loadout, id))}
                >
                  {WEAPON_SHORT[id]}
                  <small>{loadout.secondaryWeaponId === id ? 'SWAPS WITH 2ND' : selected ? 'MOUNTED' : 'MOUNT'}</small>
                </NavButton>
              );
            })}
          </div>
          {evolutionRow('primary', loadout.primaryWeaponId, loadout.primaryEvolutionId)}
        </section>

        <section className="fs-hangar-block" aria-labelledby="lo-secondary">
          <h3 id="lo-secondary" className="fs-hangar-blockhead">
            {STRINGS_EN.hangar.secondaryWeapon} WEAPON <Badge tone="cyan">0.25s SWAP</Badge>
            {!secondaryUnlocked && <Badge tone="off">HARDPOINT LOCKED</Badge>}
          </h3>
          <div className="fs-hangar-chiprow" role="group" aria-label="Secondary weapon">
            <NavButton
              nav={alloc.next({ kind: 'weapon', id: null, hardpoint: 'secondary' })}
              disabled={!secondaryUnlocked}
              className={cx('fs-hangar-chip', loadout.secondaryWeaponId === null && 'is-selected')}
              pressed={loadout.secondaryWeaponId === null}
              testId="secondary-none"
              onActivate={() => patch(secondaryWeaponPatch(loadout, null))}
            >
              {STRINGS_EN.hangar.none}
              <small>EMPTY</small>
            </NavButton>
            {WEAPON_ORDER.map((id) => {
              const usable = secondaryUnlocked && save.unlockedWeapons.includes(id) && id !== loadout.primaryWeaponId;
              const selected = loadout.secondaryWeaponId === id;
              return (
                <NavButton
                  key={id}
                  nav={alloc.next({ kind: 'weapon', id, hardpoint: 'secondary' })}
                  disabled={!usable}
                  className={cx('fs-hangar-chip is-weapon', `hue-${WEAPON_HUE[id]}`, selected && 'is-selected', !usable && 'is-locked')}
                  pressed={selected}
                  testId={`secondary-${id}`}
                  onActivate={() => patch(secondaryWeaponPatch(loadout, id))}
                >
                  {WEAPON_SHORT[id]}
                  <small>{id === loadout.primaryWeaponId ? 'ON PRIMARY' : selected ? 'MOUNTED' : 'MOUNT'}</small>
                </NavButton>
              );
            })}
          </div>
          {evolutionRow('secondary', loadout.secondaryWeaponId, loadout.secondaryEvolutionId)}
        </section>
      </div>

      <section className="fs-hangar-block" aria-labelledby="lo-modules">
        <h3 id="lo-modules" className="fs-hangar-blockhead">
          MODULE SLOTS <span className="fs-hangar-blockhint">SELECT A SLOT TO BROWSE ITS MODULES</span>
        </h3>
        <div className="fs-hangar-slotgrid">
          {MODULE_SLOT_ORDER.map((ms: ModuleSlot) => {
            const cur = loadout.modules[ms];
            const owned = ownedModuleOptions(save, ms).length;
            return (
              <NavButton
                key={ms}
                nav={alloc.next({ kind: 'slot', slot: ms })}
                className={cx('fs-hangar-slot', cur !== null && 'is-filled', cur?.tier === 'prototype' && 'is-proto')}
                testId={`slot-${ms}`}
                onActivate={() => {
                  actions.playUiCue('ui_nav');
                  browseSlot(ms);
                }}
              >
                <span className="fs-hangar-slotlabel">{MODULE_SLOT_LABEL[ms]}</span>
                {cur !== null ? (
                  <span className="fs-hangar-slotvalue">
                    {STRINGS_EN.modules[cur.moduleId].name.toUpperCase()} <Badge tone={TIER_TONE[cur.tier]}>{MODULE_TIER_SHORT[cur.tier]}</Badge>
                  </span>
                ) : (
                  <span className="fs-hangar-slotvalue is-empty">
                    {owned > 0 ? `EMPTY · ${owned} OWNED` : 'EMPTY'} <Icon name="chevronRight" size={10} />
                  </span>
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
