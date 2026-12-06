// Fire Sharker v1.0 — Hangar EVOLUTIONS tab: all weapon evolution branches as spacious `auto-fit`
// Arsenal cards (state ribbon · cost · inline craft-only / equip buttons), gated by Tech Tier and
// Blueprints. The Inspector holds `CRAFT & EQUIP`.
import type { EvolutionId } from '@content/types';
import { EVOLUTIONS } from '@content/weapons';
import { STRINGS_EN } from '@content/strings.en';
import { Icon, NavButton, cx } from '../kit';
import { WEAPON_HUE } from '../format';
import { CostTag } from '../viz/CostTag';
import { ShotPatternPreview } from '../viz/ShotPatternPreview';
import { craftRibbon, equipEvolutionPatch, evolutionCraftState, isEvolutionEquipped, salvageShort } from './hangarModel';
import { StateRibbon, craftWithCue, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

const ALL_EVOLUTIONS = Object.keys(EVOLUTIONS) as EvolutionId[];
/** Headline branches get top billing. */
const FEATURED: readonly EvolutionId[] = ['evol_flame_backdraft', 'evol_spread_flak'];

const ORDERED_EVOLUTIONS: readonly EvolutionId[] = [...ALL_EVOLUTIONS].sort((a, b) => {
  const ta = EVOLUTIONS[a].techTier;
  const tb = EVOLUTIONS[b].techTier;
  if (ta !== tb) return ta - tb;
  const fa = FEATURED.indexOf(a);
  const fb = FEATURED.indexOf(b);
  return (fa < 0 ? 99 : fa) - (fb < 0 ? 99 : fb);
});

export function EvolutionPanel({ save, pilot, loadout, actions, nav, inspecting }: HangarPanelProps) {
  const alloc = createAllocator(nav);
  const tag = pilot === 0 ? '1P' : '2P';

  const card = (id: EvolutionId) => {
    const def = EVOLUTIONS[id];
    const state = evolutionCraftState(save, id);
    const equipped = isEvolutionEquipped(loadout, id);
    const weapon = STRINGS_EN.weapons[def.baseWeaponId].name.toUpperCase();
    return (
      <article
        key={id}
        className={cx('fs-hangar-card has-thumb', `hue-${WEAPON_HUE[def.baseWeaponId]}`, `is-${state}`, equipped && 'is-equipped')}
        data-testid={`evolution-${id}`}
        data-state={state}
        onPointerMove={() => nav.inspect({ kind: 'evolution', id })}
      >
        <ShotPatternPreview
          weaponId={def.baseWeaponId}
          level={2}
          evolutionId={id}
          active={inspecting?.kind === 'evolution' && inspecting.id === id}
          autoMorph
          scale={1}
          className="fs-hangar-card-thumb"
        />
        <header className="fs-hangar-card-head">
          <span className="fs-hangar-card-kicker">
            {weapon} · TECH LV {def.techTier}
          </span>
          <StateRibbon ribbon={craftRibbon(state, equipped, salvageShort(save, def.salvageCost))} />
        </header>
        <h4 className="fs-hangar-card-title">{STRINGS_EN.evolutions[id].name.toUpperCase()}</h4>
        <p className="fs-hangar-card-desc">{STRINGS_EN.evolutions[id].desc}</p>
        <footer className="fs-hangar-card-foot">
          {state === 'owned' ? (
            <>
              <span className="fs-hangar-card-note">{equipped ? `ON ${tag} ${loadout.secondaryEvolutionId === id ? 'SECONDARY' : 'PRIMARY'}` : 'IN HANGAR'}</span>
              <NavButton
                nav={alloc.next({ kind: 'evolution', id })}
                className={equipped ? 'fs-hangar-btn' : 'fs-hangar-btn is-go'}
                pressed={equipped}
                testId={`equip-${id}`}
                onActivate={() => {
                  actions.playUiCue('ui_confirm');
                  const hp = loadout.secondaryEvolutionId === id ? 'secondary' : 'primary';
                  actions.updatePilotLoadout(pilot, equipped ? equipEvolutionPatch(loadout, null, hp) : equipEvolutionPatch(loadout, id));
                }}
              >
                {equipped ? 'UNEQUIP' : `EQUIP ${tag}`}
              </NavButton>
            </>
          ) : (
            <>
              <CostTag cost={def.salvageCost} currency="salvage" have={save.salvage} compact />
              <NavButton
                nav={alloc.next({ kind: 'evolution', id })}
                disabled={state !== 'craftable'}
                className={cx('fs-hangar-btn', state === 'craftable' && 'is-craft')}
                testId={`craft-${id}`}
                onActivate={() => craftWithCue(actions, () => actions.craftEvolution(id))}
              >
                <Icon name="craft" size={12} /> CRAFT
              </NavButton>
            </>
          )}
        </footer>
      </article>
    );
  };

  const view = (
    <div className="fs-hangar-pane" data-testid="panel-evolutions">
      <section className="fs-hangar-block">
        <h3 className="fs-hangar-blockhead">
          WEAPON EVOLUTIONS <span className="fs-hangar-blockhint">ONE ACTIVE BRANCH PER WEAPON · CRAFT WITH SALVAGE</span>
        </h3>
        <div className="fs-hangar-grid is-evo">{ORDERED_EVOLUTIONS.map(card)}</div>
      </section>
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
