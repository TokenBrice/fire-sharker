// Fire Sharker v1.0 — Hangar BLUEPRINTS tab: Fragment Exchange strip (3 Fragments → unlock any
// Tech-Tier-eligible Blueprint) + blueprint cards gated directly by Squadron Tech Tier.
import type { BlueprintId } from '@content/types';
import { BLUEPRINTS } from '@content/modules';
import { STRINGS_EN } from '@content/strings.en';
import { Badge, Icon, NavButton, Pips, cx } from '../kit';
import { FRAGMENT_EXCHANGE_COST, MODULE_TIER_SHORT, pipStates } from '../format';
import { CostTag, CurrencyAmount } from '../viz/CostTag';
import { blueprintProgress, blueprintState, type BlueprintState, type HangarSubject, type Ribbon } from './hangarModel';
import { StateRibbon, craftWithCue, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

const HIGHLIGHT: Readonly<Partial<Record<BlueprintId, string>>> = {
  bp_mod_shield_graze_siphon: 'SECTOR 1 BOSS · GUARANTEED DROP',
  bp_mod_wing_point_defense: 'FIELD-READY',
};

const ORDER = (Object.keys(BLUEPRINTS) as BlueprintId[]).sort((a, b) => {
  const ha = HIGHLIGHT[a] !== undefined ? 0 : 1;
  const hb = HIGHLIGHT[b] !== undefined ? 0 : 1;
  return ha - hb || BLUEPRINTS[a].techTier - BLUEPRINTS[b].techTier;
});

const RIBBON: Readonly<Record<BlueprintState, Ribbon>> = {
  unlocked: { label: 'ARCHIVED', tone: 'emerald' },
  exchangeable: { label: 'EXCHANGEABLE', tone: 'violet' },
  collecting: { label: 'COLLECTING', tone: 'off' },
  tier_locked: { label: 'TECH LOCKED', tone: 'off' },
};

/** Subject of the item a blueprint unlocks (for `goto-craft-*`). */
function targetMatch(id: BlueprintId): (s: HangarSubject) => boolean {
  const t = BLUEPRINTS[id].target;
  if (t.kind === 'module') return (s) => s.kind === 'module' && s.id === t.moduleId && s.tier === t.tier;
  if (t.kind === 'airframe') return (s) => s.kind === 'airframe' && s.id === t.airframeId;
  return (s) => s.kind === 'evolution' && s.id === t.evolutionId;
}

export function BlueprintPanel({ save, actions, nav, goToTab }: HangarPanelProps) {
  const alloc = createAllocator(nav);
  const unlockedCount = ORDER.filter((id) => save.unlockedBlueprints.includes(id)).length;

  const head = (id: BlueprintId, ribbon: Ribbon) => {
    const def = BLUEPRINTS[id];
    const target = def.target;
    const kindLabel =
      target.kind === 'module'
        ? `MODULE · ${MODULE_TIER_SHORT[target.tier]}`
        : target.kind === 'airframe'
          ? 'AIRFRAME'
          : 'EVOLUTION';
    return (
      <header className="fs-hangar-card-head">
        <span className="fs-hangar-card-kicker">
          {kindLabel} · TECH LV {def.techTier}
        </span>
        <StateRibbon ribbon={ribbon} />
      </header>
    );
  };

  const card = (id: BlueprintId) => {
    const def = BLUEPRINTS[id];
    const state = blueprintState(save, id);
    const prog = blueprintProgress(save, id);
    const highlight = HIGHLIGHT[id];
    const target = def.target;
    const subject = { kind: 'blueprint', id } as const;
    const targetTab = target.kind === 'module' ? 'modules' : target.kind === 'airframe' ? 'loadout' : 'evolutions';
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
                  goToTab(targetTab, targetMatch(id));
                }}
              >
                CRAFT <Icon name="chevronRight" size={10} />
              </NavButton>
            </>
          ) : state === 'tier_locked' ? (
            <>
              <Badge tone="off" testId={`blueprint-tier-lock-${id}`}>
                <Icon name="lock" size={10} /> REQUIRES TECH LV {def.techTier}
              </Badge>
              <NavButton
                nav={alloc.next(subject)}
                disabled
                className="fs-hangar-btn"
                testId={`unlock-${id}`}
                ariaLabel={`${STRINGS_EN.blueprints[id].name}: requires Tech Level ${def.techTier}`}
                onActivate={() => undefined}
              >
                <Icon name="lock" size={11} /> TECH LV {def.techTier}
              </NavButton>
            </>
          ) : target.kind === 'airframe' ? (
            <>
              <Badge tone="violet">
                <Icon name="lock" size={10} /> CAMPAIGN BOSS DROP
              </Badge>
              <NavButton
                nav={alloc.next(subject)}
                disabled
                className="fs-hangar-btn"
                testId={`unlock-${id}`}
                ariaLabel={`${STRINGS_EN.blueprints[id].name}: Campaign Act boss drop only`}
                onActivate={() => undefined}
              >
                BOSS DROP
              </NavButton>
            </>
          ) : (
            <>
              <span className="fs-hangar-bpprog" title="Collected fragment progress">
                <Pips states={pipStates(prog.have, prog.need)} tone="violet" label="Fragment progress" />
              </span>
              <CostTag cost={def.fragmentsRequired} currency="fragments" have={save.blueprintFragments} compact />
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

  const view = (
    <div className="fs-hangar-pane" data-testid="panel-blueprints">
      <section className="fs-hangar-exchange" aria-label="Fragment exchange">
        <span className="fs-hangar-exchange-bal">
          <span className="fs-readout-label">BALANCE</span>
          <CurrencyAmount amount={save.blueprintFragments} currency="fragments" testId="fragment-balance" className="fs-hangar-exchange-num" />
        </span>
        <p className="fs-hangar-exchange-copy">
          <b>FRAGMENT EXCHANGE · {FRAGMENT_EXCHANGE_COST} FRAGMENTS → ANY UNLOCKED-TIER BLUEPRINT.</b> Boss kills and Full Dismantles drop
          fragments; the Sector 1 Colossus always yields its Blueprint on first clear.
        </p>
        <span className="fs-hangar-exchange-count">
          <b>
            {unlockedCount}/{ORDER.length}
          </b>
          <span className="fs-readout-label">ARCHIVED</span>
        </span>
      </section>

      <div className="fs-hangar-grid">{ORDER.map(card)}</div>
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
