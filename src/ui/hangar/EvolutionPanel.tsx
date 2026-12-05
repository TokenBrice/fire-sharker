// Fire Sharker v0.2 — Hangar EVOLUTIONS tab: field-ready weapon evolution branches as spacious `auto-fit`
// Arsenal cards (state ribbon · cost · inline craft-only / equip buttons), with every non-playable branch
// collapsed into one `CLASSIFIED · HIGHER TECH LEVELS` disclosure. The Inspector holds `CRAFT & EQUIP`.
import type { EvolutionId } from '@content/types';
import { EVOLUTIONS } from '@content/weapons';
import { V01B_PLAYABLE_EVOLUTIONS } from '@content/modules';
import { STRINGS_EN } from '@content/strings.en';
import { Icon, NavButton, cx } from '../kit';
import { WEAPON_HUE } from '../format';
import { CostTag } from '../viz/CostTag';
import { ShotPatternPreview } from '../viz/ShotPatternPreview';
import { craftRibbon, equipEvolutionPatch, evolutionCraftState, isEvolutionEquipped, salvageShort } from './hangarModel';
import { ClassifiedDisclosure, StateRibbon, craftWithCue, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

const ALL_EVOLUTIONS = Object.keys(EVOLUTIONS) as EvolutionId[];
/** Headline branches get top billing. */
const FEATURED: readonly EvolutionId[] = ['evol_flame_backdraft', 'evol_spread_flak'];

const sortEvos = (ids: readonly EvolutionId[]): EvolutionId[] =>
  [...ids].sort((a, b) => {
    const fa = FEATURED.indexOf(a);
    const fb = FEATURED.indexOf(b);
    return (fa < 0 ? 99 : fa) - (fb < 0 ? 99 : fb);
  });

const PLAYABLE = sortEvos(ALL_EVOLUTIONS.filter((id) => V01B_PLAYABLE_EVOLUTIONS.has(id)));
const CLASSIFIED = ALL_EVOLUTIONS.filter((id) => !V01B_PLAYABLE_EVOLUTIONS.has(id));

export function EvolutionPanel({ save, pilot, loadout, actions, nav, classifiedOpen, onToggleClassified, inspecting }: HangarPanelProps) {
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

  const classifiedNav = CLASSIFIED.length > 0 ? alloc.next() : null;
  const classifiedCards = classifiedOpen
    ? CLASSIFIED.map((id) => {
        const def = EVOLUTIONS[id];
        return (
          <article
            key={id}
            className={cx('fs-hangar-card is-classified', `hue-${WEAPON_HUE[def.baseWeaponId]}`)}
            data-testid={`evolution-${id}`}
            data-state="preview"
            onPointerMove={() => nav.inspect({ kind: 'evolution', id })}
          >
            <header className="fs-hangar-card-head">
              <span className="fs-hangar-card-kicker">
                {STRINGS_EN.weapons[def.baseWeaponId].name.toUpperCase()} · TECH LV {def.techTier}
              </span>
              <StateRibbon ribbon={craftRibbon('preview', false, 0)} />
            </header>
            <h4 className="fs-hangar-card-title">{STRINGS_EN.evolutions[id].name.toUpperCase()}</h4>
            <p className="fs-hangar-card-desc">{STRINGS_EN.evolutions[id].desc}</p>
            <footer className="fs-hangar-card-foot">
              <span className="fs-hangar-card-note">
                {def.blueprintId !== null ? `NEEDS ${STRINGS_EN.blueprints[def.blueprintId].name.toUpperCase()}` : `TECH LEVEL ${def.techTier}`}
              </span>
              <NavButton nav={alloc.next({ kind: 'evolution', id })} disabled className="fs-hangar-btn" testId={`preview-${id}`} onActivate={() => undefined}>
                <Icon name="lock" size={11} /> CLASSIFIED
              </NavButton>
            </footer>
          </article>
        );
      })
    : null;

  const view = (
    <div className="fs-hangar-pane" data-testid="panel-evolutions">
      <section className="fs-hangar-block">
        <h3 className="fs-hangar-blockhead">
          WEAPON EVOLUTIONS <span className="fs-hangar-blockhint">ONE ACTIVE BRANCH PER WEAPON · CRAFT WITH SALVAGE</span>
        </h3>
        <div className="fs-hangar-grid is-evo">{PLAYABLE.map(card)}</div>
      </section>
      {classifiedNav !== null && (
        <ClassifiedDisclosure tab="evolutions" nav={classifiedNav} open={classifiedOpen} count={CLASSIFIED.length} onToggle={onToggleClassified}>
          <div className="fs-hangar-grid">{classifiedCards}</div>
        </ClassifiedDisclosure>
      )}
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
