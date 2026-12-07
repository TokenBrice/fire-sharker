// Fire Sharker v0.4 — Hangar LOADOUT tab:
//   - 4 Airframes (MK-I free; Valkyrie 300, Ironclad 500, Phantom 800 Salvage — zero Blueprint/Tech gates!)
//   - 5 Primary Weapons (all unlocked from Sortie 1)
//   - Secondary Weapon selector (unlocked via Mirror `mirror_dual_hardpoint >= 1`, with jump CTA to TECH TREE when locked)
import type { AirframeId } from '@content/types';
import { STRINGS_EN } from '@content/strings.en';
import { Badge, Icon, NavButton, cx } from '../kit';
import { WEAPON_HUE, WEAPON_ORDER, WEAPON_SHORT, formatCount } from '../format';
import { ShipSchematic } from '../viz/ShipSchematic';
import {
  AIRFRAME_ORDER,
  airframeUnlockInfo,
  primaryWeaponPatch,
  secondaryWeaponPatch,
} from './hangarModel';
import { StateRibbon, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

export interface LoadoutPanelProps extends HangarPanelProps {
  /** Unlock + equip an affordable airframe straight from its card. */
  readonly onUnlockAirframe: (id: AirframeId) => void;
}

export function LoadoutPanel({ save, pilot, loadout, actions, nav, goToTab, onUnlockAirframe }: LoadoutPanelProps) {
  const alloc = createAllocator(nav);
  const tag = pilot === 0 ? '1P' : '2P';
  const secondaryUnlocked = (save.mirrorRanks.mirror_dual_hardpoint ?? 0) >= 1;

  const applyLoadout = (patch: Parameters<typeof actions.setLoadout>[1]): void => {
    if (Object.keys(patch).length === 0) return;
    actions.playUiCue('ui_confirm');
    actions.setLoadout(pilot, patch);
  };

  const view = (
    <div className="fs-hangar-pane fs-hangar-loadout" data-testid="panel-loadout">
      <section className="fs-hangar-block" aria-labelledby="lo-airframe">
        <h3 id="lo-airframe" className="fs-hangar-blockhead">
          <span className={cx('fs-pilot-tag', `is-p${pilot + 1}`)}>{tag}</span> AIRFRAME
          <span className="fs-hangar-blockhint">4 CHASSIS · DIRECT SALVAGE UNLOCK</span>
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
                className={cx(
                  'fs-hangar-afcard',
                  selected && 'is-selected',
                  !unlocked && 'is-locked',
                  info.state === 'affordable' && 'is-affordable',
                )}
                pressed={selected}
                testId={`airframe-${id}`}
                onActivate={() => {
                  if (info.state === 'affordable') {
                    onUnlockAirframe(id);
                    return;
                  }
                  applyLoadout({ airframeId: id });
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
                      label: `${info.state === 'affordable' ? 'UNLOCK' : 'LOCKED'} · ${formatCount(info.cost)} SALVAGE`,
                      tone: info.state === 'affordable' ? 'amber' : 'off',
                    }}
                  />
                )}
                {id === 'chassis_phantom' && (
                  <Badge tone="crimson" testId="phantom-tradeoff" className="fs-hangar-tradeoff">
                    1 MAX SHIELD · FAST SWAP
                  </Badge>
                )}
              </NavButton>
            );
          })}
        </div>
      </section>

      <section className="fs-hangar-block" aria-labelledby="lo-primary">
        <h3 id="lo-primary" className="fs-hangar-blockhead">
          {STRINGS_EN.hangar.primaryWeapon} WEAPON
          <span className="fs-hangar-blockhint">ALL 5 CLASSES UNLOCKED · LV 1–6 IN RUN</span>
        </h3>
        <div className="fs-hangar-weaponrow" role="group" aria-label="Primary weapon">
          {WEAPON_ORDER.map((id) => {
            const selected = loadout.primaryWeaponId === id;
            const onSecondary = loadout.secondaryWeaponId === id;
            return (
              <NavButton
                key={id}
                nav={alloc.next({ kind: 'weapon', id, hardpoint: 'primary' })}
                className={cx('fs-hangar-chip is-weapon', `hue-${WEAPON_HUE[id]}`, selected && 'is-selected')}
                pressed={selected}
                testId={`primary-${id}`}
                onActivate={() => applyLoadout(primaryWeaponPatch(loadout, id))}
              >
                {WEAPON_SHORT[id]}
                <small>{onSecondary ? 'SWAPS 2ND' : selected ? 'MOUNTED' : 'MOUNT'}</small>
              </NavButton>
            );
          })}
        </div>
      </section>

      <section className="fs-hangar-block" aria-labelledby="lo-secondary">
        <h3 id="lo-secondary" className="fs-hangar-blockhead">
          {STRINGS_EN.hangar.secondaryWeapon} WEAPON <Badge tone="cyan">0.25s SWAP</Badge>
          {!secondaryUnlocked && <Badge tone="amber">TECH TREE UNLOCK</Badge>}
        </h3>

        {!secondaryUnlocked ? (
          <div className="fs-secondary-locked" data-testid="secondary-locked-banner">
            <div className="fs-secondary-locked-copy">
              <Icon name="lock" size={14} />
              <span>
                <b>DUAL HARDPOINT MOUNT</b> IS LOCKED — UNLOCK IN <b>TECH TREE</b> (150 SALVAGE) TO HOT-SWAP A 2ND WEAPON MID-SORTIE.
              </span>
            </div>
            <NavButton
              nav={alloc.next({ kind: 'mirror', id: 'mirror_dual_hardpoint' })}
              className="fs-btn-cta fs-hangar-btn"
              testId="secondary-unlock-cta"
              onActivate={() => {
                actions.playUiCue('ui_nav');
                goToTab('tech_tree', (sub) => sub.kind === 'mirror' && sub.id === 'mirror_dual_hardpoint');
              }}
            >
              <Icon name="craft" size={12} /> GO TO TECH TREE
            </NavButton>
          </div>
        ) : (
          <div className="fs-hangar-weaponrow is-secondary" role="group" aria-label="Secondary weapon">
            <NavButton
              nav={alloc.next({ kind: 'weapon', id: null, hardpoint: 'secondary' })}
              className={cx('fs-hangar-chip', loadout.secondaryWeaponId === null && 'is-selected')}
              pressed={loadout.secondaryWeaponId === null}
              testId="secondary-none"
              onActivate={() => applyLoadout(secondaryWeaponPatch(loadout, null))}
            >
              {STRINGS_EN.hangar.none}
              <small>EMPTY</small>
            </NavButton>
            {WEAPON_ORDER.map((id) => {
              const onPrimary = id === loadout.primaryWeaponId;
              const selected = loadout.secondaryWeaponId === id;
              return (
                <NavButton
                  key={id}
                  nav={alloc.next({ kind: 'weapon', id, hardpoint: 'secondary' })}
                  disabled={onPrimary}
                  className={cx('fs-hangar-chip is-weapon', `hue-${WEAPON_HUE[id]}`, selected && 'is-selected', onPrimary && 'is-locked')}
                  pressed={selected}
                  testId={`secondary-${id}`}
                  onActivate={() => applyLoadout(secondaryWeaponPatch(loadout, id))}
                >
                  {WEAPON_SHORT[id]}
                  <small>{onPrimary ? 'ON 1ST' : selected ? 'MOUNTED' : 'MOUNT'}</small>
                </NavButton>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
