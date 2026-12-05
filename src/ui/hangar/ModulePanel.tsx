// Fire Sharker v0.1 — Hangar MODULES tab: behavioral tiers (Standard / Military /
// Prototype + mandatory drawback) per slot; one-click craft and equip.
import type { ModuleId, ModuleSlot } from '@content/types';
import { MODULES, V01B_PLAYABLE_MODULES } from '@content/modules';
import { STRINGS_EN } from '@content/strings.en';
import { Badge, NavButton, cx } from '../kit';
import { MODULE_SLOT_LABEL, MODULE_SLOT_ORDER, MODULE_TIER_ORDER, describeDrawback, describeModuleEffect, formatCount } from '../format';
import { CRAFT_STATE_LABEL, moduleTierCraftState } from './hangarModel';
import { craftWithCue, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

const MODULES_BY_SLOT: Readonly<Record<ModuleSlot, readonly ModuleId[]>> = (() => {
  const out: Record<ModuleSlot, ModuleId[]> = { shield_core: [], wingman: [], ordnance: [], avionics: [] };
  for (const def of Object.values(MODULES)) out[def.slot].push(def.id);
  for (const slot of MODULE_SLOT_ORDER) out[slot].sort((a, b) => Number(V01B_PLAYABLE_MODULES.has(b)) - Number(V01B_PLAYABLE_MODULES.has(a)));
  return out;
})();

const TIER_TONE = { standard: 'cyan', military: 'amber', prototype: 'crimson' } as const;

export function ModulePanel({ save, pilot, loadout, actions, nav }: HangarPanelProps) {
  const alloc = createAllocator(nav);

  const view = (
    <div className="fs-tab-panel" data-testid="panel-modules">
      {MODULE_SLOT_ORDER.map((slot) => (
        <section key={slot} className="fs-hangar-section" aria-labelledby={`mod-${slot}`}>
          <h3 id={`mod-${slot}`} className="fs-section-head">
            {MODULE_SLOT_LABEL[slot]}
            {loadout.modules[slot] !== null && (
              <span className="fs-dim"> · {pilot === 0 ? '1P' : '2P'} EQUIPPED: {STRINGS_EN.modules[loadout.modules[slot].moduleId].name.toUpperCase()}</span>
            )}
          </h3>
          {MODULES_BY_SLOT[slot].map((id) => {
            const def = MODULES[id];
            const playable = V01B_PLAYABLE_MODULES.has(id);
            return (
              <article key={id} className={cx('fs-module-row', !playable && 'is-preview')} data-testid={`module-${id}`}>
                <div className="fs-module-info">
                  <h4 className="fs-card-title">{STRINGS_EN.modules[id].name.toUpperCase()}</h4>
                  <p className="fs-card-desc">{STRINGS_EN.modules[id].desc}</p>
                  {!playable && (
                    <NavButton nav={alloc.next()} disabled className="fs-btn-preview" testId={`preview-${id}`} onActivate={() => undefined}>
                      🔒 PREVIEW · LATER TECH TIER
                    </NavButton>
                  )}
                </div>
                <div className="fs-tier-row">
                  {MODULE_TIER_ORDER.map((tier) => {
                    const tierDef = def.tiers.find((t) => t.tier === tier);
                    if (!tierDef) return null;
                    const state = moduleTierCraftState(save, id, tier);
                    const equipped = loadout.modules[slot]?.moduleId === id && loadout.modules[slot]?.tier === tier;
                    return (
                      <div
                        key={tier}
                        className={cx('fs-tier-cell', `tier-${tier}`, state === 'owned' && 'is-owned', equipped && 'is-equipped')}
                        data-testid={`module-${id}-${tier}`}
                        data-state={state}
                      >
                        <span className="fs-tier-head">
                          <Badge tone={TIER_TONE[tier]}>{STRINGS_EN.moduleTiers[tier].toUpperCase()}</Badge>
                          {equipped && <Badge tone="emerald">{STRINGS_EN.hangar.equipped}</Badge>}
                        </span>
                        <span className="fs-tier-effect">{describeModuleEffect(tierDef.effect)}</span>
                        {tier === 'prototype' &&
                          def.drawbacks.map((d, i) => (
                            <Badge key={i} tone="crimson">
                              ▼ {describeDrawback(d)}
                            </Badge>
                          ))}
                        {state === 'preview' ? null : state === 'owned' ? (
                          <NavButton
                            nav={alloc.next()}
                            className={equipped ? '' : 'fs-btn-primary'}
                            pressed={equipped}
                            testId={`equip-${id}-${tier}`}
                            onActivate={() => {
                              actions.playUiCue('ui_confirm');
                              if (equipped) actions.equipModule(pilot, slot, null);
                              else actions.equipModule(pilot, slot, id, tier);
                            }}
                          >
                            {equipped ? 'UNEQUIP' : `EQUIP ${pilot === 0 ? '1P' : '2P'}`}
                          </NavButton>
                        ) : (
                          <>
                            <NavButton
                              nav={alloc.next()}
                              disabled={state !== 'craftable'}
                              className={state === 'craftable' ? 'fs-btn-primary' : ''}
                              testId={`craft-${id}-${tier}`}
                              onActivate={() => craftWithCue(actions, () => actions.craftModuleTier(id, tier))}
                            >
                              ⚒ {formatCount(tierDef.salvageCost)}
                            </NavButton>
                            {state !== 'craftable' && <span className="fs-tier-why">{CRAFT_STATE_LABEL[state]}</span>}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </section>
      ))}
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
