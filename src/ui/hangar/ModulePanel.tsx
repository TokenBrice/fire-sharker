// Fire Sharker v1.0 — Hangar MODULES tab: behavioral modules per slot, each with its 3 tiers
// (Standard / Military / Prototype + mandatory drawback) gated by Tech Tier & Blueprints.
import type { ModuleId, ModuleSlot } from '@content/types';
import { MODULES } from '@content/modules';
import { STRINGS_EN } from '@content/strings.en';
import { Badge, Icon, NavButton, cx } from '../kit';
import { MODULE_SLOT_LABEL, MODULE_SLOT_ORDER, MODULE_TIER_ORDER, describeDrawback, describeModuleEffect } from '../format';
import { CostTag } from '../viz/CostTag';
import { craftRibbon, moduleTierCraftState, salvageShort } from './hangarModel';
import { StateRibbon, craftWithCue, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

const ALL_MODULES = Object.values(MODULES);
const MODULES_BY_SLOT: readonly (readonly [ModuleSlot, readonly ModuleId[]])[] = MODULE_SLOT_ORDER.map(
  (slot) => [slot, ALL_MODULES.filter((m) => m.slot === slot).map((m) => m.id)] as const,
).filter(([, ids]) => ids.length > 0);

const TIER_TONE = { standard: 'cyan', military: 'amber', prototype: 'crimson' } as const;

export function ModulePanel({ save, pilot, loadout, actions, nav }: HangarPanelProps) {
  const alloc = createAllocator(nav);
  const tag = pilot === 0 ? '1P' : '2P';

  const moduleCard = (id: ModuleId, slot: ModuleSlot) => {
    const def = MODULES[id];
    const equippedHere = loadout.modules[slot]?.moduleId === id;
    const droneFocusNoWingman = id === 'mod_avio_drone_focus' && loadout.modules.wingman === null;
    return (
      <article key={id} className={cx('fs-hangar-modcard', equippedHere && 'is-equipped')} data-testid={`module-${id}`}>
        <header className="fs-hangar-modhead">
          <h4 className="fs-hangar-card-title">{STRINGS_EN.modules[id].name.toUpperCase()}</h4>
          <span className="fs-hangar-card-kicker">{MODULE_SLOT_LABEL[slot]}</span>
          <p className="fs-hangar-card-desc">{STRINGS_EN.modules[id].desc}</p>
          {droneFocusNoWingman && (
            <Badge tone="crimson" testId="drone-focus-warning" className="fs-hangar-modwarn">
              <Icon name="warning" size={11} /> NO WINGMAN EQUIPPED — DRONE FOCUS HAS NO TARGET
            </Badge>
          )}
        </header>
        <div className="fs-hangar-tiers">
          {MODULE_TIER_ORDER.map((tier) => {
            const tierDef = def.tiers.find((t) => t.tier === tier);
            if (!tierDef) return null;
            const state = moduleTierCraftState(save, id, tier);
            const equipped = equippedHere && loadout.modules[slot]?.tier === tier;
            const subject = { kind: 'module', id, tier } as const;
            return (
              <div
                key={tier}
                className={cx('fs-hangar-tier', `tier-${tier}`, `is-${state}`, equipped && 'is-equipped')}
                data-testid={`module-${id}-${tier}`}
                data-state={state}
                onPointerMove={() => nav.inspect(subject)}
              >
                <span className="fs-hangar-tierhead">
                  <Badge tone={TIER_TONE[tier]}>{STRINGS_EN.moduleTiers[tier].toUpperCase()}</Badge>
                  <StateRibbon ribbon={craftRibbon(state, equipped, salvageShort(save, tierDef.salvageCost))} />
                </span>
                <span className="fs-hangar-tiereffect">{describeModuleEffect(tierDef.behavior)}</span>
                {tier === 'prototype' &&
                  def.drawbacks.map((d, i) => (
                    <span key={i} className="fs-hangar-drawback">
                      ▼ {describeDrawback(d)}
                    </span>
                  ))}
                <span className="fs-hangar-tierfoot">
                  {state === 'owned' ? (
                    <NavButton
                      nav={alloc.next(subject)}
                      className={equipped ? 'fs-hangar-btn' : 'fs-hangar-btn is-go'}
                      pressed={equipped}
                      testId={`equip-${id}-${tier}`}
                      onActivate={() => {
                        actions.playUiCue('ui_confirm');
                        if (equipped) actions.equipModule(pilot, slot, null);
                        else actions.equipModule(pilot, slot, id, tier);
                      }}
                    >
                      {equipped ? 'UNEQUIP' : `EQUIP ${tag}`}
                    </NavButton>
                  ) : (
                    <>
                      <CostTag cost={tierDef.salvageCost} currency="salvage" have={save.salvage} compact />
                      <NavButton
                        nav={alloc.next(subject)}
                        disabled={state !== 'craftable'}
                        className={cx('fs-hangar-btn', state === 'craftable' && 'is-craft')}
                        testId={`craft-${id}-${tier}`}
                        onActivate={() => craftWithCue(actions, () => actions.craftModuleTier(id, tier))}
                      >
                        <Icon name="craft" size={12} /> CRAFT
                      </NavButton>
                    </>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      </article>
    );
  };

  const view = (
    <div className="fs-hangar-pane" data-testid="panel-modules">
      {MODULES_BY_SLOT.map(([slot, ids]) => {
        const cur = loadout.modules[slot];
        return (
          <section key={slot} className="fs-hangar-block" aria-labelledby={`mod-${slot}`}>
            <h3 id={`mod-${slot}`} className="fs-hangar-blockhead">
              {MODULE_SLOT_LABEL[slot]}
              <span className="fs-hangar-blockhint">
                {tag} SLOT: {cur !== null ? `${STRINGS_EN.modules[cur.moduleId].name.toUpperCase()} · ${cur.tier.toUpperCase()}` : 'EMPTY'}
              </span>
            </h3>
            {ids.map((id) => moduleCard(id, slot))}
          </section>
        );
      })}
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
