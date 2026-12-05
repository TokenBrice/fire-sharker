// Fire Sharker v0.2 — Hangar BLUEPRINTS tab: Fragment Exchange strip (3 Fragments → unlock the Blueprint of
// your choice) + field-ready blueprint cards; every not-yet-playable blueprint collapses into the single
// `CLASSIFIED · HIGHER TECH LEVELS` disclosure (never exchangeable, so Fragments can't be burned on it).
import type { BlueprintId } from '@content/types';
import { BLUEPRINTS } from '@content/modules';
import { STRINGS_EN } from '@content/strings.en';
import { Badge, Icon, NavButton, Pips, cx } from '../kit';
import { FRAGMENT_EXCHANGE_COST, MODULE_TIER_SHORT, pipStates } from '../format';
import { CostTag, CurrencyAmount } from '../viz/CostTag';
import { blueprintProgress, blueprintState, type HangarSubject, type Ribbon } from './hangarModel';
import { ClassifiedDisclosure, StateRibbon, craftWithCue, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

const HIGHLIGHT: Readonly<Partial<Record<BlueprintId, string>>> = {
  bp_mod_shield_graze_siphon: 'SECTOR 1 BOSS · GUARANTEED DROP',
  bp_mod_wing_point_defense: 'FIELD-READY',
};

const ORDER = (Object.keys(BLUEPRINTS) as BlueprintId[]).sort((a, b) => {
  const ha = HIGHLIGHT[a] !== undefined ? 0 : 1;
  const hb = HIGHLIGHT[b] !== undefined ? 0 : 1;
  return ha - hb || BLUEPRINTS[a].techTier - BLUEPRINTS[b].techTier;
});

const RIBBON: Readonly<Record<'unlocked' | 'exchangeable' | 'collecting', Ribbon>> = {
  unlocked: { label: 'ARCHIVED', tone: 'emerald' },
  exchangeable: { label: 'EXCHANGEABLE', tone: 'violet' },
  collecting: { label: 'COLLECTING', tone: 'off' },
};

/** Subject of the item a blueprint unlocks (for `goto-craft-*`). */
function targetMatch(id: BlueprintId): (s: HangarSubject) => boolean {
  const t = BLUEPRINTS[id].target;
  return t.kind === 'module'
    ? (s) => s.kind === 'module' && s.id === t.moduleId && s.tier === t.tier
    : (s) => s.kind === 'evolution' && s.id === t.evolutionId;
}

export function BlueprintPanel({ save, actions, nav, goToTab, classifiedOpen, onToggleClassified }: HangarPanelProps) {
  const alloc = createAllocator(nav);
  const unlockedCount = ORDER.filter((id) => save.unlockedBlueprints.includes(id)).length;
  const playable = ORDER.filter((id) => blueprintState(save, id) !== 'preview');
  const classified = ORDER.filter((id) => blueprintState(save, id) === 'preview');

  const head = (id: BlueprintId, ribbon: Ribbon) => {
    const def = BLUEPRINTS[id];
    const target = def.target;
    return (
      <header className="fs-hangar-card-head">
        <span className="fs-hangar-card-kicker">
          {target.kind === 'module' ? `MODULE · ${MODULE_TIER_SHORT[target.tier]}` : 'EVOLUTION'} · TECH LV {def.techTier}
        </span>
        <StateRibbon ribbon={ribbon} />
      </header>
    );
  };

  const card = (id: BlueprintId) => {
    const def = BLUEPRINTS[id];
    const state = blueprintState(save, id);
    if (state === 'preview') return null;
    const prog = blueprintProgress(save, id);
    const highlight = HIGHLIGHT[id];
    const target = def.target;
    const subject = { kind: 'blueprint', id } as const;
    return (
      <article
        key={id}
        className={cx('fs-hangar-card hue-violet', `is-${state}`, highlight !== undefined && 'is-featured')}
        data-testid={`blueprint-${id}`}
        data-state={state}
        onPointerMove={() => nav.inspect(subject)}
      >
        {head(id, RIBBON[state])}
        <h4 className="fs-hangar-card-title">{STRINGS_EN.blueprints[id].name.toUpperCase()}</h4>
        {highlight !== undefined && (
          <span className="fs-hangar-card-flag">
            <Icon name="star" size={11} /> {highlight}
          </span>
        )}
        <p className="fs-hangar-card-desc">{STRINGS_EN.blueprints[id].desc}</p>
        <footer className="fs-hangar-card-foot">
          {state === 'unlocked' ? (
            <>
              <Badge tone="emerald">✓ UNLOCKED</Badge>
              <NavButton
                nav={alloc.next(subject)}
                className="fs-hangar-btn is-go"
                testId={`goto-craft-${id}`}
                onActivate={() => {
                  actions.playUiCue('ui_nav');
                  goToTab(target.kind === 'module' ? 'modules' : 'evolutions', targetMatch(id));
                }}
              >
                CRAFT <Icon name="chevronRight" size={10} />
              </NavButton>
            </>
          ) : (
            <>
              <span className="fs-hangar-bpprog" title="Collected fragment progress">
                <Pips states={pipStates(prog.have, prog.need)} tone="violet" label="Fragment progress" />
              </span>
              <CostTag cost={FRAGMENT_EXCHANGE_COST} currency="fragments" have={save.blueprintFragments} compact />
              <NavButton
                nav={alloc.next(subject)}
                disabled={state !== 'exchangeable'}
                className={cx('fs-hangar-btn', state === 'exchangeable' && 'is-craft')}
                testId={`unlock-${id}`}
                onActivate={() => {
                  if (state === 'exchangeable') craftWithCue(actions, () => actions.unlockBlueprintWithFragments(id));
                }}
              >
                UNLOCK
              </NavButton>
            </>
          )}
        </footer>
      </article>
    );
  };

  const classifiedNav = classified.length > 0 ? alloc.next() : null;
  const classifiedCards = classifiedOpen
    ? classified.map((id) => {
        const subject = { kind: 'blueprint', id } as const;
        return (
          <article
            key={id}
            className="fs-hangar-card is-classified hue-violet"
            data-testid={`blueprint-${id}`}
            data-state="preview"
            onPointerMove={() => nav.inspect(subject)}
          >
            {head(id, { label: 'CLASSIFIED', tone: 'off' })}
            <h4 className="fs-hangar-card-title">{STRINGS_EN.blueprints[id].name.toUpperCase()}</h4>
            <p className="fs-hangar-card-desc">{STRINGS_EN.blueprints[id].desc}</p>
            <footer className="fs-hangar-card-foot">
              <Badge tone="off" testId={`blueprint-preview-${id}`}>
                <Icon name="lock" size={10} /> HIGHER TECH LEVEL
              </Badge>
              <NavButton
                nav={alloc.next(subject)}
                disabled
                className="fs-hangar-btn"
                testId={`unlock-${id}`}
                ariaLabel={`${STRINGS_EN.blueprints[id].name}: classified, not exchangeable yet`}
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
    <div className="fs-hangar-pane" data-testid="panel-blueprints">
      <section className="fs-hangar-exchange" aria-label="Fragment exchange">
        <span className="fs-hangar-exchange-bal">
          <span className="fs-readout-label">BALANCE</span>
          <CurrencyAmount amount={save.blueprintFragments} currency="fragments" testId="fragment-balance" className="fs-hangar-exchange-num" />
        </span>
        <p className="fs-hangar-exchange-copy">
          <b>FRAGMENT EXCHANGE · {FRAGMENT_EXCHANGE_COST} FRAGMENTS → ANY FIELD-READY BLUEPRINT.</b> Boss kills and Full Dismantles drop
          fragments; the Sector 1 Colossus always yields its Blueprint on first clear.
        </p>
        <span className="fs-hangar-exchange-count">
          <b>
            {unlockedCount}/{ORDER.length}
          </b>
          <span className="fs-readout-label">ARCHIVED</span>
        </span>
      </section>

      <div className="fs-hangar-grid">{playable.map(card)}</div>

      {classifiedNav !== null && (
        <ClassifiedDisclosure tab="blueprints" nav={classifiedNav} open={classifiedOpen} count={classified.length} onToggle={onToggleClassified}>
          <div className="fs-hangar-grid">{classifiedCards}</div>
        </ClassifiedDisclosure>
      )}
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
