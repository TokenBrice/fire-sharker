// Fire Sharker v0.4 — Hangar TECH TREE tab: 10-node Mirror of Night permanent utility upgrades.
// Clean zero-scroll 2×5 grid at 1280×720 with full keyboard/gamepad spatial nav & Inspector sync.
import { Icon, NavButton, Pips, cx } from '../kit';
import { pipStates } from '../format';
import { CostTag } from '../viz/CostTag';
import { mirrorRankTotals } from './hangarModel';
import { StateRibbon, craftWithCue, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

export function TechTreePanel({ save, mirrorNodes, actions, nav }: HangarPanelProps) {
  const alloc = createAllocator(nav);
  const totals = mirrorRankTotals(save.mirrorRanks);

  const view = (
    <div className="fs-hangar-pane fs-hangar-techtree" data-testid="panel-tech_tree">
      <section className="fs-hangar-block" aria-labelledby="tt-head">
        <h3 id="tt-head" className="fs-hangar-blockhead">
          MIRROR OF NIGHT · SQUADRON TECH TREE
          <span className="fs-hangar-blockhint" data-testid="mirror-rank-total">
            {totals.invested}/{totals.max} RANKS · UTILITY &amp; BUILDCRAFT (0 DPS NODES)
          </span>
        </h3>
        <div className="fs-mirror-grid" role="list" aria-label="Mirror of Night nodes">
          {mirrorNodes.map((node) => {
            const maxed = node.nextCost === null || node.rank >= node.maxRank;
            const summary = maxed
              ? (node.rankSummaries[node.maxRank - 1] ?? node.description)
              : (node.rankSummaries[node.rank] ?? node.description);
            const subject = { kind: 'mirror', id: node.id } as const;
            return (
              <article
                key={node.id}
                role="listitem"
                className={cx(
                  'fs-mirror-card',
                  maxed && 'is-maxed',
                  !maxed && node.canAfford && 'is-affordable',
                  node.rank > 0 && !maxed && 'is-active',
                )}
                data-testid={`mirror-node-${node.id}`}
                data-rank={node.rank}
                data-max-rank={node.maxRank}
                data-state={maxed ? 'maxed' : node.canAfford ? 'affordable' : 'locked'}
                onPointerMove={() => nav.inspect(subject)}
              >
                <div className="fs-mirror-card-top">
                  <span className="fs-mirror-card-name">{node.name.toUpperCase()}</span>
                  <span className="fs-mirror-card-ranks">
                    <Pips
                      states={pipStates(node.rank, node.maxRank)}
                      tone={maxed ? 'emerald' : 'cyan'}
                      label={`${node.name} rank`}
                    />
                    <span className="fs-mirror-rank-num">
                      {node.rank}/{node.maxRank}
                    </span>
                  </span>
                  <span className="fs-mirror-card-cost">
                    {maxed ? (
                      <StateRibbon ribbon={{ label: 'MAXED', tone: 'emerald' }} />
                    ) : (
                      <CostTag cost={node.nextCost!} currency="salvage" have={save.salvage} compact />
                    )}
                  </span>
                </div>
                <div className="fs-mirror-card-foot">
                  <p className="fs-mirror-card-summary" title={summary}>
                    {summary}
                  </p>
                  <NavButton
                    nav={alloc.next(subject)}
                    disabled={maxed || !node.canAfford}
                    className={cx('fs-hangar-btn fs-mirror-btn', !maxed && node.canAfford && 'is-craft')}
                    testId={`upgrade-${node.id}`}
                    ariaLabel={
                      maxed
                        ? `${node.name}: maxed`
                        : node.canAfford
                          ? `Upgrade ${node.name} to rank ${node.rank + 1} for ${node.nextCost} salvage`
                          : `${node.name}: need ${node.nextCost! - save.salvage} more salvage`
                    }
                    onActivate={() => {
                      if (!maxed && node.canAfford) {
                        craftWithCue(actions, () => actions.upgradeMirrorNode(node.id));
                      }
                    }}
                  >
                    {maxed ? (
                      'MAXED'
                    ) : (
                      <>
                        <Icon name="craft" size={11} /> {node.rank === 0 ? 'UNLOCK' : `RANK ${node.rank + 1}`}
                      </>
                    )}
                  </NavButton>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );

  useReportCount(nav, alloc.count());
  return view;
}
