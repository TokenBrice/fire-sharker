// Fire Sharker v0.1 — Hangar BLUEPRINTS tab: archive + Fragment Exchange
// (3 Fragments → unlock the Blueprint of your choice).
import type { BlueprintId } from '@content/types';
import { BLUEPRINTS } from '@content/modules';
import { STRINGS_EN } from '@content/strings.en';
import { Badge, NavButton, Pips, cx } from '../kit';
import { FRAGMENT_EXCHANGE_COST, MODULE_TIER_SHORT, pipStates } from '../format';
import { blueprintProgress, blueprintState } from './hangarModel';
import { craftWithCue, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

const HIGHLIGHT: Readonly<Partial<Record<BlueprintId, string>>> = {
  bp_mod_shield_graze_siphon: 'SECTOR 1 BOSS · GUARANTEED DROP',
  bp_mod_wing_point_defense: 'v0.1b FIELD-READY',
};

const ORDER = (Object.keys(BLUEPRINTS) as BlueprintId[]).sort((a, b) => {
  const ha = HIGHLIGHT[a] !== undefined ? 0 : 1;
  const hb = HIGHLIGHT[b] !== undefined ? 0 : 1;
  return ha - hb || BLUEPRINTS[a].techTier - BLUEPRINTS[b].techTier;
});

export function BlueprintPanel({ save, actions, nav, goToTab }: HangarPanelProps) {
  const alloc = createAllocator(nav);
  const unlockedCount = ORDER.filter((id) => save.unlockedBlueprints.includes(id)).length;

  const view = (
    <div className="fs-tab-panel" data-testid="panel-blueprints">
      <section className="fs-exchange" aria-label="Fragment exchange">
        <div className="fs-exchange-rate">
          <span className="fs-exchange-num" data-testid="fragment-balance">
            {save.blueprintFragments}
          </span>
          <span className="fs-readout-label">{STRINGS_EN.hud.fragments}</span>
        </div>
        <div className="fs-exchange-copy">
          <h3 className="fs-section-head">FRAGMENT EXCHANGE</h3>
          <p>
            <b>{FRAGMENT_EXCHANGE_COST} FRAGMENTS → UNLOCK ANY CHOSEN BLUEPRINT.</b> Boss kills and Full Dismantles drop fragments; the
            Sector 1 Colossus always yields its Blueprint on first clear.
          </p>
        </div>
        <div className="fs-exchange-count">
          {unlockedCount}/{ORDER.length}
          <span className="fs-readout-label">ARCHIVED</span>
        </div>
      </section>

      <div className="fs-card-grid">
        {ORDER.map((id) => {
          const def = BLUEPRINTS[id];
          const state = blueprintState(save, id);
          const prog = blueprintProgress(save, id);
          const highlight = HIGHLIGHT[id];
          const target = def.target;
          return (
            <article
              key={id}
              className={cx('fs-bp-card', state === 'unlocked' && 'is-unlocked', highlight !== undefined && 'is-featured')}
              data-testid={`blueprint-${id}`}
              data-state={state}
            >
              <header className="fs-card-head">
                <Badge tone={def.techTier === 1 ? 'emerald' : 'off'}>TECH TIER {def.techTier}</Badge>
                {state === 'preview' && (
                  <Badge tone="off" testId={`blueprint-preview-${id}`}>
                    PREVIEW · POST-v0.1
                  </Badge>
                )}
                <span className="fs-dim">{target.kind === 'module' ? `MODULE · ${MODULE_TIER_SHORT[target.tier]}` : 'EVOLUTION'}</span>
              </header>
              {highlight !== undefined && (
                <div className="fs-bp-flag">
                  <Badge tone="amber">★ {highlight}</Badge>
                </div>
              )}
              <h4 className="fs-card-title">{STRINGS_EN.blueprints[id].name.toUpperCase()}</h4>
              <p className="fs-card-desc">{STRINGS_EN.blueprints[id].desc}</p>
              <div className="fs-card-foot">
                {state === 'unlocked' ? (
                  <>
                    <Badge tone="emerald">✓ UNLOCKED</Badge>
                    <NavButton
                      nav={alloc.next()}
                      testId={`goto-craft-${id}`}
                      onActivate={() => goToTab(target.kind === 'module' ? 'modules' : 'evolutions')}
                    >
                      CRAFT ▸
                    </NavButton>
                  </>
                ) : (
                  <>
                    <span className="fs-bp-progress" title="Collected fragment progress">
                      <Pips states={pipStates(prog.have, prog.need)} tone="emerald" label="Fragment progress" />
                    </span>
                    <NavButton
                      nav={alloc.next()}
                      disabled={state !== 'exchangeable'}
                      className={state === 'exchangeable' ? 'fs-btn-primary' : ''}
                      testId={`unlock-${id}`}
                      {...(state === 'preview' ? { ariaLabel: `${STRINGS_EN.blueprints[id].name}: preview, not craftable in v0.1` } : {})}
                      onActivate={() => {
                        if (state === 'exchangeable') craftWithCue(actions, () => actions.unlockBlueprintWithFragments(id));
                      }}
                    >
                      {state === 'preview' ? '◇ PREVIEW · NOT EXCHANGEABLE' : `◆ ${FRAGMENT_EXCHANGE_COST} FRAGMENTS → UNLOCK`}
                    </NavButton>
                  </>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
