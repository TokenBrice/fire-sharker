// Fire Sharker v1.0 — Hangar SQUADRON tab: 4 sub-pills (`RANK & PERKS | PRESETS | LIVERIES | CONTRACTS`)
// wired into the dynamic `subtabs` focus zone (`tabs.down -> subtabs -> arsenal`, `arsenal.up -> subtabs`).
import { useState } from 'react';
import { CONTRACT_ORDER, CONTRACTS } from '@content/contracts';
import { LIVERIES, LIVERY_ORDER, needsCoopLiveryContrastTrim, type LiveryRamp } from '@content/liveries';
import { STRINGS_EN } from '@content/strings.en';
import {
  SQUADRON_RANK_THRESHOLDS,
  moduleSlotCapacityForRank,
  presetSlotsForRank,
  rerollsForRank,
} from '@content/unlockRules';
import { Badge, Icon, NavButton, cx } from '../kit';
import { WEAPON_SHORT, formatCount } from '../format';
import { CostTag } from '../viz/CostTag';
import { salvageShort, type HangarSubject } from './hangarModel';
import { StateRibbon, craftWithCue, createAllocator, useReportCount, type HangarPanelProps } from './panelNav';

export type SquadronSubTab = 'rank' | 'presets' | 'liveries' | 'contracts';

export const SQUADRON_SUBTABS: readonly { readonly id: SquadronSubTab; readonly label: string }[] = [
  { id: 'rank', label: 'RANK & PERKS' },
  { id: 'presets', label: 'PRESETS' },
  { id: 'liveries', label: 'LIVERIES' },
  { id: 'contracts', label: 'CONTRACTS' },
];

export interface SquadronRankMilestone {
  readonly rank: number;
  readonly xp: number;
  readonly perks: string;
  readonly detail: string;
}

export const SQUADRON_RANK_LADDER: readonly SquadronRankMilestone[] = [
  { rank: 1, xp: SQUADRON_RANK_THRESHOLDS[0], perks: '2 MODULE SLOTS · STARTER TRINITY', detail: 'Base squadron wing capacity: 2 equipped module slots, 0 presets, 0 shared rerolls.' },
  { rank: 2, xp: SQUADRON_RANK_THRESHOLDS[1], perks: '2 LOADOUT PRESETS · BOSS PRACTICE PHASE SELECT', detail: 'Unlock 2 named loadout preset slots and Phase 1–3 selection in Boss Practice.' },
  { rank: 3, xp: SQUADRON_RANK_THRESHOLDS[2], perks: '3 MODULE SLOTS', detail: 'Expand active hangar bay capacity from 2 to 3 simultaneous module slots.' },
  { rank: 4, xp: SQUADRON_RANK_THRESHOLDS[3], perks: '1 SHARED RETROFIT REROLL · BOSS PRACTICE LV 4', detail: 'Gain 1 shared Squadron Retrofit reroll per sortie and Weapon Lv 4 toggle in Boss Practice.' },
  { rank: 5, xp: SQUADRON_RANK_THRESHOLDS[4], perks: '4 LOADOUT PRESETS', detail: 'Expand named loadout preset storage from 2 to 4 slots.' },
  { rank: 6, xp: SQUADRON_RANK_THRESHOLDS[5], perks: '4 MODULE SLOTS (ALL 4 ACTIVE)', detail: 'Unlock full 4-slot hangar configuration (Shield Core + Wingman + Ordnance + Avionics). Ranks 7+ every +1,500 XP.' },
];

const MAX_PRESET_SLOTS = 4;

function hexColor(rgb: number): string {
  return `#${(rgb & 0xffffff).toString(16).padStart(6, '0')}`;
}

function rampColors(ramp: LiveryRamp): readonly string[] {
  return [
    hexColor(ramp.outline),
    hexColor(ramp.deep),
    hexColor(ramp.dark),
    hexColor(ramp.main),
    hexColor(ramp.light),
    hexColor(ramp.hi),
    hexColor(ramp.stripe),
  ];
}

function firstSubjectForSubTab(st: SquadronSubTab): HangarSubject {
  switch (st) {
    case 'rank':
      return { kind: 'rank', rank: SQUADRON_RANK_LADDER[0]!.rank };
    case 'presets':
      return { kind: 'preset', slotIndex: 0 };
    case 'liveries':
      return { kind: 'livery', id: LIVERY_ORDER[0]! };
    case 'contracts':
      return { kind: 'contract', id: CONTRACT_ORDER[0]! };
  }
}

export function SquadronPanel({ save, coop, pilot, actions, nav }: HangarPanelProps) {
  const [subTab, setSubTab] = useState<SquadronSubTab>('rank');
  const alloc = createAllocator(nav);
  const tag = pilot === 0 ? '1P' : '2P';

  const maxPresets = presetSlotsForRank(save.squadronRank);
  const moduleCap = moduleSlotCapacityForRank(save.squadronRank);
  const rerolls = rerollsForRank(save.squadronRank);
  const contrastTrimActive = coop && needsCoopLiveryContrastTrim(save.equippedLiveries[0], save.equippedLiveries[1]);
  const armedContractId =
    save.contracts.armedId !== null && save.contracts.armedId in CONTRACTS
      ? (save.contracts.armedId as keyof typeof CONTRACTS)
      : null;

  const selectSubTab = (next: SquadronSubTab): void => {
    actions.playUiCue('ui_nav');
    setSubTab(next);
    nav.resetArsenalZone();
    nav.syncInspect(firstSubjectForSubTab(next));
  };

  const view = (
    <div className="fs-hangar-pane fs-hangar-squadron" data-testid="panel-squadron" data-subtab={subTab}>
      {/* Dynamic `subtabs` focus zone (tabs.down -> subtabs -> arsenal) */}
      <div className="fs-squadron-subtabs" role="tablist" aria-label="Squadron sections">
        {SQUADRON_SUBTABS.map((st) => (
          <NavButton
            key={st.id}
            nav={alloc.next(undefined, { zone: 'subtabs' })}
            role="tab"
            selected={subTab === st.id}
            className={cx('fs-squadron-subbtn', subTab === st.id && 'is-active')}
            testId={`squadron-subtab-${st.id}`}
            onActivate={() => selectSubTab(st.id)}
          >
            {st.label}
          </NavButton>
        ))}
      </div>

      {/* ── RANK & PERKS ── */}
      {subTab === 'rank' && (
        <section className="fs-hangar-block" data-testid="squadron-pane-rank" aria-label="Squadron Rank and Perks">
          <header className="fs-hangar-blockhead">
            RANK {String(save.squadronRank).padStart(2, '0')} · {formatCount(save.squadronXp)} XP
            <span className="fs-hangar-blockhint">
              UTILITY-ONLY PERKS (0 PASSIVE DPS/HP) · SLOTS {moduleCap}/4 · PRESETS {maxPresets}/4 · REROLLS {rerolls}
            </span>
          </header>
          <div className="fs-rank-ladder">
            {SQUADRON_RANK_LADDER.map((m) => {
              const unlocked = save.squadronRank >= m.rank;
              const subject = { kind: 'rank', rank: m.rank } as const;
              return (
                <NavButton
                  key={m.rank}
                  nav={alloc.next(subject)}
                  className={cx('fs-rank-row', unlocked ? 'is-unlocked' : 'is-locked')}
                  testId={`squadron-rank-${m.rank}`}
                  onActivate={() => actions.playUiCue('ui_nav')}
                >
                  <span className="fs-rank-num">R{m.rank}</span>
                  <span className="fs-rank-perks">{m.perks}</span>
                  <span className="fs-rank-xp">{formatCount(m.xp)} XP</span>
                  <StateRibbon ribbon={unlocked ? { label: 'UNLOCKED', tone: 'emerald' } : { label: 'LOCKED', tone: 'off' }} />
                </NavButton>
              );
            })}
          </div>
        </section>
      )}

      {/* ── PRESETS ── */}
      {subTab === 'presets' && (
        <section className="fs-hangar-block" data-testid="squadron-pane-presets" aria-label="Loadout presets">
          <header className="fs-hangar-blockhead">
            LOADOUT PRESETS ({maxPresets}/{MAX_PRESET_SLOTS} SLOTS UNLOCKED)
            <span className="fs-hangar-blockhint">R2 UNLOCKS 2 SLOTS · R5 UNLOCKS 4 SLOTS</span>
          </header>
          <div className="fs-hangar-grid">
            {[0, 1, 2, 3].map((slotIndex) => {
              const unlocked = slotIndex < maxPresets;
              const reqRank = slotIndex < 2 ? 2 : 5;
              const canonicalId = `preset_${slotIndex + 1}`;
              const entry = save.loadoutPresets.find((p) => p.id === canonicalId) ?? null;
              const subject = { kind: 'preset', slotIndex } as const;
              return (
                <article
                  key={slotIndex}
                  className={cx('fs-hangar-card fs-preset-card', !unlocked && 'is-classified')}
                  data-testid={`preset-slot-${slotIndex}`}
                  data-state={unlocked ? (entry ? 'saved' : 'empty') : 'locked'}
                  onPointerMove={() => nav.inspect(subject)}
                >
                  <header className="fs-hangar-card-head">
                    <span className="fs-hangar-card-kicker">SLOT {slotIndex + 1}</span>
                    <StateRibbon
                      ribbon={
                        !unlocked
                          ? { label: `RANK ${reqRank}`, tone: 'off' }
                          : entry !== null
                            ? { label: 'SAVED', tone: 'cyan' }
                            : { label: 'EMPTY', tone: 'off' }
                      }
                    />
                  </header>
                  <h4 className="fs-hangar-card-title">{entry ? entry.name.toUpperCase() : `PRESET ${slotIndex + 1}`}</h4>
                  <p className="fs-hangar-card-desc">
                    {!unlocked
                      ? `Reach Squadron Rank ${reqRank} to unlock this preset slot.`
                      : entry !== null
                        ? `${STRINGS_EN.airframes[entry.loadout.airframeId].name.toUpperCase()} · ${WEAPON_SHORT[entry.loadout.primaryWeaponId]}${entry.loadout.secondaryWeaponId ? ` + ${WEAPON_SHORT[entry.loadout.secondaryWeaponId]}` : ''}`
                        : `Save ${tag}'s current airframe, weapons and modules into this slot.`}
                  </p>
                  <footer className="fs-hangar-card-foot">
                    <NavButton
                      nav={alloc.next(subject)}
                      disabled={!unlocked}
                      className={cx('fs-hangar-btn', unlocked && 'is-craft')}
                      testId={`preset-save-${slotIndex}`}
                      onActivate={() => craftWithCue(actions, () => actions.savePreset(slotIndex, undefined, pilot))}
                    >
                      SAVE {tag}
                    </NavButton>
                    <NavButton
                      nav={alloc.next(subject)}
                      disabled={!unlocked || entry === null}
                      className={cx('fs-hangar-btn', unlocked && entry !== null && 'is-go')}
                      testId={`preset-apply-${slotIndex}`}
                      onActivate={() => craftWithCue(actions, () => actions.applyPreset(slotIndex, pilot))}
                    >
                      APPLY {tag}
                    </NavButton>
                  </footer>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* ── LIVERIES ── */}
      {subTab === 'liveries' && (
        <section className="fs-hangar-block" data-testid="squadron-pane-liveries" aria-label="Squadron liveries">
          <header className="fs-hangar-blockhead">
            SQUADRON LIVERIES ({save.unlockedLiveries.length}/{LIVERY_ORDER.length} OWNED)
            <span className="fs-hangar-blockhint">
              {coop
                ? `COSMETIC ONLY · 1P: ${LIVERIES[save.equippedLiveries[0]].name} · 2P: ${LIVERIES[save.equippedLiveries[1]].name}`
                : `COSMETIC ONLY · 1P: ${LIVERIES[save.equippedLiveries[0]].name}`}
            </span>
          </header>
          {contrastTrimActive && (
            <div className="fs-banner tone-amber fs-livery-contrast" data-testid="livery-contrast-notice">
              <Icon name="warning" size={12} /> 2P CO-OP: AUTO-CONTRAST TRIM ACTIVE — P1 &amp; P2 SHARE THE{' '}
              <strong>{LIVERIES[save.equippedLiveries[0]].colorGroup.toUpperCase()}</strong> COLOR GROUP (HIGH-VISIBILITY P2 WING BANDS APPLIED IN CO-OP).
            </div>
          )}
          <div className="fs-hangar-grid">
            {LIVERY_ORDER.map((id) => {
              const def = LIVERIES[id];
              const owned = save.unlockedLiveries.includes(id);
              const equippedP1 = save.equippedLiveries[0] === id;
              const equippedP2 = save.equippedLiveries[1] === id;
              const equippedForPilot = pilot === 0 ? equippedP1 : equippedP2;
              const affordable = !owned && def.salvageCost > 0 && save.salvage >= def.salvageCost;
              const short = salvageShort(save, def.salvageCost);
              const subject = { kind: 'livery', id } as const;
              const contractName =
                def.rewardContractId !== null && def.rewardContractId in CONTRACTS
                  ? CONTRACTS[def.rewardContractId as keyof typeof CONTRACTS].name
                  : null;
              return (
                <article
                  key={id}
                  className={cx('fs-hangar-card fs-livery-card', equippedForPilot && 'is-equipped', affordable && 'is-craftable')}
                  data-testid={`livery-${id}`}
                  data-color-group={def.colorGroup}
                  data-owned={owned ? 'true' : 'false'}
                  onPointerMove={() => nav.inspect(subject)}
                >
                  <header className="fs-hangar-card-head">
                    <span className="fs-hangar-card-kicker">GROUP · {def.colorGroup.toUpperCase()}</span>
                    <StateRibbon
                      ribbon={
                        equippedForPilot
                          ? { label: `EQUIPPED ${tag}`, tone: 'emerald' }
                          : owned
                            ? { label: 'OWNED', tone: 'cyan' }
                            : affordable
                              ? { label: 'PURCHASABLE', tone: 'amber' }
                              : { label: `NEED ${formatCount(short)}`, tone: 'crimson' }
                      }
                    />
                  </header>
                  <h4 className="fs-hangar-card-title">{def.name}</h4>
                  <div className="fs-livery-swatches" aria-label={`${def.name} color ramp`}>
                    {rampColors(def.ramp).map((hex, i) => (
                      <i key={i} style={{ backgroundColor: hex }} title={hex} />
                    ))}
                  </div>
                  <p className="fs-hangar-card-desc">{def.description}</p>
                  {contractName !== null && !owned && (
                    <Badge tone="violet">CONTRACT REWARD · {contractName.toUpperCase()}</Badge>
                  )}
                  {(equippedP1 || equippedP2) && (
                    <span className="fs-livery-pilots">
                      {equippedP1 && <Badge tone="p1">1P</Badge>}
                      {equippedP2 && <Badge tone="p2">2P</Badge>}
                    </span>
                  )}
                  <footer className="fs-hangar-card-foot">
                    {!owned && <CostTag cost={def.salvageCost} currency="salvage" have={save.salvage} compact />}
                    <NavButton
                      nav={alloc.next(subject)}
                      {...(owned ? { pressed: equippedForPilot } : {})}
                      disabled={owned ? equippedForPilot : !affordable}
                      className={cx('fs-hangar-btn', owned ? !equippedForPilot && 'is-go' : affordable && 'is-craft')}
                      testId={owned ? `livery-equip-${id}` : `livery-buy-${id}`}
                      onActivate={() => {
                        if (owned) actions.equipLivery(pilot, id);
                        else craftWithCue(actions, () => actions.purchaseLivery(id));
                      }}
                    >
                      {owned ? (
                        equippedForPilot ? `EQUIPPED ${tag}` : `EQUIP ${tag}`
                      ) : (
                        <>
                          <Icon name="craft" size={11} /> BUY
                        </>
                      )}
                    </NavButton>
                  </footer>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* ── CONTRACTS ── */}
      {subTab === 'contracts' && (
        <section className="fs-hangar-block" data-testid="squadron-pane-contracts" aria-label="Challenge contracts">
          <header className="fs-hangar-blockhead">
            CHALLENGE CONTRACTS ({save.contracts.completedIds.length}/{CONTRACT_ORDER.length} COMPLETED)
            <span className="fs-hangar-blockhint" data-testid="contracts-header-hint">
              {armedContractId !== null
                ? `ARMED: ${CONTRACTS[armedContractId].name.toUpperCase()} · ENTRY FEE IS NON-REFUNDABLE`
                : 'ENTRY FEE IS NON-REFUNDABLE · COSMETIC REWARDS'}
            </span>
          </header>
          <div className="fs-hangar-grid">
            {CONTRACT_ORDER.map((id) => {
              const def = CONTRACTS[id];
              const completed = save.contracts.completedIds.includes(id);
              const armed = save.contracts.armedId === id;
              const affordable = !completed && !armed && save.salvage >= def.entryFeeSalvage;
              const short = salvageShort(save, def.entryFeeSalvage);
              const subject = { kind: 'contract', id } as const;
              return (
                <article
                  key={id}
                  className={cx('fs-hangar-card fs-contract-card', completed && 'is-equipped', armed && 'is-craftable')}
                  data-testid={`contract-${id}`}
                  data-state={completed ? 'completed' : armed ? 'armed' : affordable ? 'ready' : 'unaffordable'}
                  onPointerMove={() => nav.inspect(subject)}
                >
                  <header className="fs-hangar-card-head">
                    <span className="fs-hangar-card-kicker">BADGE · {def.rewardBadgeName}</span>
                    <StateRibbon
                      ribbon={
                        completed
                          ? { label: 'COMPLETED', tone: 'emerald' }
                          : armed
                            ? { label: 'ARMED', tone: 'amber' }
                            : affordable
                              ? { label: 'READY', tone: 'cyan' }
                              : { label: `NEED ${formatCount(short)}`, tone: 'crimson' }
                      }
                    />
                  </header>
                  <h4 className="fs-hangar-card-title">{def.name.toUpperCase()}</h4>
                  <p className="fs-hangar-card-desc">{def.description}</p>
                  {def.rewardLiveryId !== null && (
                    <Badge tone="violet">REWARD LIVERY · {LIVERIES[def.rewardLiveryId].name}</Badge>
                  )}
                  <footer className="fs-hangar-card-foot">
                    {!completed && !armed && (
                      <CostTag cost={def.entryFeeSalvage} currency="salvage" have={save.salvage} compact />
                    )}
                    <NavButton
                      nav={alloc.next(subject)}
                      {...(armed ? { pressed: true } : {})}
                      disabled={completed || (!armed && !affordable)}
                      className={cx('fs-hangar-btn', !completed && !armed && affordable && 'is-craft')}
                      testId={`contract-arm-${id}`}
                      onActivate={() => {
                        if (completed) return;
                        if (armed) craftWithCue(actions, () => actions.armContract(null));
                        else craftWithCue(actions, () => actions.armContract(id));
                      }}
                    >
                      {completed ? (
                        '✓ COMPLETED'
                      ) : armed ? (
                        'DISARM'
                      ) : (
                        <>
                          <Icon name="target" size={11} /> ARM
                        </>
                      )}
                    </NavButton>
                  </footer>
                </article>
              );
            })}
          </div>
          {armedContractId !== null && (
            <div className="fs-contract-armed-bar">
              <Badge tone="amber" testId="contract-armed-badge">
                ARMED · {CONTRACTS[armedContractId].name.toUpperCase()}
              </Badge>
              <NavButton
                nav={alloc.next({ kind: 'contract', id: armedContractId })}
                className="fs-hangar-btn"
                testId="contract-clear"
                onActivate={() => craftWithCue(actions, () => actions.armContract(null))}
              >
                CLEAR ARMED CONTRACT
              </NavButton>
            </div>
          )}
        </section>
      )}
    </div>
  );
  useReportCount(nav, alloc.count());
  return view;
}
