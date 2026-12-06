// Fire Sharker v0.2 — Squadron Hangar "Command Deck".
//
//   ┌ topbar ─ ◀ TITLE · SQUADRON HANGAR · RANK/XP · SALVAGE · FRAGMENTS · 1P|2P · EDIT 1P|2P · ▶ LAUNCH ┐
//   │ coop   ─ 2P input warning + ⇄ SWAP (only in 2P; explicitly placed grid row)                        │
//   │ bay 40% ─ ◀ AIRFRAME ▶ + unlock CTA │ arsenal 60% ─ LOADOUT · EVOLUTIONS · MODULES · BLUEPRINTS     │
//   │   ShipSchematic | ShotPatternPreview │   auto-fit card grid (scrolls on its own)                     │
//   │   6 StatBars (delta ghosts)          │   live Inspector: name · desc · deltas │ cost · CRAFT & EQUIP │
//   │   horizontal Power Budget            │                                                               │
//   └ footer ─ modality-aware PromptBar ──────────────────────────────────────────────────────────────────┘
//
// One zoned single cursor (topbar · coop · bay · tabs · arsenal · inspector) with explicit links and no
// wrap: → from the Arsenal edge never teleports to LAUNCH, ↓ from the Inspector never jumps to the header.
// Start/F launches, Q/E (LB/RB) cycle tabs, PgUp/PgDn (LT/RT) cycle airframes, Esc/B returns to Title.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GameActions, HangarDeepLink, HangarTabId, HudSnapshot, PowerBudgetReadout } from '@app/hudStore';
import type { ModuleSlot } from '@content/types';
import type { PilotLoadout, SquadronSaveV2 } from '@content/saveTypes';
import { AIRFRAMES } from '@content/airframes';
import { CONTRACTS } from '@content/contracts';
import { EVOLUTIONS } from '@content/weapons';
import { LIVERIES, needsCoopLiveryContrastTrim } from '@content/liveries';
import { MASTERY_TREES } from '@content/mastery';
import { BLUEPRINTS, MODULES } from '@content/modules';
import { STRINGS_EN } from '@content/strings.en';
import { presetSlotsForRank } from '@content/unlockRules';
import { useFocusNav, type FocusNavItemProps, type ZoneLinks } from '../nav/useFocusNav';
import { getModality } from '../nav/inputModality';
import { Badge, Gauge, Icon, NavButton, PromptBar, cx, useClickOnConfirm, type PromptAction, type Tone } from '../kit';
import {
  MAX_SHIELD_CHARGES_CAP,
  MODULE_SLOT_LABEL,
  WEAPON_HUE,
  WEAPON_SHORT,
  WEAPON_TAGLINE,
  describeDrawback,
  describeModuleEffect,
  formatBpsPercent,
  formatCount,
  ratioPercent,
  xpMilestone,
} from '../format';
import { BezelBadges } from '../hud/BezelBadges';
import { CoopInputWarning, isCoopInputBlocked } from '../overlays/CoopInputWarning';
import { ShipSchematic, SCHEMATIC_SOCKET_ORDER, SOCKET_LABEL, schematicSocketAnchor, type SocketId, type SocketState } from '../viz/ShipSchematic';
import { ShotPatternPreview } from '../viz/ShotPatternPreview';
import { StatBar } from '../viz/StatBar';
import { CostTag, CurrencyAmount } from '../viz/CostTag';
import { PREVIEW_LEVELS, type PreviewLevel } from '../viz/patternModel';
import { LoadoutPanel } from './LoadoutPanel';
import { EvolutionPanel } from './EvolutionPanel';
import { BlueprintPanel } from './BlueprintPanel';
import { ModulePanel } from './ModulePanel';
import { MasteryPanel } from './MasteryPanel';
import { SquadronPanel, SQUADRON_RANK_LADDER } from './SquadronPanel';
import {
  AIRFRAME_ORDER,
  airframeUnlockInfo,
  blueprintProgress,
  blueprintState,
  craftRibbon,
  equipEvolutionPatch,
  evolutionCraftState,
  isEvolutionEquipped,
  masteryNodeState,
  moduleTierCraftState,
  ownedModuleOptions,
  primaryWeaponPatch,
  readyCountByTab,
  salvageShort,
  sameSubject,
  secondaryWeaponPatch,
  shipStatRows,
  shipStats,
  statDelta,
  subjectFocusId,
  type HangarSubject,
  type Ribbon,
} from './hangarModel';
import { StateRibbon, craftWithCue, type HangarPanelProps, type HangarTab, type PanelNav } from './panelNav';
import './hangar.css';

export interface HangarScreenProps {
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
}

export const HANGAR_TABS: readonly { readonly id: HangarTab; readonly label: string }[] = [
  { id: 'loadout', label: 'LOADOUT' },
  { id: 'evolutions', label: 'EVOS' },
  { id: 'modules', label: 'MODULES' },
  { id: 'blueprints', label: 'PRINTS' },
  { id: 'mastery', label: 'MASTERY' },
  { id: 'squadron', label: 'SQUADRON' },
];

/** Zone graph: explicit links only, empty zones (e.g. `coop` in 1P, `subtabs` outside Squadron) are hopped over. */
export const HANGAR_ZONES: ZoneLinks = {
  topbar: { down: 'coop' },
  coop: { up: 'topbar', down: 'tabs' },
  bay: { up: 'coop', right: 'arsenal' },
  tabs: { up: 'coop', down: 'subtabs', left: 'bay' },
  subtabs: { up: 'tabs', down: 'arsenal', left: 'bay' },
  arsenal: { up: 'subtabs', down: 'inspector', left: 'bay' },
  inspector: { up: 'arsenal', left: 'bay' },
};

type Match = (s: HangarSubject) => boolean;
interface PendingFocus {
  readonly tab: HangarTab;
  readonly match: Match;
  tries: number;
}

const tabIndexOf = (id: HangarTabId | undefined): number => Math.max(0, HANGAR_TABS.findIndex((t) => t.id === id));
const deepLinkKey = (t: HangarDeepLink | null | undefined): string => (t ? `${t.tab ?? ''}|${t.focusId ?? ''}` : '');
const deepLinkPending = (t: HangarDeepLink | null | undefined): PendingFocus | null =>
  t?.focusId !== undefined ? { tab: t.tab ?? 'loadout', match: (s) => subjectFocusId(s) === t.focusId, tries: 0 } : null;

// ─────────────────────────────────────────────────────────────────────────────
// Horizontal Power Budget
// ─────────────────────────────────────────────────────────────────────────────

export function PowerBudgetStrip({ budget, pilot }: { readonly budget: PowerBudgetReadout; readonly pilot: 0 | 1 }) {
  const shieldCap = Math.max(MAX_SHIELD_CHARGES_CAP, budget.maxShieldCharges);
  const cells: boolean[] = [];
  for (let i = 1; i <= shieldCap; i++) cells.push(i <= budget.maxShieldCharges);
  const dpsPct = ratioPercent(budget.dpsBonusBps, budget.maxDpsBonusBps);
  const capPct = ratioPercent(Math.max(0, budget.capacitorBonusBps), budget.maxCapacitorBonusBps);
  return (
    <section className={cx('fs-hangar-power', `is-p${pilot + 1}`)} aria-label="Power budget" data-testid="power-budget">
      <header className="fs-hangar-power-head">
        <span className={cx('fs-pilot-tag', `is-p${pilot + 1}`)}>{pilot === 0 ? '1P' : '2P'}</span>
        <b>POWER BUDGET</b>
        <span className="fs-hangar-power-note" title="Permanent Hangar bonuses are hard-capped so a fresh pilot's skill still matters.">
          <Icon name="help" size={11} /> PERMANENT BONUSES · HARD-CAPPED SO SKILL STILL WINS
        </span>
        {budget.hasDrawbackPrototype && (
          <Badge tone="crimson" testId="budget-proto">
            ▼ PROTOTYPE DRAWBACK
          </Badge>
        )}
      </header>
      <div className={cx('fs-hangar-power-row', dpsPct >= 100 && 'is-capped')} data-testid="budget-dps">
        <span className="fs-hangar-power-label">DPS BONUS</span>
        <Gauge percent={dpsPct} tone="amber" segments={10} label={`DPS bonus ${formatBpsPercent(budget.dpsBonusBps)}`} />
        <span className="fs-hangar-power-value tone-amber">
          {formatBpsPercent(budget.dpsBonusBps)} <small>/ {formatBpsPercent(budget.maxDpsBonusBps, false)}</small>
        </span>
      </div>
      <div className={cx('fs-hangar-power-row', capPct >= 100 && 'is-capped')} data-testid="budget-capacitor">
        <span className="fs-hangar-power-label">GAUGE CHARGE</span>
        <Gauge percent={capPct} tone="cyan" segments={10} label={`Gauge charge bonus ${formatBpsPercent(budget.capacitorBonusBps)}`} />
        <span className={cx('fs-hangar-power-value', budget.capacitorBonusBps < 0 ? 'tone-crimson' : 'tone-cyan')}>
          {formatBpsPercent(budget.capacitorBonusBps)} <small>/ {formatBpsPercent(budget.maxCapacitorBonusBps, false)}</small>
        </span>
      </div>
      <div className="fs-hangar-power-row" data-testid="budget-shields" data-value={budget.maxShieldCharges}>
        <span className="fs-hangar-power-label">SHIELDS</span>
        <span className="fs-hangar-power-cells" role="img" aria-label={`Max shields ${budget.maxShieldCharges} of ${MAX_SHIELD_CHARGES_CAP}`}>
          {cells.map((on, i) => (
            <i key={i} className={cx(on && 'on', i >= MAX_SHIELD_CHARGES_CAP && 'is-over')} />
          ))}
        </span>
        <span className="fs-hangar-power-value tone-emerald">
          {budget.maxShieldCharges} <small>/ {MAX_SHIELD_CHARGES_CAP}</small>
        </span>
      </div>
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Inspector model
// ─────────────────────────────────────────────────────────────────────────────

interface InspectorChip {
  readonly text: string;
  readonly tone: Tone;
}

interface InspectorCta {
  readonly label: string;
  readonly testId: string;
  readonly enabled: boolean;
  readonly amber: boolean;
  readonly run: () => void;
}

interface InspectorView {
  readonly kicker: string;
  readonly title: string;
  readonly desc: string;
  readonly ribbon: Ribbon | null;
  readonly chips: readonly InspectorChip[];
  readonly cost: { readonly cost: number; readonly currency: 'salvage' | 'fragments'; readonly have: number } | null;
  readonly cta: InspectorCta;
  /** Gamepad X / keyboard C secondary action (craft-only, unequip …). */
  readonly alt: { readonly label: string; readonly run: () => void } | null;
}

interface InspectorCtx {
  readonly save: SquadronSaveV2;
  readonly coop: boolean;
  readonly loadout: PilotLoadout;
  readonly pilot: 0 | 1;
  readonly actions: GameActions;
  readonly tag: string;
  readonly goToTab: (tab: HangarTab, match?: Match) => void;
  readonly browseSlot: (slot: ModuleSlot) => void;
  readonly unlockAirframe: (id: SquadronSaveV2['p1Loadout']['airframeId']) => void;
}

const NO_ACTION = (label: string): InspectorCta => ({ label, testId: 'inspector-action', enabled: false, amber: false, run: () => undefined });

function inspectorView(subject: HangarSubject, c: InspectorCtx): InspectorView {
  const { save, loadout, pilot, actions, tag } = c;
  switch (subject.kind) {
    case 'airframe': {
      const id = subject.id;
      const def = AIRFRAMES[id];
      const info = airframeUnlockInfo(save, id);
      const selected = loadout.airframeId === id;
      const chips: InspectorChip[] = [
        { text: `BOMBS ${def.startingBombs}/${def.maxBombs}`, tone: 'neutral' },
        { text: `SWAP ${(def.swapRampTicks / 60).toFixed(2)}s`, tone: 'neutral' },
      ];
      if (def.capacitorRateBonusBps > 0) chips.push({ text: `GAUGE +${def.capacitorRateBonusBps / 100}%`, tone: 'emerald' });
      if (id === 'chassis_phantom') chips.push({ text: 'TRADE-OFF · 1 MAX SHIELD · NO GAUGE BONUS', tone: 'crimson' });
      if (info.state !== 'unlocked') chips.push({ text: info.summary, tone: 'violet' });
      const cta: InspectorCta =
        info.state === 'unlocked'
          ? selected
            ? NO_ACTION(`EQUIPPED ON ${tag}`)
            : {
                label: `SELECT FOR ${tag}`,
                testId: 'inspector-action',
                enabled: true,
                amber: false,
                run: () => {
                  actions.playUiCue('ui_confirm');
                  actions.selectAirframe(pilot, id);
                },
              }
          : info.state === 'affordable'
            ? { label: 'UNLOCK & EQUIP', testId: 'inspector-action', enabled: true, amber: true, run: () => c.unlockAirframe(id) }
            : NO_ACTION(info.currency === null ? 'LOCKED' : `NEED ${formatCount(info.cost - info.have)} MORE`);
      return {
        kicker: 'AIRFRAME',
        title: STRINGS_EN.airframes[id].name.toUpperCase(),
        desc: STRINGS_EN.airframes[id].desc,
        ribbon: selected ? { label: 'EQUIPPED', tone: 'emerald' } : info.state === 'unlocked' ? { label: 'READY', tone: 'cyan' } : { label: 'LOCKED', tone: 'off' },
        chips,
        cost: info.state !== 'unlocked' && info.currency !== null ? { cost: info.cost, currency: info.currency, have: info.have } : null,
        cta,
        alt: null,
      };
    }
    case 'weapon': {
      const id = subject.id;
      if (id === null) {
        return {
          kicker: 'SECONDARY HARDPOINT',
          title: 'NO SECONDARY',
          desc: 'Fly with a single weapon. Mount a Secondary to hot-swap in 0.25s with the swap button.',
          ribbon: loadout.secondaryWeaponId === null ? { label: 'MOUNTED', tone: 'emerald' } : null,
          chips: [],
          cost: null,
          cta:
            loadout.secondaryWeaponId === null
              ? NO_ACTION('MOUNTED')
              : { label: 'CLEAR SECONDARY', testId: 'inspector-action', enabled: true, amber: false, run: () => actions.updatePilotLoadout(pilot, secondaryWeaponPatch(loadout, null)) },
          alt: null,
        };
      }
      const hp = subject.hardpoint;
      const mounted = hp === 'primary' ? loadout.primaryWeaponId === id : loadout.secondaryWeaponId === id;
      const unlocked = save.unlockedWeapons.includes(id);
      const blocked = hp === 'secondary' && loadout.primaryWeaponId === id;
      const patch = hp === 'primary' ? primaryWeaponPatch(loadout, id) : secondaryWeaponPatch(loadout, id);
      return {
        kicker: `${hp === 'primary' ? 'PRIMARY' : 'SECONDARY'} WEAPON · POWER LV 1–4`,
        title: STRINGS_EN.weapons[id].name.toUpperCase(),
        desc: `${STRINGS_EN.weapons[id].desc} ${WEAPON_TAGLINE[id]}`,
        ribbon: mounted ? { label: 'MOUNTED', tone: 'emerald' } : unlocked ? { label: 'READY', tone: 'cyan' } : { label: 'LOCKED', tone: 'off' },
        chips: blocked ? [{ text: 'ALREADY ON PRIMARY', tone: 'off' }] : [],
        cost: null,
        cta:
          mounted || !unlocked || blocked || Object.keys(patch).length === 0
            ? NO_ACTION(mounted ? 'MOUNTED' : blocked ? 'ON PRIMARY' : 'LOCKED')
            : {
                label: `MOUNT AS ${hp === 'primary' ? 'PRIMARY' : 'SECONDARY'}`,
                testId: 'inspector-action',
                enabled: true,
                amber: false,
                run: () => {
                  actions.playUiCue('ui_confirm');
                  actions.updatePilotLoadout(pilot, patch);
                },
              },
        alt: null,
      };
    }
    case 'evolution': {
      const id = subject.id;
      const def = EVOLUTIONS[id];
      const state = evolutionCraftState(save, id);
      const equipped = isEvolutionEquipped(loadout, id);
      const short = salvageShort(save, def.salvageCost);
      const chips: InspectorChip[] = [
        { text: `${WEAPON_SHORT[def.baseWeaponId]} BRANCH`, tone: WEAPON_HUE[def.baseWeaponId] },
        { text: `TECH LEVEL ${def.techTier}`, tone: 'neutral' },
      ];
      if (def.blueprintId !== null) {
        chips.push({ text: `BLUEPRINT · ${STRINGS_EN.blueprints[def.blueprintId].name.toUpperCase()}`, tone: save.unlockedBlueprints.includes(def.blueprintId) ? 'emerald' : 'violet' });
      }
      const hp = loadout.secondaryEvolutionId === id ? 'secondary' : 'primary';
      const equip = (): void => actions.updatePilotLoadout(pilot, equipEvolutionPatch(loadout, id));
      let cta: InspectorCta;
      let alt: InspectorView['alt'] = null;
      if (state === 'craftable' || state === 'insufficient_salvage') {
        cta = {
          label: state === 'craftable' ? 'CRAFT & EQUIP' : `NEED ${formatCount(short)} MORE`,
          testId: `craft-equip-${id}`,
          enabled: state === 'craftable',
          amber: state === 'craftable',
          run: () => {
            actions.craftEvolution(id, pilot);
          },
        };
        if (state === 'craftable') alt = { label: 'CRAFT ONLY', run: () => craftWithCue(actions, () => actions.craftEvolution(id)) };
      } else if (state === 'owned') {
        cta = equipped
          ? {
              label: 'UNEQUIP',
              testId: 'inspector-action',
              enabled: true,
              amber: false,
              run: () => {
                actions.playUiCue('ui_confirm');
                actions.updatePilotLoadout(pilot, equipEvolutionPatch(loadout, null, hp));
              },
            }
          : {
              label: `EQUIP ${tag}`,
              testId: 'inspector-action',
              enabled: true,
              amber: false,
              run: () => {
                actions.playUiCue('ui_confirm');
                equip();
              },
            };
      } else {
        cta = NO_ACTION(state === 'needs_blueprint' ? 'NEEDS BLUEPRINT' : `TECH LEVEL ${def.techTier}`);
      }
      return {
        kicker: `WEAPON EVOLUTION · ${STRINGS_EN.weapons[def.baseWeaponId].name.toUpperCase()}`,
        title: STRINGS_EN.evolutions[id].name.toUpperCase(),
        desc: STRINGS_EN.evolutions[id].desc,
        ribbon: craftRibbon(state, equipped, short),
        chips,
        cost: state === 'owned' ? null : { cost: def.salvageCost, currency: 'salvage', have: save.salvage },
        cta,
        alt,
      };
    }
    case 'module': {
      const { id, tier } = subject;
      const def = MODULES[id];
      const tierDef = def.tiers.find((t) => t.tier === tier) ?? def.tiers[0];
      const state = moduleTierCraftState(save, id, tier);
      const slot = def.slot;
      const equipped = loadout.modules[slot]?.moduleId === id && loadout.modules[slot]?.tier === tier;
      const short = salvageShort(save, tierDef.salvageCost);
      const chips: InspectorChip[] = [{ text: describeModuleEffect(tierDef.behavior), tone: 'cyan' }];
      if (id === 'mod_avio_drone_focus' && loadout.modules.wingman === null) {
        chips.push({ text: 'NO WINGMAN EQUIPPED — DRONE FOCUS HAS NO TARGET', tone: 'crimson' });
      }
      if (tier === 'prototype') for (const d of def.drawbacks) chips.push({ text: `▼ ${describeDrawback(d)}`, tone: 'crimson' });
      const equip = (): void => actions.equipModule(pilot, slot, id, tier);
      let cta: InspectorCta;
      let alt: InspectorView['alt'] = null;
      if (state === 'craftable' || state === 'insufficient_salvage') {
        cta = {
          label: state === 'craftable' ? 'CRAFT & EQUIP' : `NEED ${formatCount(short)} MORE`,
          testId: `craft-equip-${id}-${tier}`,
          enabled: state === 'craftable',
          amber: state === 'craftable',
          run: () => {
            actions.craftModuleTier(id, tier, pilot);
          },
        };
        if (state === 'craftable') alt = { label: 'CRAFT ONLY', run: () => craftWithCue(actions, () => actions.craftModuleTier(id, tier)) };
      } else if (state === 'owned') {
        cta = {
          label: equipped ? 'UNEQUIP' : `EQUIP ${tag}`,
          testId: 'inspector-action',
          enabled: true,
          amber: false,
          run: () => {
            actions.playUiCue('ui_confirm');
            if (equipped) actions.equipModule(pilot, slot, null);
            else equip();
          },
        };
      } else {
        cta = NO_ACTION(
          state === 'needs_blueprint'
            ? 'NEEDS BLUEPRINT'
            : state === 'needs_previous_tier'
              ? 'CRAFT PREVIOUS TIER FIRST'
              : `TECH LEVEL ${tierDef.techTier}`,
        );
      }
      return {
        kicker: `${MODULE_SLOT_LABEL[slot]} MODULE · ${STRINGS_EN.moduleTiers[tier].toUpperCase()} · TECH LV ${tierDef.techTier}`,
        title: STRINGS_EN.modules[id].name.toUpperCase(),
        desc: STRINGS_EN.modules[id].desc,
        ribbon: craftRibbon(state, equipped, short),
        chips,
        cost: state === 'owned' ? null : { cost: tierDef.salvageCost, currency: 'salvage', have: save.salvage },
        cta,
        alt,
      };
    }
    case 'slot': {
      const slot = subject.slot;
      const cur = loadout.modules[slot];
      const owned = ownedModuleOptions(save, slot).length;
      const slotChips: InspectorChip[] =
        cur !== null ? [{ text: describeModuleEffect(MODULES[cur.moduleId].tiers.find((t) => t.tier === cur.tier)!.behavior), tone: 'cyan' }] : [];
      if (cur !== null && cur.moduleId === 'mod_avio_drone_focus' && loadout.modules.wingman === null) {
        slotChips.push({ text: 'NO WINGMAN EQUIPPED — DRONE FOCUS HAS NO TARGET', tone: 'crimson' });
      }
      return {
        kicker: `${tag} MODULE SLOT`,
        title: MODULE_SLOT_LABEL[slot],
        desc:
          cur !== null
            ? `${STRINGS_EN.modules[cur.moduleId].name} (${STRINGS_EN.moduleTiers[cur.tier]}) is fitted. ${STRINGS_EN.modules[cur.moduleId].desc}`
            : owned > 0
              ? `Empty. ${owned} owned module tier${owned === 1 ? '' : 's'} fit this slot — browse them in MODULES.`
              : 'Empty. Craft a module for this slot in MODULES (some need a Blueprint first).',
        ribbon: cur !== null ? { label: 'FITTED', tone: 'emerald' } : { label: 'EMPTY', tone: 'off' },
        chips: slotChips,
        cost: null,
        cta: { label: 'BROWSE MODULES', testId: 'inspector-action', enabled: true, amber: false, run: () => c.browseSlot(slot) },
        alt: cur !== null ? { label: 'UNEQUIP', run: () => actions.equipModule(pilot, slot, null) } : null,
      };
    }
    case 'blueprint': {
      const id = subject.id;
      const def = BLUEPRINTS[id];
      const state = blueprintState(save, id);
      const prog = blueprintProgress(save, id);
      const target = def.target;
      const targetName =
        target.kind === 'module'
          ? `${STRINGS_EN.modules[target.moduleId].name} (${STRINGS_EN.moduleTiers[target.tier]})`
          : target.kind === 'airframe'
            ? STRINGS_EN.airframes[target.airframeId].name
            : STRINGS_EN.evolutions[target.evolutionId].name;
      const targetTab = target.kind === 'module' ? 'modules' : target.kind === 'airframe' ? 'loadout' : 'evolutions';
      const cta: InspectorCta =
        state === 'exchangeable'
          ? {
              label: `EXCHANGE ${def.fragmentsRequired} FRAGMENTS`,
              testId: 'inspector-action',
              enabled: true,
              amber: true,
              run: () => craftWithCue(actions, () => actions.unlockBlueprintWithFragments(id)),
            }
          : state === 'unlocked'
            ? {
                label: 'GO CRAFT',
                testId: 'inspector-action',
                enabled: true,
                amber: false,
                run: () =>
                  c.goToTab(targetTab, (s) =>
                    target.kind === 'module'
                      ? s.kind === 'module' && s.id === target.moduleId && s.tier === target.tier
                      : target.kind === 'airframe'
                        ? s.kind === 'airframe' && s.id === target.airframeId
                        : s.kind === 'evolution' && s.id === target.evolutionId,
                  ),
              }
            : NO_ACTION(
                state === 'tier_locked'
                  ? `TECH LEVEL ${def.techTier}`
                  : target.kind === 'airframe'
                    ? 'CAMPAIGN BOSS DROP'
                    : `NEED ${Math.max(0, def.fragmentsRequired - save.blueprintFragments)} MORE`,
              );
      return {
        kicker: `BLUEPRINT · TECH LEVEL ${def.techTier}`,
        title: STRINGS_EN.blueprints[id].name.toUpperCase(),
        desc: STRINGS_EN.blueprints[id].desc,
        ribbon:
          state === 'unlocked'
            ? { label: 'ARCHIVED', tone: 'emerald' }
            : state === 'exchangeable'
              ? { label: 'EXCHANGEABLE', tone: 'violet' }
              : state === 'tier_locked'
                ? { label: 'TECH LOCKED', tone: 'off' }
                : { label: target.kind === 'airframe' ? 'BOSS DROP' : 'COLLECTING', tone: 'off' },
        chips:
          target.kind === 'airframe'
            ? [
                { text: `UNLOCKS ${targetName.toUpperCase()}`, tone: 'cyan' },
                { text: 'CAMPAIGN ACT BOSS DROP', tone: 'violet' },
              ]
            : [
                { text: `UNLOCKS ${targetName.toUpperCase()}`, tone: 'cyan' },
                { text: `DROPS ${prog.have}/${prog.need}`, tone: 'violet' },
              ],
        cost:
          state === 'unlocked' || state === 'tier_locked' || target.kind === 'airframe'
            ? null
            : { cost: def.fragmentsRequired, currency: 'fragments', have: save.blueprintFragments },
        cta,
        alt: null,
      };
    }
    case 'mastery': {
      const tree = MASTERY_TREES[subject.weaponId];
      const node = tree.nodes[subject.nodeIndex] ?? tree.nodes[0];
      const state = masteryNodeState(save, subject.weaponId, node.index);
      const short = salvageShort(save, node.salvageCost);
      const xpHave = save.weaponMastery[subject.weaponId].xp;
      const xpShort = Math.max(0, node.xpRequired - xpHave);
      const xpMet = xpShort === 0;
      const chips: InspectorChip[] = [
        {
          text: node.kind === 'calibration' ? '+5% CALIBRATION' : 'DPS-NEUTRAL UTILITY',
          tone: node.kind === 'calibration' ? 'amber' : 'cyan',
        },
        {
          text: xpMet ? `REQ ${formatCount(node.xpRequired)} XP` : `NEED ${formatCount(xpShort)} MORE XP`,
          tone: xpMet ? 'emerald' : 'off',
        },
      ];
      if (node.unlocksSecondEvolution) {
        chips.push({ text: 'UNLOCKS 2ND EVOLUTION BRANCH', tone: 'violet' });
      }
      const cta: InspectorCta =
        state === 'unlockable'
          ? {
              label: 'UNLOCK NODE',
              testId: 'inspector-action',
              enabled: true,
              amber: true,
              run: () => craftWithCue(actions, () => actions.unlockMasteryNode(subject.weaponId, node.index)),
            }
          : NO_ACTION(
              state === 'unlocked'
                ? 'UNLOCKED'
                : state === 'insufficient_salvage'
                  ? `NEED ${formatCount(short)} MORE`
                  : state === 'insufficient_xp'
                    ? `NEED ${formatCount(xpShort)} MORE XP`
                    : 'UNLOCK PREVIOUS NODE',
            );
      return {
        kicker: `WEAPON MASTERY · ${STRINGS_EN.weapons[subject.weaponId].name.toUpperCase()} · NODE ${node.index + 1}`,
        title: node.name.toUpperCase(),
        desc: node.description,
        ribbon:
          state === 'unlocked'
            ? { label: 'UNLOCKED', tone: 'emerald' }
            : state === 'unlockable'
              ? { label: 'READY', tone: 'amber' }
              : state === 'insufficient_salvage'
                ? { label: 'NEED SALVAGE', tone: 'crimson' }
                : state === 'insufficient_xp'
                  ? { label: 'NEED XP', tone: 'off' }
                  : { label: 'LOCKED', tone: 'off' },
        chips,
        cost: state === 'unlocked' ? null : { cost: node.salvageCost, currency: 'salvage', have: save.salvage },
        cta,
        alt: null,
      };
    }
    case 'rank': {
      const m = SQUADRON_RANK_LADDER.find((r) => r.rank === subject.rank) ?? SQUADRON_RANK_LADDER[0]!;
      const unlocked = save.squadronRank >= m.rank;
      const xpNeed = Math.max(0, m.xp - save.squadronXp);
      return {
        kicker: `SQUADRON RANK ${String(m.rank).padStart(2, '0')} · UTILITY MILESTONE`,
        title: m.perks,
        desc: m.detail,
        ribbon: unlocked ? { label: 'UNLOCKED', tone: 'emerald' } : { label: 'LOCKED', tone: 'off' },
        chips: [
          { text: `THRESHOLD ${formatCount(m.xp)} XP`, tone: unlocked ? 'emerald' : 'cyan' },
          { text: 'UTILITY ONLY · 0 PASSIVE DPS/HP', tone: 'neutral' },
        ],
        cost: null,
        cta: NO_ACTION(unlocked ? 'PERK ACTIVE' : `NEED ${formatCount(xpNeed)} XP`),
        alt: null,
      };
    }
    case 'preset': {
      const maxPresets = presetSlotsForRank(save.squadronRank);
      const unlocked = subject.slotIndex < maxPresets;
      const reqRank = subject.slotIndex < 2 ? 2 : 5;
      const canonicalId = `preset_${subject.slotIndex + 1}`;
      const entry = save.loadoutPresets.find((p) => p.id === canonicalId) ?? null;
      const cta: InspectorCta = !unlocked
        ? NO_ACTION(`NEED RANK ${reqRank}`)
        : entry !== null
          ? {
              label: `APPLY TO ${tag}`,
              testId: 'inspector-action',
              enabled: true,
              amber: false,
              run: () => craftWithCue(actions, () => actions.applyPreset(subject.slotIndex, pilot)),
            }
          : {
              label: `SAVE ${tag} TO SLOT`,
              testId: 'inspector-action',
              enabled: true,
              amber: true,
              run: () => craftWithCue(actions, () => actions.savePreset(subject.slotIndex, undefined, pilot)),
            };
      return {
        kicker: `LOADOUT PRESET · SLOT ${subject.slotIndex + 1}`,
        title: entry ? entry.name.toUpperCase() : `PRESET ${subject.slotIndex + 1}`,
        desc: !unlocked
          ? `Reach Squadron Rank ${reqRank} to unlock this named loadout preset slot.`
          : entry !== null
            ? `Saved build: ${STRINGS_EN.airframes[entry.loadout.airframeId].name}, ${STRINGS_EN.weapons[entry.loadout.primaryWeaponId].name}.`
            : `Empty slot. Store ${tag}'s current airframe, weapons, evolutions, and modules for instant swap.`,
        ribbon: !unlocked ? { label: `RANK ${reqRank}`, tone: 'off' } : entry !== null ? { label: 'SAVED', tone: 'cyan' } : { label: 'EMPTY', tone: 'off' },
        chips: [{ text: `UNLOCKED SLOTS ${maxPresets}/4`, tone: 'neutral' }],
        cost: null,
        cta,
        alt: unlocked && entry !== null
          ? { label: `OVERWRITE ${tag}`, run: () => craftWithCue(actions, () => actions.savePreset(subject.slotIndex, undefined, pilot)) }
          : null,
      };
    }
    case 'livery': {
      const def = LIVERIES[subject.id];
      const owned = save.unlockedLiveries.includes(subject.id);
      const equipped = save.equippedLiveries[pilot] === subject.id;
      const otherLivery = save.equippedLiveries[pilot === 0 ? 1 : 0];
      const sharesGroup = c.coop && needsCoopLiveryContrastTrim(subject.id, otherLivery);
      const affordable = !owned && def.salvageCost > 0 && save.salvage >= def.salvageCost;
      const short = salvageShort(save, def.salvageCost);
      const chips: InspectorChip[] = [
        { text: `COLOR GROUP · ${def.colorGroup.toUpperCase()}`, tone: 'cyan' },
        { text: 'COSMETIC ONLY', tone: 'neutral' },
      ];
      if (sharesGroup) chips.push({ text: '2P CO-OP: AUTO-CONTRAST TRIM ACTIVE', tone: 'amber' });
      const cta: InspectorCta = owned
        ? equipped
          ? NO_ACTION(`EQUIPPED ON ${tag}`)
          : {
              label: `EQUIP ${tag}`,
              testId: 'inspector-action',
              enabled: true,
              amber: false,
              run: () => actions.equipLivery(pilot, subject.id),
            }
        : affordable
          ? {
              label: `BUY & EQUIP ${tag}`,
              testId: 'inspector-action',
              enabled: true,
              amber: true,
              run: () => craftWithCue(actions, () => actions.purchaseLivery(subject.id, pilot)),
            }
          : NO_ACTION(`NEED ${formatCount(short)} MORE`);
      return {
        kicker: `SQUADRON LIVERY · ${def.colorGroup.toUpperCase()}`,
        title: def.name,
        desc: def.description,
        ribbon: equipped ? { label: `EQUIPPED ${tag}`, tone: 'emerald' } : owned ? { label: 'OWNED', tone: 'cyan' } : affordable ? { label: 'PURCHASABLE', tone: 'amber' } : { label: 'LOCKED', tone: 'off' },
        chips,
        cost: owned ? null : { cost: def.salvageCost, currency: 'salvage', have: save.salvage },
        cta,
        alt: affordable ? { label: 'BUY ONLY', run: () => craftWithCue(actions, () => actions.purchaseLivery(subject.id)) } : null,
      };
    }
    case 'contract': {
      const def = CONTRACTS[subject.id];
      const completed = save.contracts.completedIds.includes(subject.id);
      const armed = save.contracts.armedId === subject.id;
      const otherArmed = save.contracts.armedId !== null && save.contracts.armedId !== subject.id;
      const affordable = !completed && !armed && save.salvage >= def.entryFeeSalvage;
      const short = salvageShort(save, def.entryFeeSalvage);
      const chips: InspectorChip[] = [];
      if (!completed) {
        chips.push({
          text: armed
            ? 'ENTRY FEE IS NON-REFUNDABLE · NO REFUND ON DISARM'
            : otherArmed
              ? 'ENTRY FEE IS NON-REFUNDABLE · REPLACES ARMED CONTRACT'
              : 'ENTRY FEE IS NON-REFUNDABLE',
          tone: 'amber',
        });
      }
      chips.push({ text: `BADGE · ${def.rewardBadgeName}`, tone: 'cyan' });
      if (def.rewardLiveryId !== null) chips.push({ text: `LIVERY · ${LIVERIES[def.rewardLiveryId].name}`, tone: 'violet' });
      const cta: InspectorCta = completed
        ? NO_ACTION('COMPLETED')
        : armed
          ? {
              label: 'DISARM CONTRACT',
              testId: 'inspector-action',
              enabled: true,
              amber: false,
              run: () => craftWithCue(actions, () => actions.armContract(null)),
            }
          : affordable
            ? {
                label: 'ARM CONTRACT',
                testId: 'inspector-action',
                enabled: true,
                amber: true,
                run: () => craftWithCue(actions, () => actions.armContract(subject.id)),
              }
            : NO_ACTION(`NEED ${formatCount(short)} MORE`);
      return {
        kicker: 'CHALLENGE CONTRACT · COSMETIC REWARD',
        title: def.name.toUpperCase(),
        desc: def.description,
        ribbon: completed ? { label: 'COMPLETED', tone: 'emerald' } : armed ? { label: 'ARMED', tone: 'amber' } : affordable ? { label: 'READY', tone: 'cyan' } : { label: 'LOCKED', tone: 'off' },
        chips,
        cost: completed || armed ? null : { cost: def.entryFeeSalvage, currency: 'salvage', have: save.salvage },
        cta,
        alt: null,
      };
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Screen
// ─────────────────────────────────────────────────────────────────────────────

export function HangarScreen({ snapshot: s, actions }: HangarScreenProps) {
  const save = s.save;
  const coop = s.mode === 'coop';
  // 2P launch requires two distinct input sources (keyboard + gamepad or 2 gamepads).
  const coopBlocked = isCoopInputBlocked(s.mode, s.coopInputStatus);
  const target = s.hangarFocusTarget ?? null;

  const [tab, setTab] = useState(() => tabIndexOf(target?.tab));
  const [pilotSel, setPilotSel] = useState<0 | 1>(0);
  const pilot: 0 | 1 = coop ? pilotSel : 0;
  const tag = pilot === 0 ? '1P' : '2P';
  const loadout = pilot === 0 ? save.p1Loadout : save.p2Loadout;
  const budget = pilot === 0 ? s.p1Budget : s.p2Budget;
  const [panelCount, setPanelCount] = useState(0);
  const [inspect, setInspect] = useState<HangarSubject | null>(null);
  const [previewLv, setPreviewLv] = useState<PreviewLevel>(1);
  const { containerRef, onConfirm } = useClickOnConfirm();
  // index → subject. Overwritten (never cleared) by every render so a concurrent render that is still in
  // flight can't blank it under an event handler; stops without a subject write `null`.
  const subjects = useRef(new Map<number, HangarSubject | null>());
  const pending = useRef<PendingFocus | null>(null);
  // Bumped by every `goToTab`: a socket jump that stays on the CURRENT tab (no `setTab` change) still
  // re-renders, so the pending-focus layout effect below resolves it immediately.
  const [pendingSeq, setPendingSeq] = useState(0);
  const consumedTarget = useRef<string | null>(null);
  if (consumedTarget.current === null) {
    consumedTarget.current = deepLinkKey(target);
    pending.current = deepLinkPending(target);
  }

  // ── stable index space (conditional items keep their slot even when hidden) ──
  let n = 0;
  const IDX = {
    back: n++,
    mode: n++,
    pilotP1: n++,
    pilotP2: n++,
    launch: n++,
    swap: n++,
    afPrev: n++,
    afNext: n++,
    afUnlock: n++,
    sockets: n,
  };
  n += SCHEMATIC_SOCKET_ORDER.length;
  const lvBase = n;
  n += PREVIEW_LEVELS.length;
  const tabBase = n;
  n += HANGAR_TABS.length;
  const inspectorIdx = n++;
  const panelBase = n;
  const itemCount = panelBase + panelCount;

  const activeTab = HANGAR_TABS[tab] ?? HANGAR_TABS[0]!;

  const navRef = useRef<ReturnType<typeof useFocusNav> | null>(null);
  const switchTab = (next: number, opts: { focusTab?: boolean; keepInspect?: boolean } = {}): void => {
    const t = ((next % HANGAR_TABS.length) + HANGAR_TABS.length) % HANGAR_TABS.length;
    if (t !== tab) {
      actions.playUiCue('ui_nav');
      if (opts.keepInspect !== true) setInspect(null);
      navRef.current?.resetZoneMemory('arsenal');
      navRef.current?.resetZoneMemory('subtabs');
    }
    setTab(t);
    if (opts.focusTab !== false) navRef.current?.setFocusedIndex(tabBase + t);
  };

  const launch = (): void => {
    if (coopBlocked) {
      actions.playUiCue('ui_error');
      return;
    }
    actions.playUiCue('ui_confirm');
    actions.startSortie({ mode: coop ? 'coop' : 'solo' });
  };

  // What the bay / inspector describe: the focused / hovered subject, else the equipped airframe.
  const subject: HangarSubject = inspect ?? { kind: 'airframe', id: loadout.airframeId };
  const bayAirframe = subject.kind === 'airframe' ? subject.id : loadout.airframeId;

  const cycleAirframe = (dir: -1 | 1): void => {
    const cur = AIRFRAME_ORDER.indexOf(bayAirframe);
    const next = AIRFRAME_ORDER[(cur + dir + AIRFRAME_ORDER.length) % AIRFRAME_ORDER.length]!;
    actions.playUiCue('ui_nav');
    if (save.unlockedAirframes.includes(next) && next !== loadout.airframeId) actions.selectAirframe(pilot, next);
    setInspect({ kind: 'airframe', id: next });
  };

  const unlockAirframe = (id: typeof bayAirframe, refocusBay = true): void => {
    actions.unlockAirframe(id, pilot);
    setInspect({ kind: 'airframe', id });
    if (refocusBay) navRef.current?.setFocusedIndex(IDX.afNext);
  };
  // Loadout airframe cards unlock in place: the cursor stays on the card that was activated.
  const unlockAirframeFromCard = (id: typeof bayAirframe): void => unlockAirframe(id, false);

  const goToTab = (id: HangarTab, match?: Match): void => {
    const t = tabIndexOf(id);
    pending.current = match !== undefined ? { tab: id, match, tries: 0 } : null;
    setPendingSeq((q) => q + 1);
    switchTab(t, { focusTab: match === undefined, keepInspect: match !== undefined });
  };

  const browseSlot = (slot: ModuleSlot): void => {
    goToTab('modules', (x) => x.kind === 'module' && MODULES[x.id].slot === slot);
  };

  const onSocket = (id: SocketId): void => {
    actions.playUiCue('ui_nav');
    if (id === 'primary') goToTab('loadout', (x) => x.kind === 'weapon' && x.hardpoint === 'primary' && x.id === loadout.primaryWeaponId);
    else if (id === 'secondary') goToTab('loadout', (x) => x.kind === 'weapon' && x.hardpoint === 'secondary' && x.id === loadout.secondaryWeaponId);
    else goToTab('loadout', (x) => x.kind === 'slot' && x.slot === id);
  };

  const ctx: InspectorCtx = { save, coop, loadout, pilot, actions, tag, goToTab, browseSlot, unlockAirframe: (id) => unlockAirframe(id) };
  const view = inspectorView(subject, ctx);

  const focus = useFocusNav({
    itemCount,
    initialIndex: pending.current !== null || target?.tab !== undefined ? tabBase + tab : IDX.launch,
    zoneLinks: HANGAR_ZONES,
    wrap: false,
    onConfirm,
    onCancel: () => {
      actions.playUiCue('ui_cancel');
      actions.openTitle();
    },
    onTab: (step) => switchTab(tab + step),
    onPage: (dir) => cycleAirframe(dir),
    onStart: launch,
    onAlt: () => {
      if (view.alt !== null) view.alt.run();
      else actions.playUiCue('ui_error');
    },
    onAlt2: () => {
      actions.playUiCue('ui_nav');
      if (coop) setPilotSel((p) => (p === 0 ? 1 : 0));
      else setPreviewLv((lv) => ((lv % 4) + 1) as PreviewLevel);
    },
    onBlocked: () => actions.playUiCue('ui_error'),
    onFocusChange: (i) => {
      actions.playUiCue('ui_nav');
      const sub = subjects.current.get(i);
      if (sub !== undefined && sub !== null) setInspect((cur) => (sameSubject(cur, sub) ? cur : sub));
    },
  });
  navRef.current = focus;
  const { getItemProps, setFocusedIndex, resetZoneMemory } = focus;

  const item = (index: number, zone: string, sub?: HangarSubject, disabled?: boolean): FocusNavItemProps => {
    subjects.current.set(index, sub ?? null);
    return getItemProps(index, disabled === true ? { zone, disabled: true } : { zone });
  };

  const panelNav: PanelNav = useMemo(
    () => ({
      item: (local, opts) => {
        subjects.current.set(panelBase + local, opts?.subject ?? null);
        const zone = opts?.zone ?? 'arsenal';
        return getItemProps(panelBase + local, opts?.disabled === true ? { zone, disabled: true } : { zone });
      },
      setCount: setPanelCount,
      // Only real pointer travel previews a card: a resting cursor that a scroll slides under never steals
      // the Inspector from the keyboard / gamepad cursor.
      inspect: (sub) => {
        if (getModality() === 'pointer') setInspect((cur) => (sameSubject(cur, sub) ? cur : sub));
      },
      syncInspect: (sub) => {
        setInspect((cur) => (cur === null && sub === null ? cur : cur !== null && sub !== null && sameSubject(cur, sub) ? cur : sub));
      },
      resetArsenalZone: () => resetZoneMemory('arsenal'),
    }),
    [getItemProps, panelBase, resetZoneMemory],
  );

  // Resolve a pending deep link / socket jump once the target panel has rendered and reported its stops.
  // Deliberately dep-less (runs after EVERY render so retries can wait for the panel's stops); a same-tab
  // jump is guaranteed its render by the `pendingSeq` bump in `goToTab`.
  useLayoutEffect(() => {
    void pendingSeq;
    const p = pending.current;
    if (p === null || activeTab.id !== p.tab) return;
    const root = containerRef.current;
    for (const [i, sub] of subjects.current) {
      if (sub !== null && i >= panelBase && i < itemCount && p.match(sub) && root?.querySelector(`[data-nav-index="${i}"]`)) {
        pending.current = null;
        setFocusedIndex(i);
        setInspect(sub);
        return;
      }
    }
    p.tries += 1;
    if (p.tries > 3) pending.current = null;
  });

  // A new deep link while mounted (e.g. Debrief → Hangar reuse).
  const targetKey = deepLinkKey(target);
  useEffect(() => {
    if (targetKey === consumedTarget.current) return;
    consumedTarget.current = targetKey;
    if (target === null) return;
    pending.current = deepLinkPending(target);
    if (target.tab !== undefined) {
      setTab(tabIndexOf(target.tab));
      setInspect(null);
      navRef.current?.resetZoneMemory('arsenal');
      navRef.current?.resetZoneMemory('subtabs');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed structurally by targetKey
  }, [targetKey]);

  // Pilot switch resets the bay to that pilot's airframe.
  useEffect(() => setInspect(null), [pilot]);

  const ready = readyCountByTab(save);
  const panelProps: HangarPanelProps = {
    save,
    coop,
    pilot,
    loadout,
    actions,
    nav: panelNav,
    goToTab,
    browseSlot,
    inspecting: inspect,
  };

  // ── bay: schematic sockets, pattern preview, stats ──
  const sockets: Partial<Record<SocketId, SocketState>> = {
    primary: { filled: true, label: WEAPON_SHORT[loadout.primaryWeaponId], tone: WEAPON_HUE[loadout.primaryWeaponId] },
    secondary: loadout.secondaryWeaponId !== null ? { filled: true, label: WEAPON_SHORT[loadout.secondaryWeaponId], tone: WEAPON_HUE[loadout.secondaryWeaponId] } : { filled: false },
  };
  for (const slot of ['shield_core', 'wingman', 'ordnance', 'avionics'] as const) {
    const m = loadout.modules[slot];
    sockets[slot] = m !== null ? { filled: true, label: STRINGS_EN.modules[m.moduleId].name.split(' ')[0]!.toUpperCase(), tone: m.tier === 'prototype' ? 'crimson' : 'emerald' } : { filled: false };
  }
  const activeSocket: SocketId | null =
    subject.kind === 'weapon'
      ? subject.hardpoint
      : subject.kind === 'evolution'
        ? loadout.secondaryEvolutionId === subject.id
          ? 'secondary'
          : 'primary'
        : subject.kind === 'slot'
          ? subject.slot
          : subject.kind === 'module'
            ? MODULES[subject.id].slot
            : null;

  // Pattern preview: the focused weapon / evolution, compared against the equipped primary.
  const equippedPattern = { weaponId: loadout.primaryWeaponId, level: previewLv, evolutionId: loadout.primaryEvolutionId };
  const pattern =
    subject.kind === 'weapon' && subject.id !== null
      ? { weaponId: subject.id, level: previewLv, evolutionId: subject.hardpoint === 'primary' && subject.id === loadout.primaryWeaponId ? loadout.primaryEvolutionId : null }
      : subject.kind === 'evolution'
        ? { weaponId: EVOLUTIONS[subject.id].baseWeaponId, level: previewLv, evolutionId: subject.id }
        : equippedPattern;
  const comparing = pattern.weaponId !== equippedPattern.weaponId || pattern.evolutionId !== equippedPattern.evolutionId;

  const curStats = shipStatRows(shipStats(loadout.airframeId, loadout.modules));
  const previewStats =
    subject.kind === 'airframe' && subject.id !== loadout.airframeId
      ? shipStatRows(shipStats(subject.id, loadout.modules))
      : subject.kind === 'module'
        ? shipStatRows(shipStats(loadout.airframeId, { ...loadout.modules, [MODULES[subject.id].slot]: { moduleId: subject.id, tier: subject.tier } }))
        : null;

  const bayInfo = airframeUnlockInfo(save, bayAirframe);
  const rank = xpMilestone(save.squadronXp);

  const prompts: PromptAction[] = [
    { intent: 'move', label: 'NAVIGATE' },
    { intent: 'confirm', label: 'SELECT' },
    { intent: 'tabs', label: 'TABS' },
    { intent: 'page', label: 'AIRFRAME' },
    { intent: 'alt', label: view.alt?.label ?? '', hidden: view.alt === null },
    { intent: 'alt2', label: coop ? `EDIT ${pilot === 0 ? '2P' : '1P'}` : `PREVIEW LV ${(previewLv % 4) + 1}` },
    { intent: 'start', label: 'LAUNCH', hidden: coopBlocked },
    { intent: 'cancel', label: 'TITLE' },
  ];

  return (
    <div className={cx('fs-root fs-screen fs-shell fs-hangar-deck', coop && 'is-coop')} data-testid="hangar-screen">
      <div className={cx('fs-frame fs-hangar-frame', coop && 'has-coop')} ref={containerRef}>
        <i className="fs-frame-corner is-tl" aria-hidden="true" />
        <i className="fs-frame-corner is-tr" aria-hidden="true" />
        <i className="fs-frame-corner is-bl" aria-hidden="true" />
        <i className="fs-frame-corner is-br" aria-hidden="true" />

        {/* ── topbar ── */}
        <header className="fs-hangar-top">
          <NavButton nav={item(IDX.back, 'topbar')} className="fs-btn-ghost fs-hangar-back" ariaLabel="Back to title" testId="hangar-back" onActivate={() => actions.openTitle()}>
            <Icon name="chevronLeft" size={12} /> TITLE
          </NavButton>
          <div className="fs-hangar-brand">
            <span className="fs-kicker">
              <Icon name="hangar" size={12} /> BAY-07 COMMAND DECK
            </span>
            <h1 className="fs-hangar-h1">
              SQUADRON <em>{STRINGS_EN.hangar.title}</em>
            </h1>
          </div>
          <div className="fs-hangar-wallet">
            <div className="fs-hangar-meter is-rank" data-testid="squadron-rank">
              <span className="fs-readout-label">RANK</span>
              <b className="tone-cyan">{String(save.squadronRank).padStart(2, '0')}</b>
              <span className="fs-hangar-xp">
                <Gauge percent={rank.percent} tone="cyan" segments={10} className="is-thin" label="Squadron XP" />
                <small>
                  {formatCount(save.squadronXp)} XP · TECH LV {save.techTier}
                </small>
              </span>
            </div>
            <div className="fs-hangar-meter" title="Salvage: crafts Evolutions, Module tiers and Airframes.">
              <span className="fs-readout-label">{STRINGS_EN.hangar.salvage}</span>
              <CurrencyAmount amount={save.salvage} currency="salvage" testId="salvage-readout" />
            </div>
            <div className="fs-hangar-meter" title="Blueprint Fragments: 3 unlock any field-ready Blueprint.">
              <span className="fs-readout-label">{STRINGS_EN.hangar.fragments}</span>
              <CurrencyAmount amount={save.blueprintFragments} currency="fragments" testId="fragments-readout" />
            </div>
          </div>
          <div className="fs-hangar-controls2">
            <NavButton
              nav={item(IDX.mode, 'topbar')}
              className="fs-mode-toggle"
              testId="mode-toggle"
              role="switch"
              pressed={coop}
              ariaLabel="2P co-op mode"
              onActivate={() => {
                actions.playUiCue('ui_confirm');
                actions.setCoopMode(!coop);
              }}
            >
              <span className={cx('fs-seg', !coop && 'on')}>1P SOLO</span>
              <span className={cx('fs-seg is-p2', coop && 'on')}>2P CO-OP</span>
            </NavButton>
            {coop && (
              <div className="fs-hangar-pilots" role="tablist" aria-label="Pilot loadout">
                <span className="fs-readout-label" aria-hidden="true">
                  EDIT
                </span>
                <NavButton nav={item(IDX.pilotP1, 'topbar')} role="tab" selected={pilot === 0} className={cx('fs-hangar-pilot is-p1', pilot === 0 && 'on')} testId="pilot-select-p1" onActivate={() => setPilotSel(0)}>
                  1P
                </NavButton>
                <NavButton nav={item(IDX.pilotP2, 'topbar')} role="tab" selected={pilot === 1} className={cx('fs-hangar-pilot is-p2', pilot === 1 && 'on')} testId="pilot-select-p2" onActivate={() => setPilotSel(1)}>
                  2P
                </NavButton>
              </div>
            )}
            <NavButton
              nav={item(IDX.launch, 'topbar')}
              disabled={coopBlocked}
              className="fs-btn-cta fs-hangar-launch"
              testId="launch-sortie"
              {...(coopBlocked ? { ariaLabel: 'Launch blocked: need 2P input' } : {})}
              onActivate={launch}
            >
              {coopBlocked ? (
                <>
                  <Icon name="warning" size={13} /> NEED 2P INPUT
                </>
              ) : (
                <>
                  <Icon name="play" size={13} /> LAUNCH SORTIE
                </>
              )}
            </NavButton>
          </div>
        </header>

        {/* ── optional 2P row (explicit grid row; never shifts the footer into a stretching track) ── */}
        {coop && (
          <div className="fs-hangar-coop">
            <CoopInputWarning status={s.coopInputStatus} />
            {!coopBlocked && (
              <Badge tone="emerald" className="fs-hangar-coop-ok">
                2P READY · {s.coopInputStatus.p1Source.toUpperCase()} + {(s.coopInputStatus.p2Source ?? '').toUpperCase()}
              </Badge>
            )}
            <NavButton nav={item(IDX.swap, 'coop')} className="fs-btn-ghost" testId="swap-inputs" onActivate={() => actions.swapCoopInputSources()}>
              <Icon name="swap" size={12} /> SWAP P1/P2 INPUTS
            </NavButton>
          </div>
        )}

        {/* ── command deck body ── */}
        <div className="fs-hangar-split">
          {/* Left: persistent Hangar Bay */}
          <section className={cx('fs-hangar-bay', `is-p${pilot + 1}`)} aria-label="Hangar bay">
            <div className="fs-hangar-afsel">
              <NavButton nav={item(IDX.afPrev, 'bay')} className="fs-hangar-arrow" testId="airframe-prev" ariaLabel="Previous airframe" onActivate={() => cycleAirframe(-1)}>
                <Icon name="chevronLeft" size={14} />
              </NavButton>
              <div className="fs-hangar-afsel-main">
                <span className="fs-hangar-afsel-kicker">
                  <span className={cx('fs-pilot-tag', `is-p${pilot + 1}`)}>{tag}</span> AIRFRAME {AIRFRAME_ORDER.indexOf(bayAirframe) + 1}/{AIRFRAME_ORDER.length}
                  <span className="fs-hangar-afdots" aria-hidden="true">
                    {AIRFRAME_ORDER.map((id) => (
                      <i key={id} className={cx(id === bayAirframe && 'on', !save.unlockedAirframes.includes(id) && 'is-locked', id === loadout.airframeId && 'is-equipped')} />
                    ))}
                  </span>
                </span>
                <b className="fs-hangar-afsel-name" data-testid="bay-airframe-name">
                  {STRINGS_EN.airframes[bayAirframe].name.toUpperCase()}
                </b>
              </div>
              <NavButton nav={item(IDX.afNext, 'bay')} className="fs-hangar-arrow" testId="airframe-next" ariaLabel="Next airframe" onActivate={() => cycleAirframe(1)}>
                <Icon name="chevronRight" size={14} />
              </NavButton>
              {bayInfo.state === 'unlocked' ? (
                <StateRibbon ribbon={bayAirframe === loadout.airframeId ? { label: `EQUIPPED · ${tag}`, tone: 'emerald' } : { label: 'READY', tone: 'cyan' }} />
              ) : (
                <div className="fs-hangar-unlock" data-testid="airframe-unlock-rule">
                  <span className="fs-hangar-unlock-rule">
                    <Icon name="lock" size={11} /> {bayInfo.summary}
                  </span>
                  <NavButton
                    nav={item(IDX.afUnlock, 'bay')}
                    disabled={bayInfo.state !== 'affordable'}
                    className={cx('fs-hangar-btn', bayInfo.state === 'affordable' && 'is-craft')}
                    testId={`unlock-airframe-${bayAirframe}`}
                    onActivate={() => unlockAirframe(bayAirframe)}
                  >
                    {bayInfo.currency !== null && <CostTag cost={bayInfo.cost} currency={bayInfo.currency} compact />}
                    UNLOCK
                  </NavButton>
                </div>
              )}
            </div>

            <div className="fs-hangar-visual">
              <div className="fs-hangar-schem">
                <span className="fs-hangar-visual-label">HARDPOINTS</span>
                <div className="fs-hangar-schem-box">
                  <div className="fs-hangar-schem-fit">
                    <ShipSchematic airframeId={bayAirframe} sockets={sockets} activeSocket={activeSocket} onSocket={onSocket} testId="bay-schematic" />
                    {SCHEMATIC_SOCKET_ORDER.map((id, i) => {
                      const a = schematicSocketAnchor(bayAirframe, id);
                      return (
                        <span key={id} className="fs-hangar-socket-pin" style={{ left: `${a.xPct}%`, top: `${a.yPct}%` }}>
                          <NavButton
                            nav={item(IDX.sockets + i, 'bay')}
                            className={cx('fs-hangar-socket', activeSocket === id && 'is-active')}
                            testId={`socket-${id}`}
                            ariaLabel={`${SOCKET_LABEL[id]} hardpoint`}
                            onActivate={() => onSocket(id)}
                          >
                            <span className="fs-sr">{SOCKET_LABEL[id]}</span>
                          </NavButton>
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div className="fs-hangar-pattern">
                <span className="fs-hangar-visual-label">
                  {comparing ? 'PATTERN · VS FITTED' : 'FIRING PATTERN'}
                </span>
                <div className="fs-hangar-pattern-box">
                  <ShotPatternPreview
                    weaponId={pattern.weaponId}
                    level={pattern.level}
                    evolutionId={pattern.evolutionId}
                    compare={comparing ? equippedPattern : null}
                    testId="bay-pattern"
                    className="fs-hangar-spp"
                  />
                </div>
                <div className="fs-hangar-lvrow" role="group" aria-label="Preview weapon level">
                  {PREVIEW_LEVELS.map((lv, i) => (
                    <NavButton
                      key={lv}
                      nav={item(lvBase + i, 'bay')}
                      className={cx('fs-hangar-lv', lv === previewLv && 'is-on')}
                      pressed={lv === previewLv}
                      testId={`bay-level-${lv}`}
                      onActivate={() => setPreviewLv(lv)}
                    >
                      LV {lv}
                    </NavButton>
                  ))}
                </div>
              </div>
            </div>

            <div className="fs-hangar-stats" aria-label="Ship stats">
              {curStats.map((row, i) => {
                const next = previewStats?.[i];
                const d = statDelta(row, next);
                return (
                  <StatBar
                    key={row.key}
                    label={row.label}
                    value={row.value}
                    preview={d === 0 ? null : (next?.value ?? null)}
                    segments={row.segments}
                    valueText={d === 0 || next === undefined ? row.text : next.text}
                    compact
                    className={cx(d > 0 && 'is-up', d < 0 && 'is-down')}
                    testId={`stat-${row.key}`}
                  />
                );
              })}
            </div>

            <PowerBudgetStrip budget={budget} pilot={pilot} />
          </section>

          {/* Right: tabbed Arsenal + live Inspector */}
          <section className="fs-hangar-arsenal" aria-label="Arsenal">
            <nav className="fs-hangar-tabbar" role="tablist" aria-label="Hangar sections">
              <span className="fs-hangar-tabkey" aria-hidden="true">
                Q · LB
              </span>
              {HANGAR_TABS.map((t, i) => (
                <NavButton
                  key={t.id}
                  nav={item(tabBase + i, 'tabs')}
                  role="tab"
                  selected={i === tab}
                  controls="hangar-panel"
                  className={cx('fs-hangar-tabbtn', i === tab && 'is-active')}
                  testId={`hangar-tab-${t.id}`}
                  onActivate={() => switchTab(i)}
                >
                  {t.label}
                  {ready[t.id] > 0 && (
                    <span className="fs-hangar-ready" data-testid={`hangar-tab-ready-${t.id}`} data-count={ready[t.id]} title={`${ready[t.id]} ready`}>
                      {ready[t.id]}
                    </span>
                  )}
                </NavButton>
              ))}
              <span className="fs-hangar-tabkey" aria-hidden="true">
                E · RB
              </span>
            </nav>

            <div id="hangar-panel" className="fs-hangar-scroll" role="tabpanel" aria-label={activeTab.label} data-tab={activeTab.id}>
              {activeTab.id === 'loadout' && <LoadoutPanel key={`lo-${pilot}`} {...panelProps} onUnlockAirframe={unlockAirframeFromCard} />}
              {activeTab.id === 'evolutions' && <EvolutionPanel {...panelProps} />}
              {activeTab.id === 'modules' && <ModulePanel {...panelProps} />}
              {activeTab.id === 'blueprints' && <BlueprintPanel {...panelProps} />}
              {activeTab.id === 'mastery' && <MasteryPanel {...panelProps} />}
              {activeTab.id === 'squadron' && <SquadronPanel {...panelProps} />}
            </div>

            <aside className="fs-hangar-inspector" aria-live="polite" aria-label="Inspector" data-testid="hangar-inspector" data-subject={subjectFocusId(subject)}>
              <div className="fs-hangar-inspector-info">
                <span className="fs-hangar-inspector-kicker">
                  <Icon name="target" size={11} /> {view.kicker}
                  {view.ribbon !== null && <StateRibbon ribbon={view.ribbon} />}
                </span>
                <h3 className="fs-hangar-inspector-title" data-testid="inspector-title">
                  {view.title}
                </h3>
                <p className="fs-hangar-inspector-desc">{view.desc}</p>
                {view.chips.length > 0 && (
                  <span className="fs-hangar-inspector-chips">
                    {view.chips.map((ch, i) => (
                      <Badge key={i} tone={ch.tone}>
                        {ch.text}
                      </Badge>
                    ))}
                  </span>
                )}
              </div>
              <div className="fs-hangar-inspector-act">
                {view.cost !== null ? (
                  <CostTag cost={view.cost.cost} currency={view.cost.currency} have={view.cost.have} testId="inspector-cost" />
                ) : (
                  <span className="fs-hangar-inspector-free">NO COST</span>
                )}
                <NavButton
                  nav={item(inspectorIdx, 'inspector', undefined, !view.cta.enabled)}
                  disabled={!view.cta.enabled}
                  className={cx('fs-hangar-inspector-cta', view.cta.amber && 'fs-btn-cta')}
                  testId={view.cta.testId}
                  onActivate={view.cta.run}
                >
                  {view.cta.amber && <Icon name="craft" size={13} />} {view.cta.label}
                </NavButton>
                {view.alt !== null && (
                  <span className="fs-hangar-inspector-alt">
                    <kbd>C</kbd>/<kbd>X</kbd> {view.alt.label}
                  </span>
                )}
              </div>
            </aside>
          </section>
        </div>

        <footer className="fs-hangar-foot2">
          <BezelBadges snapshot={s} actions={actions} className="is-inline" />
          <PromptBar actions={prompts} />
        </footer>
      </div>
    </div>
  );
}
