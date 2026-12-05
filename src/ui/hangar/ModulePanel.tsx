// Fire Sharker v0.2 — Hangar MODULES tab: field-ready behavioral modules per slot, each with its 3 tiers
// (Standard / Military / Prototype + mandatory drawback) as crisp cells with inline craft-only / equip
// buttons. Non-playable modules collapse into one `CLASSIFIED · HIGHER TECH LEVELS` disclosure.
import type { ModuleId, ModuleSlot } from '@content/types';
import { MODULES, V01B_PLAYABLE_MODULES } from '@content/modules';
import { STRINGS_EN } from '@content/strings.en';
import { Badge, Icon, NavButton, cx } from '../kit';
import { MODULE_SLOT_LABEL, MODULE_SLOT_ORDER, MODULE_TIER_ORDER, describeDrawback, describeModuleEffect } from '../format';
import { CostTag } from '../viz/CostTag';
import { craftRibbon, moduleTierCraftState, salvageShort } from './hangarModel';
import { ClassifiedDisclosure, StateRibbon, craftWithCue, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

const ALL_MODULES = Object.values(MODULES);
const PLAYABLE_BY_SLOT: readonly (readonly [ModuleSlot, readonly ModuleId[]])[] = MODULE_SLOT_ORDER.map(
  (slot) => [slot, ALL_MODULES.filter((m) => m.slot === slot && V01B_PLAYABLE_MODULES.has(m.id)).map((m) => m.id)] as const,
).filter(([, ids]) => ids.length > 0);
const CLASSIFIED: readonly ModuleId[] = MODULE_SLOT_ORDER.flatMap((slot) =>
  ALL_MODULES.filter((m) => m.slot === slot && !V01B_PLAYABLE_MODULES.has(m.id)).map((m) => m.id),
);

const TIER_TONE = { standard: 'cyan', military: 'amber', prototype: 'crimson' } as const;

export function ModulePanel({ save, pilot, loadout, actions, nav, classifiedOpen, onToggleClassified }: HangarPanelProps) {
  const alloc = createAllocator(nav);
  const tag = pilot === 0 ? '1P' : '2P';

  const moduleCard = (id: ModuleId, slot: ModuleSlot) => {
    const def = MODULES[id];
    const equippedHere = loadout.modules[slot]?.moduleId === id;
    return (
      <article key={id} className={cx('fs-hangar-modcard', equippedHere && 'is-equipped')} data-testid={`module-${id}`}>
        <header className="fs-hangar-modhead">
          <h4 className="fs-hangar-card-title">{STRINGS_EN.modules[id].name.toUpperCase()}</h4>
          <span className="fs-hangar-card-kicker">{MODULE_SLOT_LABEL[slot]}</span>
          <p className="fs-hangar-card-desc">{STRINGS_EN.modules[id].desc}</p>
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
                <span className="fs-hangar-tiereffect">{describeModuleEffect(tierDef.effect)}</span>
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

  const classifiedNav = CLASSIFIED.length > 0 ? alloc.next() : null;
  const classifiedCards = classifiedOpen
    ? CLASSIFIED.map((id) => {
        const def = MODULES[id];
        return (
          <article
            key={id}
            className="fs-hangar-card is-classified"
            data-testid={`module-${id}`}
            data-state="preview"
            onPointerMove={() => nav.inspect({ kind: 'module', id, tier: 'standard' })}
          >
            <header className="fs-hangar-card-head">
              <span className="fs-hangar-card-kicker">{MODULE_SLOT_LABEL[def.slot]}</span>
              <StateRibbon ribbon={craftRibbon('preview', false, 0)} />
            </header>
            <h4 className="fs-hangar-card-title">{STRINGS_EN.modules[id].name.toUpperCase()}</h4>
            <p className="fs-hangar-card-desc">{STRINGS_EN.modules[id].desc}</p>
            <footer className="fs-hangar-card-foot">
              <span className="fs-hangar-card-note">3 TIERS · HIGHER TECH LEVEL</span>
              <NavButton
                nav={alloc.next({ kind: 'module', id, tier: 'standard' })}
                disabled
                className="fs-hangar-btn"
                testId={`preview-${id}`}
                onActivate={() => undefined}
              >
                <Icon name="lock" size={11} /> CLASSIFIED
              </NavButton>
            </footer>
          </article>
        );
      })
    : null;

  const view = (
    <div className="fs-hangar-pane" data-testid="panel-modules">
      {PLAYABLE_BY_SLOT.map(([slot, ids]) => {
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
      {classifiedNav !== null && (
        <ClassifiedDisclosure tab="modules" nav={classifiedNav} open={classifiedOpen} count={CLASSIFIED.length} onToggle={onToggleClassified}>
          <div className="fs-hangar-grid">{classifiedCards}</div>
        </ClassifiedDisclosure>
      )}
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
