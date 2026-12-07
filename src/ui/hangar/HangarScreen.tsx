// Fire Sharker v0.4 — 3-Tab Mirror Squadron Hangar ("Command Deck").
//
//   ┌ topbar ─ ◀ TITLE · SQUADRON HANGAR · SALVAGE · 1P|2P · EDIT 1P|2P · ▶ LAUNCH ──────────────────────┐
//   │ coop   ─ 2P input warning + ⇄ SWAP (only in 2P; explicitly placed grid row)                        │
//   │ bay 38% ─ ◀ AIRFRAME ▶ + Salvage unlock │ arsenal 62% ─ LOADOUT · TECH TREE · SQUADRON             │
//   │   2-socket ShipSchematic | 1..6 Preview │   zero-scroll panel grid                                  │
//   │   6 StatBars (delta ghosts)             │   live Inspector: name · desc · chips │ cost · CTA        │
//   │   Mirror Active Perks Summary           │                                                           │
//   └ footer ─ modality-aware PromptBar ──────────────────────────────────────────────────────────────────┘
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GameActions, HangarDeepLink, HangarTabId, HudSnapshot, MirrorHudNode } from '@app/hudStore';
import type { AirframeId, MirrorNodeId } from '@content/types';
import type { PilotLoadoutV3, SquadronSaveV3 } from '@content/saveTypes';
import { AIRFRAMES } from '@content/airframes';
import { CONTRACTS } from '@content/contracts';
import { LIVERIES, needsCoopLiveryContrastTrim } from '@content/liveries';
import { MIRROR_NODES } from '@content/mirror';
import { STRINGS_EN } from '@content/strings.en';
import { useFocusNav, type FocusNavItemProps, type ZoneLinks } from '../nav/useFocusNav';
import { getModality } from '../nav/inputModality';
import { Badge, Icon, NavButton, PromptBar, cx, useClickOnConfirm, type PromptAction, type Tone } from '../kit';
import { WEAPON_HUE, WEAPON_SHORT, WEAPON_TAGLINE, formatCount } from '../format';
import { BezelBadges } from '../hud/BezelBadges';
import { CoopInputWarning, isCoopInputBlocked } from '../overlays/CoopInputWarning';
import {
  ShipSchematic,
  SCHEMATIC_SOCKET_ORDER,
  SOCKET_LABEL,
  schematicSocketAnchor,
  type SocketId,
  type SocketState,
} from '../viz/ShipSchematic';
import { ShotPatternPreview } from '../viz/ShotPatternPreview';
import { StatBar } from '../viz/StatBar';
import { CostTag, CurrencyAmount } from '../viz/CostTag';
import { PREVIEW_LEVELS, type PreviewLevel } from '../viz/patternModel';
import { LoadoutPanel } from './LoadoutPanel';
import { TechTreePanel } from './TechTreePanel';
import { SquadronPanel } from './SquadronPanel';
import {
  AIRFRAME_ORDER,
  airframeUnlockInfo,
  mirrorActivePerks,
  mirrorRankTotals,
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
  { id: 'tech_tree', label: 'TECH TREE' },
  { id: 'squadron', label: 'SQUADRON' },
];

/** Zone graph: explicit links only; empty zones (e.g. `coop` in 1P, `subtabs` outside Squadron) are hopped over. */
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

const toV3Tab = (id: HangarTabId | undefined): HangarTab =>
  id === 'tech_tree' || id === 'squadron' ? id : 'loadout';
const tabIndexOf = (id: HangarTabId | undefined): number =>
  Math.max(0, HANGAR_TABS.findIndex((t) => t.id === toV3Tab(id)));
const deepLinkKey = (t: HangarDeepLink | null | undefined): string => (t ? `${t.tab ?? ''}|${t.focusId ?? ''}` : '');
const deepLinkPending = (t: HangarDeepLink | null | undefined): PendingFocus | null =>
  t?.focusId !== undefined ? { tab: toV3Tab(t.tab), match: (s) => subjectFocusId(s) === t.focusId, tries: 0 } : null;

// ─────────────────────────────────────────────────────────────────────────────
// Mirror Active Perks Summary (replaces retired PowerBudgetStrip)
// ─────────────────────────────────────────────────────────────────────────────

export function MirrorPerksSummary({
  mirrorRanks,
  airframeId,
  armedContractId,
  techTreeHint = null,
}: {
  readonly mirrorRanks: SquadronSaveV3['mirrorRanks'];
  readonly airframeId?: AirframeId;
  readonly armedContractId?: string | null;
  readonly techTreeHint?: string | null;
}) {
  const perks = mirrorActivePerks(mirrorRanks, {
    ...(airframeId !== undefined ? { airframeId } : {}),
    ...(armedContractId !== undefined ? { armedContractId } : {}),
  });
  const totals = mirrorRankTotals(mirrorRanks);
  const puristArmed = armedContractId === 'contract_purist_run';
  return (
    <section className={cx('fs-mirror-perks', puristArmed && 'is-purist')} aria-label="Active Mirror perks" data-testid="mirror-perks-summary">
      <header className="fs-mirror-perks-head">
        <b>MIRROR ACTIVE PERKS</b>
        <span className="fs-mirror-perks-count">
          {puristArmed ? 'PURIST · OFF' : `${totals.invested}/${totals.max} RANKS`}
        </span>
      </header>
      {perks.length > 0 ? (
        <div className="fs-mirror-perks-chips">
          {perks.map((pk) => (
            <Badge key={pk.id} tone={pk.tone} {...(pk.id === 'contract_purist_run' ? { testId: 'purist-perks-badge' } : {})}>
              {pk.label}
            </Badge>
          ))}
        </div>
      ) : (
        <div className="fs-mirror-perks-empty">
          <span>NO MIRROR NODES UNLOCKED YET</span>
          {techTreeHint !== null && (
            <span className="fs-mirror-perks-hint" data-testid="mirror-perks-hint">
              {techTreeHint}
            </span>
          )}
        </div>
      )}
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
  readonly cost: { readonly cost: number; readonly currency: 'salvage'; readonly have: number } | null;
  readonly cta: InspectorCta;
  readonly alt: { readonly label: string; readonly run: () => void } | null;
}

interface InspectorCtx {
  readonly save: SquadronSaveV3;
  readonly mirrorNodes: readonly MirrorHudNode[];
  readonly coop: boolean;
  readonly loadout: PilotLoadoutV3;
  readonly pilot: 0 | 1;
  readonly actions: GameActions;
  readonly tag: string;
  readonly goToTab: (tab: HangarTab, match?: Match) => void;
  readonly unlockAirframe: (id: SquadronSaveV3['p1Loadout']['airframeId']) => void;
}

const NO_ACTION = (label: string): InspectorCta => ({
  label,
  testId: 'inspector-action',
  enabled: false,
  amber: false,
  run: () => undefined,
});

function inspectorView(subject: HangarSubject, c: InspectorCtx): InspectorView {
  const { save, mirrorNodes, loadout, pilot, actions, tag } = c;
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
      if (id === 'chassis_phantom') chips.push({ text: '1 MAX SHIELD · FAST 10t SWAP', tone: 'crimson' });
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
                  actions.setLoadout(pilot, { airframeId: id });
                },
              }
          : info.state === 'affordable'
            ? { label: 'UNLOCK & EQUIP', testId: 'inspector-action', enabled: true, amber: true, run: () => c.unlockAirframe(id) }
            : NO_ACTION(`NEED ${formatCount(info.short)} MORE`);
      return {
        kicker: 'AIRFRAME',
        title: STRINGS_EN.airframes[id].name.toUpperCase(),
        desc: STRINGS_EN.airframes[id].desc,
        ribbon: selected
          ? { label: 'EQUIPPED', tone: 'emerald' }
          : info.state === 'unlocked'
            ? { label: 'OWNED', tone: 'cyan' }
            : info.state === 'affordable'
              ? { label: 'UNLOCKABLE', tone: 'amber' }
              : { label: 'LOCKED', tone: 'off' },
        chips,
        cost: info.state !== 'unlocked' && info.cost > 0 ? { cost: info.cost, currency: 'salvage', have: save.salvage } : null,
        cta,
        alt: null,
      };
    }
    case 'weapon': {
      const id = subject.id;
      const secondaryUnlocked = (save.mirrorRanks.mirror_dual_hardpoint ?? 0) >= 1;
      if (id === null) {
        return {
          kicker: 'SECONDARY HARDPOINT',
          title: 'NO SECONDARY',
          desc: 'Fly with a single weapon. Mount a Secondary to hot-swap in 0.25s with the swap button.',
          ribbon: loadout.secondaryWeaponId === null ? { label: 'MOUNTED', tone: 'emerald' } : null,
          chips: [],
          cost: null,
          cta:
            !secondaryUnlocked
              ? {
                  label: 'UNLOCK IN TECH TREE',
                  testId: 'inspector-action',
                  enabled: true,
                  amber: true,
                  run: () => c.goToTab('tech_tree', (sub) => sub.kind === 'mirror' && sub.id === 'mirror_dual_hardpoint'),
                }
              : loadout.secondaryWeaponId === null
                ? NO_ACTION('MOUNTED')
                : {
                    label: 'CLEAR SECONDARY',
                    testId: 'inspector-action',
                    enabled: true,
                    amber: false,
                    run: () => {
                      actions.playUiCue('ui_confirm');
                      actions.setLoadout(pilot, secondaryWeaponPatch(loadout, null));
                    },
                  },
          alt: null,
        };
      }
      const hp = subject.hardpoint;
      const mounted = hp === 'primary' ? loadout.primaryWeaponId === id : loadout.secondaryWeaponId === id;
      const blocked = hp === 'secondary' && (!secondaryUnlocked || loadout.primaryWeaponId === id);
      const patch = hp === 'primary' ? primaryWeaponPatch(loadout, id) : secondaryWeaponPatch(loadout, id);
      return {
        kicker: `${hp === 'primary' ? 'PRIMARY' : 'SECONDARY'} WEAPON · POWER LV 1–6`,
        title: STRINGS_EN.weapons[id].name.toUpperCase(),
        desc: `${STRINGS_EN.weapons[id].desc} ${WEAPON_TAGLINE[id]}`,
        ribbon: mounted ? { label: 'MOUNTED', tone: 'emerald' } : { label: 'UNLOCKED', tone: 'cyan' },
        chips: blocked
          ? [{ text: secondaryUnlocked ? 'ALREADY ON PRIMARY' : 'UNLOCK DUAL MOUNT IN TECH TREE', tone: 'off' }]
          : [{ text: 'ALL 5 STARTER WEAPONS UNLOCKED', tone: WEAPON_HUE[id] }],
        cost: null,
        cta:
          mounted || blocked || Object.keys(patch).length === 0
            ? NO_ACTION(mounted ? 'MOUNTED' : secondaryUnlocked ? 'ON PRIMARY' : 'HARDPOINT LOCKED')
            : {
                label: `MOUNT AS ${hp === 'primary' ? 'PRIMARY' : 'SECONDARY'}`,
                testId: 'inspector-action',
                enabled: true,
                amber: false,
                run: () => {
                  actions.playUiCue('ui_confirm');
                  actions.setLoadout(pilot, patch);
                },
              },
        alt: null,
      };
    }
    case 'mirror': {
      const node = mirrorNodes.find((m) => m.id === subject.id);
      const def = MIRROR_NODES[subject.id];
      const rank = node?.rank ?? (save.mirrorRanks[subject.id] ?? 0);
      const maxRank = node?.maxRank ?? def.maxRank;
      const nextCost = node?.nextCost ?? null;
      const maxed = nextCost === null || rank >= maxRank;
      const canAfford = !maxed && nextCost !== null && save.salvage >= nextCost;
      const short = nextCost !== null ? salvageShort(save, nextCost) : 0;
      const chips: InspectorChip[] = [
        { text: `RANK ${rank}/${maxRank}`, tone: maxed ? 'emerald' : 'cyan' },
        { text: 'ZERO DPS · UTILITY / BUILDCRAFT', tone: 'neutral' },
      ];
      if (!maxed && def.rankSummaries[rank] !== undefined) {
        chips.push({ text: `NEXT: ${def.rankSummaries[rank]!.toUpperCase()}`, tone: 'amber' });
      }
      const cta: InspectorCta = maxed
        ? NO_ACTION('MAXED')
        : canAfford
          ? {
              label: rank === 0 ? 'UNLOCK NODE' : `UPGRADE RANK ${rank + 1}`,
              testId: 'inspector-action',
              enabled: true,
              amber: true,
              run: () => craftWithCue(actions, () => actions.upgradeMirrorNode(subject.id)),
            }
          : NO_ACTION(`NEED ${formatCount(short)} MORE`);
      return {
        kicker: `MIRROR OF NIGHT · ${def.shortName}`,
        title: def.name.toUpperCase(),
        desc: def.description,
        ribbon: maxed
          ? { label: 'MAXED', tone: 'emerald' }
          : canAfford
            ? { label: 'UPGRADE READY', tone: 'amber' }
            : { label: `NEED ${formatCount(short)}`, tone: 'crimson' },
        chips,
        cost: !maxed && nextCost !== null ? { cost: nextCost, currency: 'salvage', have: save.salvage } : null,
        cta,
        alt: null,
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
        ribbon: equipped
          ? { label: `EQUIPPED ${tag}`, tone: 'emerald' }
          : owned
            ? { label: 'OWNED', tone: 'cyan' }
            : affordable
              ? { label: 'PURCHASABLE', tone: 'amber' }
              : { label: 'LOCKED', tone: 'off' },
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
      const chips: InspectorChip[] = [
        { text: 'FREE OPT-IN BOUNTY', tone: 'emerald' },
        { text: `PAYOUT +${formatCount(def.rewardSalvage)} SALVAGE`, tone: 'amber' },
        { text: `BADGE · ${def.rewardBadgeName}`, tone: 'cyan' },
      ];
      if (def.rewardLiveryId !== null) {
        chips.push({ text: `LIVERY · ${LIVERIES[def.rewardLiveryId].name}`, tone: 'violet' });
      }
      const cta: InspectorCta = completed
        ? NO_ACTION('COMPLETED')
        : armed
          ? {
              label: 'DISARM CONTRACT',
              testId: 'inspector-action',
              enabled: true,
              amber: false,
              run: () => {
                actions.playUiCue('ui_confirm');
                actions.clearContract();
              },
            }
          : {
              label: 'ARM CONTRACT',
              testId: 'inspector-action',
              enabled: true,
              amber: true,
              run: () => craftWithCue(actions, () => actions.armContract(subject.id)),
            };
      return {
        kicker: 'BOUNTY CONTRACT · FREE OPT-IN',
        title: def.name.toUpperCase(),
        desc: def.description,
        ribbon: completed
          ? { label: 'COMPLETED', tone: 'emerald' }
          : armed
            ? { label: 'ARMED', tone: 'amber' }
            : { label: 'FREE', tone: 'cyan' },
        chips,
        cost: null,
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
  const save = s.saveV3;
  const coop = s.mode === 'coop';
  const coopBlocked = isCoopInputBlocked(s.mode, s.coopInputStatus);
  const target = s.hangarFocusTarget ?? null;

  const [tab, setTab] = useState(() => tabIndexOf(target?.tab));
  const [pilotSel, setPilotSel] = useState<0 | 1>(0);
  const pilot: 0 | 1 = coop ? pilotSel : 0;
  const tag = pilot === 0 ? '1P' : '2P';
  const loadout = pilot === 0 ? save.p1Loadout : save.p2Loadout;
  const [panelCount, setPanelCount] = useState(0);
  const [inspect, setInspect] = useState<HangarSubject | null>(null);
  const [previewLv, setPreviewLv] = useState<PreviewLevel>(1);
  const { containerRef, onConfirm } = useClickOnConfirm();
  const subjects = useRef(new Map<number, HangarSubject | null>());
  const pending = useRef<PendingFocus | null>(null);
  const [pendingSeq, setPendingSeq] = useState(0);
  const consumedTarget = useRef<string | null>(null);
  if (consumedTarget.current === null) {
    consumedTarget.current = deepLinkKey(target);
    pending.current = deepLinkPending(target);
  }

  // ── stable index space ──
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

  const subject: HangarSubject = inspect ?? { kind: 'airframe', id: loadout.airframeId };
  const bayAirframe = subject.kind === 'airframe' ? subject.id : loadout.airframeId;

  const cycleAirframe = (dir: -1 | 1): void => {
    const cur = AIRFRAME_ORDER.indexOf(bayAirframe);
    const next = AIRFRAME_ORDER[(cur + dir + AIRFRAME_ORDER.length) % AIRFRAME_ORDER.length]!;
    actions.playUiCue('ui_nav');
    if (save.unlockedAirframes.includes(next) && next !== loadout.airframeId) {
      actions.setLoadout(pilot, { airframeId: next });
    }
    setInspect({ kind: 'airframe', id: next });
  };

  const unlockAirframe = (id: typeof bayAirframe, refocusBay = true): void => {
    actions.unlockAirframe(id, pilot);
    setInspect({ kind: 'airframe', id });
    if (refocusBay) navRef.current?.setFocusedIndex(IDX.afNext);
  };
  const unlockAirframeFromCard = (id: typeof bayAirframe): void => unlockAirframe(id, false);

  const goToTab = (id: HangarTab, match?: Match): void => {
    const t = tabIndexOf(id);
    pending.current = match !== undefined ? { tab: id, match, tries: 0 } : null;
    setPendingSeq((q) => q + 1);
    switchTab(t, { focusTab: match === undefined, keepInspect: match !== undefined });
  };

  const secondaryUnlocked = (save.mirrorRanks.mirror_dual_hardpoint ?? 0) >= 1;

  const onSocket = (id: SocketId): void => {
    actions.playUiCue('ui_nav');
    if (id === 'primary') {
      goToTab('loadout', (x) => x.kind === 'weapon' && x.hardpoint === 'primary' && x.id === loadout.primaryWeaponId);
    } else if (id === 'secondary') {
      if (secondaryUnlocked) {
        goToTab('loadout', (x) => x.kind === 'weapon' && x.hardpoint === 'secondary' && x.id === loadout.secondaryWeaponId);
      } else {
        goToTab('tech_tree', (x) => x.kind === 'mirror' && x.id === 'mirror_dual_hardpoint');
      }
    }
  };

  const ctx: InspectorCtx = {
    save,
    mirrorNodes: s.mirrorNodes,
    coop,
    loadout,
    pilot,
    actions,
    tag,
    goToTab,
    unlockAirframe: (id) => unlockAirframe(id),
  };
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
      else setPreviewLv((lv) => ((lv % 6) + 1) as PreviewLevel);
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

  useEffect(() => setInspect(null), [pilot]);

  const ready = readyCountByTab(save, s.mirrorNodes);
  const panelProps: HangarPanelProps = {
    save,
    mirrorNodes: s.mirrorNodes,
    coop,
    pilot,
    loadout,
    actions,
    nav: panelNav,
    goToTab,
    inspecting: inspect,
  };

  // ── bay: trimmed 2-socket schematic, 1..6 pattern preview, stats ──
  const sockets: Partial<Record<SocketId, SocketState>> = {
    primary: { filled: true, label: WEAPON_SHORT[loadout.primaryWeaponId], tone: WEAPON_HUE[loadout.primaryWeaponId] },
    secondary: !secondaryUnlocked
      ? { filled: false, locked: true, label: 'LOCKED' }
      : loadout.secondaryWeaponId !== null
        ? { filled: true, label: WEAPON_SHORT[loadout.secondaryWeaponId], tone: WEAPON_HUE[loadout.secondaryWeaponId] }
        : { filled: false, label: 'EMPTY' },
  };
  const activeSocket: SocketId | null =
    subject.kind === 'weapon'
      ? subject.hardpoint
      : subject.kind === 'mirror' && subject.id === 'mirror_dual_hardpoint'
        ? 'secondary'
        : null;

  const equippedPattern = { weaponId: loadout.primaryWeaponId, level: previewLv };
  const pattern =
    subject.kind === 'weapon' && subject.id !== null
      ? { weaponId: subject.id, level: previewLv }
      : equippedPattern;
  const comparing = pattern.weaponId !== equippedPattern.weaponId;

  const curStats = shipStatRows(shipStats(loadout.airframeId, save.mirrorRanks));
  const previewMirrorRanks = (nodeId: MirrorNodeId): Readonly<Record<MirrorNodeId, number>> => {
    const curRank = save.mirrorRanks[nodeId] ?? 0;
    const maxRank = MIRROR_NODES[nodeId].maxRank;
    return { ...save.mirrorRanks, [nodeId]: Math.min(maxRank, curRank + 1) };
  };
  const previewStats =
    subject.kind === 'airframe' && subject.id !== loadout.airframeId
      ? shipStatRows(shipStats(subject.id, save.mirrorRanks))
      : subject.kind === 'mirror' && (save.mirrorRanks[subject.id] ?? 0) < MIRROR_NODES[subject.id].maxRank
        ? shipStatRows(shipStats(loadout.airframeId, previewMirrorRanks(subject.id)))
        : null;

  const bayInfo = airframeUnlockInfo(save, bayAirframe);

  const prompts: PromptAction[] = [
    { intent: 'move', label: 'NAVIGATE' },
    { intent: 'confirm', label: 'SELECT' },
    { intent: 'tabs', label: 'TABS' },
    { intent: 'page', label: 'AIRFRAME' },
    { intent: 'alt', label: view.alt?.label ?? '', hidden: view.alt === null },
    { intent: 'alt2', label: coop ? `EDIT ${pilot === 0 ? '2P' : '1P'}` : `PREVIEW LV ${(previewLv % 6) + 1}` },
    { intent: 'start', label: 'LAUNCH', hidden: coopBlocked },
    { intent: 'cancel', label: 'TITLE' },
  ];

  return (
    <div
      className={cx('fs-root fs-screen fs-shell fs-hangar-deck', coop && 'is-coop')}
      data-testid="hangar-screen"
      data-reduced-flash={save.settings.reducedFlash ? 'on' : 'off'}
      data-cvd={save.settings.colorBlindMode}
    >
      <div className={cx('fs-frame fs-hangar-frame', coop && 'has-coop')} ref={containerRef}>
        <i className="fs-frame-corner is-tl" aria-hidden="true" />
        <i className="fs-frame-corner is-tr" aria-hidden="true" />
        <i className="fs-frame-corner is-bl" aria-hidden="true" />
        <i className="fs-frame-corner is-br" aria-hidden="true" />

        {/* ── topbar (single currency: SALVAGE) ── */}
        <header className="fs-hangar-top">
          <NavButton nav={item(IDX.back, 'topbar')} className="fs-btn-ghost fs-hangar-back" ariaLabel="Back to title" testId="hangar-back" onActivate={() => actions.openTitle()}>
            <Icon name="chevronLeft" size={12} /> TITLE
          </NavButton>
          <div className="fs-hangar-brand">
            <span className="fs-kicker">
              <Icon name="hangar" size={12} /> BAY-07 MIRROR HANGAR
            </span>
            <h1 className="fs-hangar-h1">
              SQUADRON <em>{STRINGS_EN.hangar.title}</em>
            </h1>
          </div>
          <div className="fs-hangar-wallet">
            <div className="fs-hangar-meter" title="Salvage: unlocks Mirror Tech Tree nodes, Airframes, and Squadron Liveries.">
              <span className="fs-readout-label">{STRINGS_EN.hangar.salvage}</span>
              <CurrencyAmount amount={save.salvage} currency="salvage" testId="salvage-readout" />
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
                <StateRibbon ribbon={bayAirframe === loadout.airframeId ? { label: `EQUIPPED · ${tag}`, tone: 'emerald' } : { label: 'OWNED', tone: 'cyan' }} />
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
                    <CostTag cost={bayInfo.cost} currency="salvage" compact />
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
                  {comparing ? 'PATTERN · VS 1ST' : 'FIRING PATTERN'}
                </span>
                <div className="fs-hangar-pattern-box">
                  <ShotPatternPreview
                    weaponId={pattern.weaponId}
                    level={pattern.level}
                    compare={comparing ? equippedPattern : null}
                    reducedFlash={save.settings.reducedFlash}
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
                      ariaLabel={`Preview level ${lv}`}
                      onActivate={() => setPreviewLv(lv)}
                    >
                      {lv}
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

            <MirrorPerksSummary
              mirrorRanks={save.mirrorRanks}
              airframeId={bayAirframe}
              armedContractId={save.contracts.armedId}
              techTreeHint={
                activeTab.id === 'loadout'
                  ? 'TECH TREE [E / RB]'
                  : activeTab.id === 'squadron'
                    ? 'TECH TREE [Q / LB]'
                    : null
              }
            />
          </section>

          {/* Right: 3-Tab Arsenal + Live Inspector */}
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
              {activeTab.id === 'tech_tree' && <TechTreePanel {...panelProps} />}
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
