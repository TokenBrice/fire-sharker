// Fire Sharker v1.0 — Hangar MASTERY tab: 5-node Weapon Mastery trees for all 3 starter weapons.
//
// Each weapon tracks Mastery XP across [120, 300, 600, 1000, 1500] XP + Salvage unlock thresholds:
//   - 3 Calibration nodes (+5% base damage each, hard-capped at +15% MAX)
//   - 2 DPS-neutral Horizontal utility nodes (pickup comfort, swap-ramp trim, focus steer; 0 DPS)
//   - Node 2 (300 XP) unlocks the weapon's Tech Tier 2 Evolution branch.
import { MASTERY_TREES, MAX_MASTERY_BONUS_BPS, computeWeaponMasterySummary } from '@content/mastery';
import { STRINGS_EN } from '@content/strings.en';
import { Badge, Gauge, Icon, NavButton, cx } from '../kit';
import { WEAPON_HUE, WEAPON_ORDER, WEAPON_SHORT, formatCount, ratioPercent } from '../format';
import { CostTag } from '../viz/CostTag';
import { masteryNodeState, salvageShort, type MasteryNodeState, type Ribbon } from './hangarModel';
import { StateRibbon, craftWithCue, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

function masteryRibbon(state: MasteryNodeState, short: number): Ribbon {
  switch (state) {
    case 'unlocked':
      return { label: 'UNLOCKED', tone: 'emerald' };
    case 'unlockable':
      return { label: 'READY', tone: 'amber' };
    case 'insufficient_salvage':
      return { label: `NEED ${formatCount(short)}`, tone: 'crimson' };
    case 'insufficient_xp':
      return { label: 'NEED XP', tone: 'off' };
    case 'needs_previous':
      return { label: 'LOCKED', tone: 'off' };
  }
}

export function MasteryPanel({ save, actions, nav }: HangarPanelProps) {
  const alloc = createAllocator(nav);

  const view = (
    <div className="fs-hangar-pane fs-hangar-mastery" data-testid="panel-mastery">
      {WEAPON_ORDER.map((weaponId) => {
        const tree = MASTERY_TREES[weaponId];
        const entry = save.weaponMastery[weaponId];
        const summary = computeWeaponMasterySummary(weaponId, entry);
        const maxXp = tree.nodes[tree.nodes.length - 1]!.xpRequired;
        const xpPct = ratioPercent(entry.xp, maxXp);
        const hue = WEAPON_HUE[weaponId];

        return (
          <section
            key={weaponId}
            className={cx('fs-hangar-block fs-mastery-weapon', `hue-${hue}`)}
            data-testid={`mastery-tree-${weaponId}`}
            aria-labelledby={`mastery-head-${weaponId}`}
          >
            <header className="fs-hangar-blockhead fs-mastery-head">
              <span id={`mastery-head-${weaponId}`} className="fs-mastery-title">
                {STRINGS_EN.weapons[weaponId].name.toUpperCase()} ({WEAPON_SHORT[weaponId]})
              </span>
              <Badge tone="amber" testId={`mastery-cal-${weaponId}`}>
                CALIBRATION +{summary.bonusBps / 100}% / +{MAX_MASTERY_BONUS_BPS / 100}% MAX
              </Badge>
              <span className="fs-hangar-blockhint" data-testid={`mastery-xp-${weaponId}`}>
                {formatCount(entry.xp)} / {formatCount(maxXp)} XP
              </span>
            </header>

            <Gauge percent={xpPct} tone={hue} segments={15} className="is-thin" label={`${STRINGS_EN.weapons[weaponId].name} mastery XP`} />

            <div className="fs-mastery-track">
              {tree.nodes.map((node) => {
                const state = masteryNodeState(save, weaponId, node.index);
                const short = salvageShort(save, node.salvageCost);
                const subject = { kind: 'mastery', weaponId, nodeIndex: node.index } as const;
                const isCalibration = node.kind === 'calibration';
                return (
                  <article
                    key={node.id}
                    className={cx('fs-mastery-node', `is-${state}`, isCalibration ? 'is-calibration' : 'is-horizontal')}
                    data-testid={`mastery-${weaponId}-${node.index}`}
                    data-state={state}
                    data-kind={node.kind}
                    onPointerMove={() => nav.inspect(subject)}
                  >
                    <header className="fs-mastery-node-head">
                      <span className="fs-mastery-step">N{node.index + 1}</span>
                      <Badge tone={isCalibration ? 'amber' : 'cyan'}>
                        {isCalibration ? '+5% CALIBRATION' : 'DPS-NEUTRAL UTILITY'}
                      </Badge>
                      <StateRibbon ribbon={masteryRibbon(state, short)} />
                    </header>
                    <h4 className="fs-mastery-node-name">{node.name.toUpperCase()}</h4>
                    <p className="fs-mastery-node-desc">{node.description}</p>
                    <div className="fs-mastery-node-req">
                      <span className={cx('fs-mastery-xp-req', entry.xp >= node.xpRequired && 'is-met')}>
                        {formatCount(node.xpRequired)} XP
                      </span>
                      {node.unlocksSecondEvolution && (
                        <Badge tone="violet">2ND EVO GATE</Badge>
                      )}
                    </div>
                    <footer className="fs-mastery-node-foot">
                      {state !== 'unlocked' && (
                        <CostTag cost={node.salvageCost} currency="salvage" have={save.salvage} compact />
                      )}
                      <NavButton
                        nav={alloc.next(subject)}
                        {...(state === 'unlocked' ? { pressed: true } : {})}
                        disabled={state !== 'unlocked' && state !== 'unlockable'}
                        className={cx('fs-hangar-btn', state === 'unlockable' && 'is-craft')}
                        testId={`unlock-mastery-${weaponId}-${node.index}`}
                        onActivate={() => {
                          if (state === 'unlockable') {
                            craftWithCue(actions, () => actions.unlockMasteryNode(weaponId, node.index));
                          }
                        }}
                      >
                        {state === 'unlocked' ? (
                          '✓ OWNED'
                        ) : (
                          <>
                            <Icon name={state === 'unlockable' ? 'craft' : 'lock'} size={11} />
                            {state === 'unlockable'
                              ? 'UNLOCK'
                              : state === 'insufficient_salvage'
                                ? 'NEED SALVAGE'
                                : state === 'insufficient_xp'
                                  ? 'NEED XP'
                                  : 'LOCKED'}
                          </>
                        )}
                      </NavButton>
                    </footer>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
