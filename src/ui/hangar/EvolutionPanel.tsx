// Fire Sharker v0.1 — Hangar EVOLUTIONS tab: v0.1b playable Tech Tier 1 branches
// (craft with Salvage, equip in one click) plus Tier 2 preview cards.
import type { EvolutionId } from '@content/types';
import { EVOLUTIONS } from '@content/weapons';
import { V01B_PLAYABLE_EVOLUTIONS } from '@content/modules';
import { STRINGS_EN } from '@content/strings.en';
import { Badge, NavButton, cx } from '../kit';
import { WEAPON_HUE, WEAPON_SHORT, formatCount } from '../format';
import { CRAFT_STATE_LABEL, equipEvolutionPatch, evolutionCraftState, isEvolutionEquipped } from './hangarModel';
import { craftWithCue, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

const ALL_EVOLUTIONS = Object.keys(EVOLUTIONS) as EvolutionId[];
/** Headline v0.1b branches get top billing. */
const FEATURED: readonly EvolutionId[] = ['evol_flame_backdraft', 'evol_spread_flak'];

const sortEvos = (ids: readonly EvolutionId[]): EvolutionId[] =>
  [...ids].sort((a, b) => {
    const fa = FEATURED.indexOf(a);
    const fb = FEATURED.indexOf(b);
    return (fa < 0 ? 99 : fa) - (fb < 0 ? 99 : fb);
  });

export function EvolutionPanel({ save, pilot, loadout, actions, nav }: HangarPanelProps) {
  const alloc = createAllocator(nav);
  const playable = sortEvos(ALL_EVOLUTIONS.filter((id) => V01B_PLAYABLE_EVOLUTIONS.has(id)));
  const preview = ALL_EVOLUTIONS.filter((id) => !V01B_PLAYABLE_EVOLUTIONS.has(id));

  const card = (id: EvolutionId) => {
    const def = EVOLUTIONS[id];
    const state = evolutionCraftState(save, id);
    const equipped = isEvolutionEquipped(loadout, id);
    const featured = FEATURED.includes(id);
    const isPreview = state === 'preview';
    return (
      <article
        key={id}
        className={cx('fs-evo-card', `hue-${WEAPON_HUE[def.baseWeaponId]}`, featured && 'is-featured', isPreview && 'is-preview', equipped && 'is-equipped')}
        data-testid={`evolution-${id}`}
        data-state={state}
      >
        <header className="fs-card-head">
          <Badge tone={def.techTier === 1 ? 'emerald' : 'off'}>TECH TIER {def.techTier}</Badge>
          <span className="fs-dim">{WEAPON_SHORT[def.baseWeaponId]}</span>
          {equipped && <Badge tone="emerald">{STRINGS_EN.hangar.equipped}</Badge>}
        </header>
        <h4 className="fs-card-title">{STRINGS_EN.evolutions[id].name.toUpperCase()}</h4>
        <p className="fs-card-desc">{STRINGS_EN.evolutions[id].desc}</p>
        {isPreview ? (
          <div className="fs-card-foot">
            <NavButton nav={alloc.next()} disabled className="fs-btn-preview" testId={`preview-${id}`} onActivate={() => undefined}>
              🔒 PREVIEW
            </NavButton>
            {def.blueprintId !== null && <span className="fs-dim">{STRINGS_EN.blueprints[def.blueprintId].name.toUpperCase()}</span>}
          </div>
        ) : state === 'owned' ? (
          <div className="fs-card-foot">
            <NavButton
              nav={alloc.next()}
              className={equipped ? '' : 'fs-btn-primary'}
              pressed={equipped}
              testId={`equip-${id}`}
              onActivate={() => {
                actions.playUiCue('ui_confirm');
                const hp = loadout.secondaryEvolutionId === id ? 'secondary' : 'primary';
                actions.updatePilotLoadout(pilot, equipped ? equipEvolutionPatch(loadout, null, hp) : equipEvolutionPatch(loadout, id));
              }}
            >
              {equipped ? 'UNEQUIP' : `EQUIP ${pilot === 0 ? '1P' : '2P'}`}
            </NavButton>
          </div>
        ) : (
          <div className="fs-card-foot">
            <NavButton
              nav={alloc.next()}
              disabled={state !== 'craftable'}
              className={state === 'craftable' ? 'fs-btn-primary' : ''}
              testId={`craft-${id}`}
              onActivate={() => craftWithCue(actions, () => actions.craftEvolution(id))}
            >
              ⚒ CRAFT · {formatCount(def.salvageCost)} SALVAGE
            </NavButton>
            {state !== 'craftable' && <Badge tone={state === 'insufficient_salvage' ? 'crimson' : 'off'}>{CRAFT_STATE_LABEL[state]}</Badge>}
          </div>
        )}
      </article>
    );
  };

  const view = (
    <div className="fs-tab-panel" data-testid="panel-evolutions">
      <section className="fs-hangar-section">
        <h3 className="fs-section-head">
          HORIZONTAL EVOLUTIONS <Badge tone="emerald">TECH TIER 1</Badge> <span className="fs-dim">· ONE ACTIVE BRANCH PER WEAPON</span>
        </h3>
        <div className="fs-card-grid">{playable.map(card)}</div>
      </section>
      <section className="fs-hangar-section">
        <h3 className="fs-section-head">
          TIER 2 PREVIEW <span className="fs-dim">· BLUEPRINT-GATED</span>
        </h3>
        <div className="fs-card-grid">{preview.map(card)}</div>
      </section>
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
