// Fire Sharker v0.7 — the FLIGHT DECK (screen === 'title'). Picking a weapon IS picking the plane.
//
//   top      : FIRE SHARKER marquee · 36-badge Threat counter · [notice ✕] [OPTIONS] [CONTROLS]
//   mode     : [ 1P SOLO | 2P CO-OP ] · [ CAMPAIGN | DROP-IN | BOSS PRACTICE ]
//   campaign : [ FIRE SHARKER 10 SECTORS | CLASSIC 10-STAGE ]
//   submode  : [ARCADE PURE] + Threat 0–5 (gated) | Drop-In Acts (clearedBossIds) |
//              Boss Practice ◂boss▸ ◂phase▸ [MY LAST BUILD] — plus the Doctrine Kit selector (3 per plane)
//   deck     : 6 aircraft cards (socket-less ShipSchematic + live pattern + hitbox/speed/shield/bombs +
//              chassis rule + 6 Threat Clear badges)
//   launch   : [READY] [SWAP P1/P2 INPUTS] (2P) · [LAUNCH] · optional [RESUME] [DISCARD] checkpoint
//
// Hybrid 2P navigation: the strip / launch zones run one `useFocusNav` cursor on P1's sources only; the deck
// runs `useDualCursorNav` with `coopNavBindings`. P1 hands off UP-from-deck → submode and DOWN-from-submode →
// deck (and DOWN-from-deck → launch, UP-from-launch → deck). P2 lives in the deck. A READY-locked pilot never
// detaches: hand-offs and strip changes leave its choice and lock untouched. Zero tick-0 modals.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GameActions, HudSnapshot } from '@app/hudStore';
import type { BossId, WeaponId } from '@content/types';
import { CONTENT_REGISTRY } from '@content/registry';
import { CLASSIC_SECTOR_ORDER } from '@content/classic';
import { STRINGS_EN } from '@content/strings.en';
import { THREAT_RANKS } from '@content/threatRanks';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import { DOCTRINE_KITS, DOCTRINE_KIT_ORDER, type DoctrineKitId } from '@content/doctrineKits';
import {
  DROP_IN_ACTS,
  getAllThreatClearBadges,
  getMaxSelectableThreatRank,
  getPracticeSnapshotForPlane,
  getUnlockedBossPracticeIds,
  isDropInActUnlocked,
} from '@content/profileAccess';
import { FX_SCALE } from '@sim/constants';
import {
  NO_INPUT,
  nearestEnabledIndex,
  useDualCursorNav,
  useFocusNav,
  type NavDir,
  type NavHandoff,
  type NavInputSource,
  type PlayerSlot,
  type ZoneLinks,
} from '../nav/useFocusNav';
import { coopNavBindings } from '../nav/coopNav';
import { Badge, Icon, NavButton, PromptBar, cx, useClickOnConfirm } from '../kit';
import { WEAPON_HUE } from '../format';
import { practiceBuildLabel } from '../buildModel';
import { BezelBadges } from '../hud/BezelBadges';
import { ShipSchematic } from '../viz/ShipSchematic';
import { ShotPatternPreview } from '../viz/ShotPatternPreview';
import { weaponReach } from '../viz/patternModel'; // p6 (#12)
import { CoopInputWarning, isCoopInputBlocked } from './CoopInputWarning';
import { ControlsOverlay, OptionsOverlay } from './OptionsOverlay';
import {
  V8AttractScreen,
  V8PlaneBay,
  V8TitleHeroBackdrop,
  V8TitleLogo,
  v8PlaneSpriteUrl,
  markV8AttractDismissed,
  shouldStartV8Attract,
} from './V8TitleStage'; // g9 + q1
import { useTouchLayout } from '../useTouchLayout';
import '../styles/touchDeck.css';

export interface WeaponSelectOverlayProps {
  readonly openOnline?: () => void;
  readonly snapshot: HudSnapshot;
  readonly actions: GameActions;
  /** False until the saved profile and checkpoint have loaded. Launch stays blocked meanwhile. */
  readonly storageReady?: boolean;
}

/** The six Flight Deck focus zones (2P vertical strip order). */
export const TITLE_ZONES: ZoneLinks = {
  top: { down: 'mode' },
  mode: { up: 'top', down: 'campaign' },
  campaign: { up: 'mode', down: 'submode' },
  submode: { up: 'campaign', down: 'deck' },
  deck: { up: 'submode', down: 'launch' },
  launch: { up: 'deck' },
};

/** Solo Flight Deck focus zones: adds horizontal `mode <-> campaign` links matching the 2-col strip layout. */
export const TITLE_ZONES_SOLO: ZoneLinks = {
  ...TITLE_ZONES,
  mode: { up: 'top', right: 'campaign', down: 'campaign' },
  campaign: { up: 'mode', left: 'mode', down: 'submode' },
};

export type FlightDeckKind = 'campaign' | 'drop_in' | 'boss_practice';

const SORTIE_KINDS: readonly { readonly kind: FlightDeckKind; readonly label: string }[] = [
  { kind: 'campaign', label: 'CAMPAIGN' },
  { kind: 'drop_in', label: 'DROP-IN' },
  { kind: 'boss_practice', label: 'BOSS PRACTICE' },
];

export const THREAT_BADGE_TOTAL = 36;
const TOUCH_FLIGHT_GUIDE: Record<WeaponId, { name: string; tip: string }> = {
  wpn_seeker: { name: 'WASP', tip: 'Sweep trailing pods and Focus to lock.' },
  wpn_beam: { name: 'LANCER', tip: 'Line up and hold the beam on target.' },
  wpn_spread: { name: 'SHRIKE', tip: 'Dive close to land the whole spread.' },
  wpn_flamer: { name: 'SHARK', tip: 'Sweep flames across the formation.' },
  wpn_flame: { name: 'BASTION', tip: 'Get close. Shells burst at half screen.' },
  wpn_chakram: { name: 'GLAIVE', tip: 'Catch returning discs to build tempo.' },
};

const DECK_COUNT = WEAPON_PLANE_ORDER.length;
const NO_SOURCES: readonly NavInputSource[] = [NO_INPUT];

/** The 3 Doctrine Kits of a plane, in catalogue order. */
export function kitsForPlane(weaponId: WeaponId): readonly DoctrineKitId[] {
  return DOCTRINE_KIT_ORDER.filter((id) => DOCTRINE_KITS[id].weaponId === weaponId);
}

/** Cycle a plane's kit selection by `step` (wraps). */
export function cycleKit(weaponId: WeaponId, current: DoctrineKitId | undefined, step: -1 | 1): DoctrineKitId {
  const kits = kitsForPlane(weaponId);
  const idx = current !== undefined ? kits.indexOf(current) : -1;
  const base = idx < 0 ? 0 : idx;
  return kits[(base + step + kits.length) % kits.length] as DoctrineKitId;
}

/** Plane speed in px/tick with two decimals (`moveSpeedFx` is Q24.8). */
export function formatPlaneSpeed(moveSpeedFx: number): string {
  return (moveSpeedFx / FX_SCALE).toFixed(2);
}

/** Hitbox radius in px with two decimals. */
export function formatHitbox(hitboxRadiusFx: number): string {
  return (hitboxRadiusFx / FX_SCALE).toFixed(2);
}

function bossName(id: BossId): string {
  return (STRINGS_EN.bosses as Readonly<Record<string, { readonly name: string }>>)[id]?.name ?? id;
}

function sectorName(id: string): string {
  return (STRINGS_EN.sectors as Readonly<Record<string, { readonly name: string }>>)[id]?.name ?? id;
}

const ACT_NUMERAL: Readonly<Record<1 | 2 | 3 | 4 | 5, string>> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV', 5: 'V' };

type Sheet = 'options' | 'controls' | null;
type KitSel = Readonly<Record<PlayerSlot, Partial<Record<WeaponId, DoctrineKitId>>>>;

interface ItemDef {
  readonly key: string;
  readonly zone: keyof typeof TITLE_ZONES & string;
}

export function WeaponSelectOverlay({ snapshot: s, actions, openOnline, storageReady = true }: WeaponSelectOverlayProps) {
  const profile = s.profileV4;
  const settings = profile.settings;
  const coop = s.mode === 'coop';
  const coopBlocked = isCoopInputBlocked(s.mode, s.coopInputStatus);
  const checkpoint = s.runCheckpoint;
  const hasCheckpoint = checkpoint !== null;
  const resumeBlocked = checkpoint !== null && isCoopInputBlocked(checkpoint.mode, s.coopInputStatus);
  const campaignMode = s.campaignMode;
  const arcadePure = profile.arcadePureDefault;

  const [sheet, setSheet] = useState<Sheet>(null);
  const [attractOpen, setAttractOpen] = useState<boolean>(() => shouldStartV8Attract()); // q1
  const [kind, setKind] = useState<FlightDeckKind>(() =>
    s.sortieSelection.kind === 'drop_in' || s.sortieSelection.kind === 'boss_practice' ? s.sortieSelection.kind : 'campaign',
  );
  const maxThreat = getMaxSelectableThreatRank(profile);
  const [threatPick, setThreatPick] = useState<number>(() => (s.sortieSelection.kind === 'campaign' ? s.sortieSelection.threatRank : 0));
  const threatRank = Math.min(threatPick, maxThreat);
  const [dropInAct, setDropInAct] = useState<1 | 2 | 3 | 4 | 5>(1);
  const unlockedBosses = getUnlockedBossPracticeIds(profile);
  const [bossPick, setBossPick] = useState<BossId | null>(null);
  const practiceBoss: BossId | null =
    bossPick !== null && unlockedBosses.includes(bossPick) ? bossPick : (unlockedBosses[0] ?? null);
  const phaseCount = practiceBoss === null ? 1 : Math.max(1, Math.min(3, CONTENT_REGISTRY.bosses[practiceBoss].phases.length));
  const [phasePick, setPhasePick] = useState(1);
  const practicePhase = Math.min(phasePick, phaseCount) as 1 | 2 | 3;
  const [useLastBuild, setUseLastBuild] = useState(false);
  const [kitSel, setKitSel] = useState<KitSel>({ p1: {}, p2: {} });
  const touch = useTouchLayout();
  const touchDeck = touch && !coop;
  const showThreatPicker = !touchDeck || maxThreat > 0;
  const [soloPick, setSoloPick] = useState<number>(() => Math.max(0, WEAPON_PLANE_ORDER.indexOf(profile.lastP1Weapon)));
  const [p1InDeck, setP1InDeck] = useState(() => !hasCheckpoint);
  const [hover, setHover] = useState<number | null>(null);
  const { containerRef, onConfirm } = useClickOnConfirm();

  const kitsRelevant = !arcadePure && kind !== 'campaign';
  const dropInDef = DROP_IN_ACTS.find((d) => d.act === dropInAct) ?? DROP_IN_ACTS[0]!;
  const dropInLocked = kind === 'drop_in' && !isDropInActUnlocked(profile, dropInAct);
  const practiceLocked = kind === 'boss_practice' && practiceBoss === null;
  let lockReason: string | null = null;
  if (dropInLocked) {
    const req = dropInDef.requiresBossId;
    lockReason = `ACT ${ACT_NUMERAL[dropInAct]} LOCKED · CLEAR ${req !== null ? bossName(req).toUpperCase() : 'THE PREVIOUS ACT'}`;
  } else if (practiceLocked) {
    lockReason = 'BOSS PRACTICE LOCKED · REACH ANY BOSS';
  }

  /* ---------------------------------------------------------------- */
  /* Dual-cursor deck (2P)                                              */
  /* ---------------------------------------------------------------- */

  const bindings = useMemo(() => coopNavBindings(s.coopInputStatus), [s.coopInputStatus]);
  const navEnabled = sheet === null && !attractOpen;
  const dismissAttract = useCallback((): void => {
    markV8AttractDismissed();
    actions.playUiCue('ui_confirm');
    setAttractOpen(false);
  }, [actions]);
  // Both pilots stay bound while P1 walks between the strip and the deck, so nobody's held input is reset.
  const p1DrivesDeck = coop && p1InDeck;
  const p1DeckSources = coop ? bindings.p1.sources : NO_SOURCES;
  const p2DeckSources = coop ? bindings.p2.sources : NO_SOURCES;

  // Forward-declared bridge so `onEdge` (dual) and `onAlt2` can drive the single cursor / mode toggle.
  const focusBridge = useRef<{ toZone(zone: 'submode' | 'launch'): void; toggleMode(): void }>({
    toZone: () => undefined,
    toggleMode: () => undefined,
  });

  const handoff = useRef<NavHandoff>({ handledKey: null }).current;
  /** Only aircraft choices and READY actions take precedence over the saved aircraft. */
  const userInteractedRef = useRef(false);

  const deck = useDualCursorNav({
    itemCount: DECK_COUNT,
    enabled: navEnabled && coop,
    wrap: false,
    p1Sources: p1DeckSources,
    p2Sources: p2DeckSources,
    p1Active: p1DrivesDeck,
    handoff,
    onConfirm: () => {
      userInteractedRef.current = true;
      actions.playUiCue('ui_confirm');
    },
    onCancel: () => actions.playUiCue('ui_cancel'),
    onEdge: (player: PlayerSlot, dir: NavDir) => {
      if (player === 'p1' && (dir === 'up' || dir === 'down')) {
        actions.playUiCue('ui_nav');
        focusBridge.current.toZone(dir === 'up' ? 'submode' : 'launch');
        return;
      }
      actions.playUiCue('ui_error');
    },
    onTab: (player, step) => {
      if (!kitsRelevant) return;
      const idx = deckRef.current.state[player].index;
      const weaponId = WEAPON_PLANE_ORDER[idx];
      if (weaponId === undefined) return;
      actions.playUiCue('ui_nav');
      setKitSel((prev) => ({ ...prev, [player]: { ...prev[player], [weaponId]: cycleKit(weaponId, prev[player][weaponId], step) } }));
    },
    onAlt2: (player) => {
      if (player === 'p1') focusBridge.current.toggleMode();
    },
  });
  const deckRef = useRef(deck);
  deckRef.current = deck;

  // Detect actual cursor moves while loading, excluding the automatic hand-off on a mode change.
  const deckDefaults = useRef({ p1: deck.state.p1.index, p2: deck.state.p2.index });
  useEffect(() => {
    const defaults = deckDefaults.current;
    if (!storageReady && (deck.state.p1.index !== defaults.p1 || deck.state.p2.index !== defaults.p2)) {
      userInteractedRef.current = true;
    }
  }, [storageReady, deck.state.p1.index, deck.state.p2.index]);

  // Seed both deck cursors from the saved planes once they have loaded.
  const seeded = useRef(false);
  const seededAtRender = seeded.current;
  useEffect(() => {
    if (seeded.current || !storageReady) return;
    seeded.current = true;
    if (userInteractedRef.current) return;
    const p1 = Math.max(0, WEAPON_PLANE_ORDER.indexOf(profile.lastP1Weapon));
    const p2 = Math.max(0, WEAPON_PLANE_ORDER.indexOf(profile.lastP2Weapon ?? profile.lastP1Weapon));
    deck.dispatch({ type: 'batch', actions: [
      { type: 'setIndex', player: 'p1', index: p1 },
      { type: 'setIndex', player: 'p2', index: p2 },
    ] });
  }, [deck, storageReady, profile.lastP1Weapon, profile.lastP2Weapon]);

  const p1Index = coop ? deck.state.p1.index : soloPick;
  const p2Index = deck.state.p2.index;
  const p1Weapon = WEAPON_PLANE_ORDER[p1Index] ?? 'wpn_seeker';
  const p2Weapon = WEAPON_PLANE_ORDER[p2Index] ?? p1Weapon;
  const p1Ready = deck.state.p1.confirmed;
  const p2Ready = deck.state.p2.confirmed;
  const bothReady = p1Ready && p2Ready;

  const kitFor = (player: PlayerSlot, weaponId: WeaponId): DoctrineKitId =>
    kitSel[player][weaponId] ?? (kitsForPlane(weaponId)[0] as DoctrineKitId);

  /* ---------------------------------------------------------------- */
  /* Single-cursor item registry                                        */
  /* ---------------------------------------------------------------- */

  const items: ItemDef[] = [];
  for (const id of WEAPON_PLANE_ORDER) items.push({ key: `deck:${id}`, zone: 'deck' });
  if (coop) {
    items.push({ key: 'launch:ready', zone: 'launch' });
    items.push({ key: 'launch:swap', zone: 'launch' });
  }
  items.push({ key: 'launch:go', zone: 'launch' });
  if (hasCheckpoint) {
    items.push({ key: 'launch:resume', zone: 'launch' });
    items.push({ key: 'launch:discard', zone: 'launch' });
  }
  if (s.upgradeNotice !== null) items.push({ key: 'top:notice', zone: 'top' });
  if (openOnline && !touch) items.push({ key: 'top:online', zone: 'top' });
  items.push({ key: 'top:options', zone: 'top' });
  items.push({ key: 'top:controls', zone: 'top' });
  items.push({ key: 'mode:toggle', zone: 'mode' });
  for (const k of SORTIE_KINDS) items.push({ key: `mode:${k.kind}`, zone: 'mode' });
  items.push({ key: 'campaign:core', zone: 'campaign' });
  items.push({ key: 'campaign:classic', zone: 'campaign' });
  items.push({ key: 'sub:arcade', zone: 'submode' });
  if (kind === 'campaign') {
    if (showThreatPicker) {
      for (const def of THREAT_RANKS) items.push({ key: `sub:threat:${def.rank}`, zone: 'submode' });
    }
  } else if (kind === 'drop_in') {
    for (const def of DROP_IN_ACTS) items.push({ key: `sub:act:${def.act}`, zone: 'submode' });
  } else if (practiceBoss !== null) {
    items.push({ key: 'sub:boss', zone: 'submode' });
    items.push({ key: 'sub:phase', zone: 'submode' });
    if (!arcadePure) items.push({ key: 'sub:lastbuild', zone: 'submode' });
  }
  if (kitsRelevant) for (let i = 0; i < 3; i++) items.push({ key: `sub:kit:${i}`, zone: 'submode' });

  const keys = items.map((it) => it.key);
  const keySig = keys.join('|');
  const indexOfKey = (key: string): number => keys.indexOf(key);
  const zoneOfKey = (key: string): string => items.find((it) => it.key === key)?.zone ?? '';

  /* ---------------------------------------------------------------- */
  /* Actions                                                            */
  /* ---------------------------------------------------------------- */

  const cue = actions.playUiCue;
  /** Drop-In always flies the Core campaign, whatever the campaign strip shows. */
  const sortieCampaign = kind === 'drop_in' ? 'core' : campaignMode;
  const launchBlocked = !storageReady || coopBlocked || lockReason !== null || (coop && !bothReady);

  const launch = (soloWeapon?: WeaponId): void => {
    if (launchBlocked) {
      cue('ui_error');
      return;
    }
    cue('ui_confirm');
    const w1: WeaponId = coop ? p1Weapon : (soloWeapon ?? p1Weapon);
    const w2: WeaponId | null = coop ? p2Weapon : null;
    actions.startSortie({
      weapons: [w1, w2],
      mode: s.mode,
      campaignMode: sortieCampaign,
      runKind: kind,
      arcadePure,
      threatRank: kind === 'campaign' ? threatRank : 0,
      doctrineKits: kitsRelevant ? [kitFor('p1', w1), w2 !== null ? kitFor('p2', w2) : null] : [null, null],
      useLastBuild: kind === 'boss_practice' && !arcadePure && useLastBuild,
      ...(kind === 'boss_practice' && practiceBoss !== null ? { practiceBossId: practiceBoss, practicePhase } : {}),
      ...(kind === 'drop_in' ? { startSectorId: dropInDef.sectorId } : {}),
    });
  };

  const toggleMode = (): void => {
    cue('ui_confirm');
    if (touch && openOnline && !coop) openOnline();
    else actions.setCoopMode(!coop);
  };
  focusBridge.current.toggleMode = toggleMode;

  const cycleBoss = (step: -1 | 1): void => {
    if (unlockedBosses.length === 0 || practiceBoss === null) return;
    const i = unlockedBosses.indexOf(practiceBoss);
    cue('ui_nav');
    setPhasePick(1);
    setBossPick(unlockedBosses[(i + step + unlockedBosses.length) % unlockedBosses.length] ?? null);
  };
  const cyclePhase = (step: -1 | 1): void => {
    cue('ui_nav');
    setPhasePick((practicePhase - 1 + step + phaseCount) % phaseCount + 1);
  };
  const cycleP1Kit = (step: -1 | 1): void => {
    if (!kitsRelevant) return;
    cue('ui_nav');
    setKitSel((prev) => ({ ...prev, p1: { ...prev.p1, [p1Weapon]: cycleKit(p1Weapon, prev.p1[p1Weapon], step) } }));
  };

  /* ---------------------------------------------------------------- */
  /* Single cursor (strip + launch; deck too in solo)                   */
  /* ---------------------------------------------------------------- */

  const initialKey = hasCheckpoint ? 'launch:resume' : `deck:${profile.lastP1Weapon}`;
  const focusEnabled = navEnabled && !p1DrivesDeck;
  const keysRef = useRef(keys);
  keysRef.current = keys;

  const quietFocus = useRef(false);
  const nav = useFocusNav({
    itemCount: keys.length,
    itemKeys: keys,
    enabled: navEnabled,
    suspended: p1DrivesDeck,
    handoff,
    ...(coop ? { sources: bindings.p1.sources } : {}),
    initialIndex: Math.max(0, indexOfKey(initialKey)),
    zoneLinks: coop ? TITLE_ZONES : TITLE_ZONES_SOLO,
    onConfirm,
    onTab: (step) => {
      const key = keysRef.current[navRef.current.focusedIndex] ?? '';
      if (key === 'sub:boss') cycleBoss(step);
      else if (key === 'sub:phase') cyclePhase(step);
      else cycleP1Kit(step);
    },
    onAlt2: toggleMode,
    onBlocked: () => cue('ui_error'),
    onFocusChange: index => {
      if (quietFocus.current) return;
      if (!coop && index < DECK_COUNT && index !== soloPick) userInteractedRef.current = true;
      cue('ui_nav');
    },
  });
  const navRef = useRef(nav);
  navRef.current = nav;
  const { focusedIndex, setFocusedIndex, resetZoneMemory } = nav;

  // Keep the cursor on the same logical item when the item list reshapes (mode / kind / checkpoint changes).
  const focusMemo = useRef<{ sig: string; key: string }>({ sig: keySig, key: keys[focusedIndex] ?? '' });
  const lastStripKey = useRef<string | null>(null);
  const itemBlocked = (key: string): boolean => {
    if (key === 'launch:go') return launchBlocked;
    if (key === 'launch:resume') return resumeBlocked;
    return key.startsWith('sub:threat:') && Number(key.slice('sub:threat:'.length)) > maxThreat;
  };
  /** Where the cursor goes when its item left the list: same zone if anything there can take it, else the deck. */
  const indexAfterVanish = (zone: string): number => {
    const preferred = zone === 'submode' ? ['sub:arcade'] : zone === 'launch' && coop ? ['launch:ready'] : zone === 'launch' ? ['launch:resume', 'launch:go'] : [];
    for (const key of preferred) if (keys.includes(key) && !itemBlocked(key)) return keys.indexOf(key);
    const inZone = nearestEnabledIndex(focusedIndex, keys.length, (i) => items[i]!.zone !== zone || itemBlocked(keys[i]!));
    return inZone ?? p1Index;
  };
  useLayoutEffect(() => {
    const memo = focusMemo.current;
    if (memo.sig !== keySig) {
      const at = keys.indexOf(memo.key);
      if (at >= 0 && at !== focusedIndex) {
        focusMemo.current = { sig: keySig, key: memo.key };
        setFocusedIndex(at);
        return;
      }
      if (at < 0) {
        const prefix = memo.key.split(':')[0] ?? '';
        const zone = prefix === 'sub' ? 'submode' : prefix;
        resetZoneMemory(zone);
        const target = indexAfterVanish(zone);
        focusMemo.current = { sig: keySig, key: keys[target] ?? '' };
        setFocusedIndex(target);
        return;
      }
    }
    const key = keys[focusedIndex] ?? '';
    focusMemo.current = { sig: keySig, key };
    if (key.startsWith('sub:')) lastStripKey.current = key;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keySig captures `keys`
  }, [keySig, focusedIndex, setFocusedIndex, resetZoneMemory, hasCheckpoint]);

  // Saved selections arrived after the first render: show them, unless the pilot already started choosing.
  const hydrated = useRef(storageReady);
  // The effects below still see the old cursors during the commit that seeds the saved choices.
  const hydratingNow = !hydrated.current && storageReady;
  useEffect(() => {
    if (hydrated.current || !storageReady) return;
    hydrated.current = true;
    if (userInteractedRef.current) return;
    const sel = s.sortieSelection;
    setKind(sel.kind === 'drop_in' || sel.kind === 'boss_practice' ? sel.kind : 'campaign');
    setThreatPick(sel.kind === 'campaign' ? sel.threatRank : 0);
    setSoloPick(Math.max(0, WEAPON_PLANE_ORDER.indexOf(profile.lastP1Weapon)));
    setP1InDeck(coop && !hasCheckpoint);
    quietFocus.current = true;
    setFocusedIndex(indexOfKey(initialKey));
    quietFocus.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, on the first hydrated snapshot
  }, [storageReady]);

  // Solo: the selected plane follows the cursor through the deck.
  useEffect(() => {
    if (!coop && focusedIndex < DECK_COUNT) setSoloPick(focusedIndex);
  }, [coop, focusedIndex]);

  // 2P hand-off: the single cursor entering the deck (DOWN from submode / UP from launch) gives P1 to the
  // dual cursor. `setIndex` is ignored for a READY-locked pilot, so a lock never detaches.
  useEffect(() => {
    if (hydratingNow || !coop || p1InDeck || !focusEnabled || focusedIndex >= DECK_COUNT) return;
    deckDefaults.current.p1 = focusedIndex;
    deck.dispatch({ type: 'setIndex', player: 'p1', index: focusedIndex });
    setP1InDeck(true);
  }, [hydratingNow, coop, p1InDeck, focusEnabled, focusedIndex, deck]);

  // While P1 drives the deck, mirror its card into the single cursor (zone memory / hand-back target).
  useEffect(() => {
    if (!seededAtRender || !coop || !p1InDeck || deck.state.p1.index === focusedIndex) return;
    quietFocus.current = true;
    setFocusedIndex(deck.state.p1.index);
    quietFocus.current = false;
  }, [seededAtRender, coop, p1InDeck, deck.state.p1.index, focusedIndex, setFocusedIndex]);

  // Leaving 2P: the single cursor owns everything again.
  useEffect(() => {
    if (!coop) setP1InDeck(false);
  }, [coop]);

  focusBridge.current.toZone = useCallback(
    (zone: 'submode' | 'launch') => {
      const ks = keysRef.current;
      let target = -1;
      if (zone === 'submode') {
        const last = lastStripKey.current;
        target = last !== null ? ks.indexOf(last) : -1;
        if (target < 0) target = ks.indexOf('sub:arcade');
      } else {
        target = ks.indexOf(launchBlocked ? 'launch:ready' : 'launch:go');
      }
      if (target < 0) return;
      setP1InDeck(false);
      setFocusedIndex(target);
    },
    [setFocusedIndex, launchBlocked],
  );

  const itemNav = (key: string, disabled = false) =>
    nav.getItemProps(Math.max(0, indexOfKey(key)), { zone: zoneOfKey(key), disabled });

  const openSheet = (next: Sheet): void => {
    cue('ui_confirm');
    setSheet(next);
  };

  const toggleP1Ready = (): void => {
    userInteractedRef.current = true;
    if (deck.state.p1.confirmed) {
      cue('ui_cancel');
      deck.dispatch({ type: 'cancel', player: 'p1' });
    } else {
      cue('ui_confirm');
      deck.dispatch({ type: 'confirm', player: 'p1' });
    }
  };

  const onDeckActivate = (i: number): void => {
    const weaponId = WEAPON_PLANE_ORDER[i] as WeaponId;
    if (!coop) {
      userInteractedRef.current = true;
      setSoloPick(i);
      if (!touch) launch(weaponId);
      return;
    }
    // Pointer / P1 confirm on a card: move P1 there (unless locked) and toggle READY.
    if (deck.state.p1.confirmed && deck.state.p1.choice === i) {
      cue('ui_cancel');
      deck.dispatch({ type: 'cancel', player: 'p1' });
      return;
    }
    if (!deck.state.p1.confirmed) {
      userInteractedRef.current = true;
      cue('ui_confirm');
      deck.dispatch({ type: 'batch', actions: [{ type: 'setIndex', player: 'p1', index: i }, { type: 'confirm', player: 'p1' }] });
    } else {
      cue('ui_error');
    }
  };

  /* ---------------------------------------------------------------- */
  /* Render                                                             */
  /* ---------------------------------------------------------------- */

  const badges = getAllThreatClearBadges(profile);
  const activeThreat = THREAT_RANKS[threatRank] ?? THREAT_RANKS[0];
  const p1Kits = kitsForPlane(p1Weapon);
  const p1Kit = kitFor('p1', p1Weapon);
  const p1Snapshot = getPracticeSnapshotForPlane(profile, p1Weapon);

  // Card loadout line: "My Last Build" (Boss Practice, toggle ON, snapshot saved) else the Doctrine Kit.
  const loadoutLine = (weaponId: WeaponId, kitId: DoctrineKitId): PlaneLoadoutLine => {
    const snap = kind === 'boss_practice' && useLastBuild ? getPracticeSnapshotForPlane(profile, weaponId) : null;
    return snap !== null
      ? { kind: 'last', text: `LAST BUILD · ${practiceBuildLabel(snap)}` }
      : { kind: 'kit', text: `KIT · ${DOCTRINE_KITS[kitId].name.toUpperCase()}` };
  };

  const launchLabel = !storageReady
    ? 'LOADING SAVE'
    : coop
    ? coopBlocked
      ? 'NEED 2P INPUT'
      : !bothReady
        ? `WAITING · ${p1Ready ? '' : 'P1 '}${p2Ready ? '' : 'P2 '}READY`.replace('  ', ' ')
        : 'LAUNCH 2P'
    : lockReason !== null
      ? 'LOCKED'
      : `LAUNCH ${WEAPON_PLANES[p1Weapon].callsign.toUpperCase()}`;

  return (
    <div
      className={cx('fs-root fs-screen fs-shell fs-title fs-flightdeck', coop && 'is-coop')}
      data-testid="title-screen"
      data-reduced-flash={settings.reducedFlash ? 'on' : 'off'}
      data-cvd={settings.colorBlindMode}
      data-sortie-kind={kind}
      data-p1-in-deck={coop && p1InDeck ? 'true' : 'false'}
    >
      <div className={cx('fs-frame fs-title-frame fs-fd-frame', touchDeck && 'fs-touch-deck')} ref={containerRef} data-testid="flight-deck">
        <V8TitleHeroBackdrop />
        <i className="fs-frame-corner is-tl" aria-hidden="true" />
        <i className="fs-frame-corner is-tr" aria-hidden="true" />
        <i className="fs-frame-corner is-bl" aria-hidden="true" />
        <i className="fs-frame-corner is-br" aria-hidden="true" />

        {/* ---------------- top ---------------- */}
        <header className="fs-topbar fs-fd-top">
          <div className="fs-marquee" aria-label="Fire Sharker">
            <V8TitleLogo />
            <h1 className="fs-marquee-title">
              <span>FIRE</span>
              <span>SHARKER</span>
            </h1>
            <span className="fs-marquee-kicker">FLIGHT DECK · PICK YOUR WEAPON, FLY ITS PLANE</span>
          </div>
          <div className="fs-fd-top-mid">
            <span className="fs-fd-badgecount" data-testid="threat-badge-total" data-value={badges.totalCleared}>
              <Icon name="star" size={12} /> THREAT CLEARS {badges.totalCleared}/{THREAT_BADGE_TOTAL}
            </span>
            {s.upgradeNotice !== null && (
              <span className="fs-fd-notice" data-testid="upgrade-notice" role="status">
                <Icon name="warning" size={12} />
                <span className="fs-fd-notice-text" title={s.upgradeNotice}>
                  {s.upgradeNotice}
                </span>
                <NavButton
                  nav={itemNav('top:notice')}
                  className="fs-btn-ghost fs-fd-notice-close"
                  testId="dismiss-upgrade-notice"
                  ariaLabel="Dismiss notice"
                  onActivate={() => {
                    cue('ui_cancel');
                    actions.dismissUpgradeNotice();
                  }}
                >
                  <Icon name="close" size={12} />
                </NavButton>
              </span>
            )}
          </div>
          <div className="fs-topbar-actions">
            {openOnline && !touch && <NavButton nav={itemNav('top:online')} onActivate={openOnline} ariaLabel="Play with a friend">Play with a friend</NavButton>}
            <NavButton nav={itemNav('top:options')} className="fs-btn-ghost" testId="open-options" ariaLabel="Options" onActivate={() => openSheet('options')}>
              <Icon name="options" size={14} /> OPTIONS
            </NavButton>
            <NavButton nav={itemNav('top:controls')} className="fs-btn-ghost" testId="open-controls" ariaLabel="Controls" onActivate={() => openSheet('controls')}>
              <Icon name="help" size={14} /> CONTROLS
            </NavButton>
          </div>
        </header>

        {/* ---------------- strip: mode · campaign · submode ---------------- */}
        <section className="fs-title-mode fs-fd-strip" aria-label="Sortie setup">
          <div className="fs-fd-row">
            <span className="fs-kicker">MODE</span>
            <NavButton
              nav={itemNav('mode:toggle')}
              onActivate={toggleMode}
              className="fs-mode-toggle"
              testId="mode-toggle"
              pressed={coop}
              ariaLabel={coop ? 'Mode: 2P co-op. Switch to 1P solo' : touch && openOnline ? 'Play with a friend' : 'Mode: 1P solo. Switch to 2P co-op'}
            >
              <span className={cx('fs-seg', !coop && 'on')}>1P SOLO</span>
              <span className={cx('fs-seg is-p2', coop && 'on')}>{touch && openOnline && !coop ? '2P ONLINE' : '2P CO-OP'}</span>
            </NavButton>
            <span className="fs-kicker fs-sortie-kicker">SORTIE</span>
            <div className="fs-sortie-seg" role="group" aria-label="Sortie type">
              {SORTIE_KINDS.map((k) => {
                const locked =
                  (k.kind === 'boss_practice' && unlockedBosses.length === 0);
                const active = kind === k.kind;
                return (
                  <NavButton
                    key={k.kind}
                    nav={itemNav(`mode:${k.kind}`)}
                    pressed={active}
                    className={cx('fs-sortie-pill', active && 'is-active', locked && 'is-locked')}
                    testId={`sortie-type-${k.kind}`}
                    ariaLabel={locked ? `${k.label} (locked: reach any boss)` : k.label}
                    onActivate={() => {
                      cue(locked ? 'ui_nav' : 'ui_confirm');
                      setKind(k.kind);
                    }}
                  >
                    {locked && <Icon name="lock" size={11} />}
                    {k.label}
                  </NavButton>
                );
              })}
            </div>
            {coop && (coopBlocked ? <CoopInputWarning status={s.coopInputStatus} /> : (
              <Badge tone="emerald" className="fs-title-mode-ok" testId="coop-ready-badge">
                2P · {s.coopInputStatus.p1Source.toUpperCase()} + {(s.coopInputStatus.p2Source ?? '').toUpperCase()}
                {s.coopInputsSwapped ? ' · SWAPPED' : ''}
              </Badge>
            ))}
          </div>

          <div className="fs-fd-row fs-campaign-strip" data-testid="campaign-strip" role="group" aria-label="Campaign">
            <span className="fs-kicker">CAMPAIGN</span>
            <div className="fs-sortie-seg">
              <NavButton
                nav={itemNav('campaign:core')}
                pressed={campaignMode === 'core'}
                className={cx('fs-sortie-pill fs-campaign-pill', campaignMode === 'core' && 'is-active')}
                testId="campaign-mode-core"
                onActivate={() => {
                  cue('ui_confirm');
                  actions.setCampaignMode('core');
                }}
              >
                FIRE SHARKER · {CONTENT_REGISTRY.sectorOrder.length} SECTORS
              </NavButton>
              <NavButton
                nav={itemNav('campaign:classic')}
                pressed={campaignMode === 'classic'}
                className={cx('fs-sortie-pill fs-campaign-pill is-classic', campaignMode === 'classic' && 'is-active')}
                testId="campaign-mode-classic"
                ariaLabel={`Classic ${CLASSIC_SECTOR_ORDER.length}-Stage Campaign`}
                onActivate={() => {
                  cue('ui_confirm');
                  actions.setCampaignMode('classic');
                  if (kind === 'drop_in') setKind('campaign');
                }}
              >
                CLASSIC · {CLASSIC_SECTOR_ORDER.length} STAGES
              </NavButton>
            </div>
            {kind === 'drop_in' && (
              <span className="fs-fd-hint">DROP-IN FLIES THE {CONTENT_REGISTRY.sectorOrder.length}-SECTOR CAMPAIGN</span>
            )}
          </div>

          <div className="fs-fd-row fs-sortie-sub" data-testid={`sortie-sub-${kind}`} role="group" aria-label="Sortie options">
            <NavButton
              nav={itemNav('sub:arcade')}
              role="switch"
              pressed={arcadePure}
              className={cx('fs-sub-pill fs-fd-arcade', arcadePure && 'is-active')}
              testId="arcade-pure-toggle"
              title="Arcade Pure: no Refit Bay, P-levels only (boss HP tuned for it)."
              onActivate={() => {
                cue('ui_confirm');
                actions.setArcadePureDefault(!arcadePure);
              }}
            >
              <Icon name={arcadePure ? 'lock' : 'powerUp'} size={11} /> ARCADE PURE {arcadePure ? 'ON' : 'OFF'}
            </NavButton>

            {kind === 'campaign' && !showThreatPicker && (
              <span className="fs-sortie-sub-info fs-threat-locked" data-testid="threat-rank-info">
                <Icon name="lock" size={12} /> CLEAR CORE S{CONTENT_REGISTRY.sectorOrder.length} FOR THREAT 1–5
              </span>
            )}
            {kind === 'campaign' && showThreatPicker && (
              <>
                <span className="fs-readout-label">THREAT</span>
                <div className="fs-sortie-sub-pills">
                  {THREAT_RANKS.map((def) => {
                    const locked = def.rank > maxThreat;
                    const selected = threatRank === def.rank;
                    return (
                      <NavButton
                        key={def.rank}
                        nav={itemNav(`sub:threat:${def.rank}`, locked)}
                        disabled={locked}
                        pressed={selected}
                        className={cx('fs-sub-pill', selected && 'is-active', def.rank >= 2 && 'is-hot', locked && 'is-locked')}
                        testId={`threat-rank-${def.rank}`}
                        ariaLabel={locked ? `Threat ${def.rank} (locked: clear Sector 10)` : `Threat ${def.rank}`}
                        onDisabledActivate={() => cue('ui_error')}
                        onActivate={() => {
                          cue('ui_threat_select');
                          setThreatPick(def.rank);
                        }}
                      >
                        T{def.rank}
                      </NavButton>
                    );
                  })}
                </div>
                <span className="fs-sortie-sub-info" data-testid="threat-rank-info">
                  {maxThreat === 0 ? (
                    <>
                      <Icon name="lock" size={11} /> CLEAR SECTOR 10 TO UNLOCK THREAT 1–5
                    </>
                  ) : (
                    <>
                      <b>{activeThreat.label}</b> · {activeThreat.subtitle}
                      {activeThreat.revengeBullets && ' · REVENGE BULLETS'}
                      {activeThreat.moduleOfferCount < 3 && ' · 2 MODULE CHOICES'}
                    </>
                  )}
                </span>
              </>
            )}

            {kind === 'drop_in' && (
              <>
                <span className="fs-readout-label">ACT</span>
                <div className="fs-sortie-sub-pills">
                  {DROP_IN_ACTS.map((def) => {
                    const unlocked = isDropInActUnlocked(profile, def.act);
                    const selected = dropInAct === def.act;
                    return (
                      <NavButton
                        key={def.act}
                        nav={itemNav(`sub:act:${def.act}`)}
                        pressed={selected}
                        className={cx('fs-sub-pill', selected && 'is-active', !unlocked && 'is-locked')}
                        testId={`dropin-act-${def.act}`}
                        ariaLabel={`Act ${def.act}: ${sectorName(def.sectorId)}${unlocked ? '' : ' (locked)'}`}
                        onActivate={() => {
                          cue(unlocked ? 'ui_confirm' : 'ui_error');
                          setDropInAct(def.act);
                        }}
                      >
                        {!unlocked && <Icon name="lock" size={11} />}
                        ACT {ACT_NUMERAL[def.act]} · S{def.sectorIndex + 1}
                      </NavButton>
                    );
                  })}
                </div>
                <span className="fs-sortie-sub-info" data-testid="dropin-info">
                  {sectorName(dropInDef.sectorId).toUpperCase()} · PAR BUILD
                </span>
              </>
            )}

            {kind === 'boss_practice' && practiceBoss !== null && (
              <>
                <NavButton
                  nav={itemNav('sub:boss')}
                  className="fs-sub-pill fs-fd-stepper"
                  testId="practice-boss"
                  ariaLabel={`Boss: ${bossName(practiceBoss)}. Confirm to advance, Q/E or LB/RB to cycle`}
                  onActivate={() => cycleBoss(1)}
                >
                  <Icon name="chevronLeft" size={11} />
                  <span className="fs-fd-stepper-value" data-boss={practiceBoss}>
                    {bossName(practiceBoss).toUpperCase()}
                  </span>
                  <Icon name="chevronRight" size={11} />
                </NavButton>
                <NavButton
                  nav={itemNav('sub:phase')}
                  className="fs-sub-pill fs-fd-stepper"
                  testId="practice-phase"
                  ariaLabel={`Phase ${practicePhase}. Confirm to advance, Q/E or LB/RB to cycle`}
                  onActivate={() => cyclePhase(1)}
                >
                  <Icon name="chevronLeft" size={11} />
                  <span className="fs-fd-stepper-value">PH {practicePhase}</span>
                  <Icon name="chevronRight" size={11} />
                </NavButton>
                {!arcadePure && (
                  <NavButton
                    nav={itemNav('sub:lastbuild')}
                    role="switch"
                    pressed={useLastBuild}
                    className={cx('fs-sub-pill', useLastBuild && 'is-active')}
                    testId="practice-last-build"
                    title={p1Snapshot === null ? 'No saved build for this plane yet — the Doctrine Kit is used.' : 'Fly your last practice build for this plane.'}
                    onActivate={() => {
                      cue('ui_confirm');
                      setUseLastBuild((v) => !v);
                    }}
                  >
                    MY LAST BUILD {useLastBuild ? 'ON' : 'OFF'}
                    {p1Snapshot === null ? (useLastBuild ? ' · NONE' : '') : ` · ${practiceBuildLabel(p1Snapshot)}`}
                  </NavButton>
                )}
              </>
            )}
            {lockReason !== null && (
              <Badge tone="crimson" testId="sortie-lock-reason">
                <Icon name="lock" size={11} /> {lockReason}
              </Badge>
            )}

            {kitsRelevant && (
              <>
                <span className="fs-readout-label fs-fd-kit-label">{coop ? 'P1 KIT' : 'KIT'}</span>
                <div className="fs-sortie-sub-pills" data-testid="doctrine-kits" data-weapon={p1Weapon}>
                  {p1Kits.map((kitId, i) => {
                    const selected = p1Kit === kitId;
                    return (
                      <NavButton
                        key={kitId}
                        nav={itemNav(`sub:kit:${i}`)}
                        pressed={selected}
                        className={cx('fs-sub-pill fs-fd-kit', selected && 'is-active')}
                        testId={`doctrine-kit-${i}`}
                        title={DOCTRINE_KITS[kitId].tagline}
                        onActivate={() => {
                          cue('ui_confirm');
                          setKitSel((prev) => ({ ...prev, p1: { ...prev.p1, [p1Weapon]: kitId } }));
                        }}
                      >
                        {DOCTRINE_KITS[kitId].name.toUpperCase()}
                      </NavButton>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </section>

        {/* ---------------- deck ---------------- */}
        <section
          className={cx('fs-deck fs-fd-deck', coop && 'is-dual')}
          aria-label="Aircraft"
          {...(coop ? deck.getContainerProps() : {})}
          onFocus={(e) => {
            // Tab or a click landed on the listbox itself: P1's input has to follow it here.
            if (coop && e.target === e.currentTarget) setP1InDeck(true);
          }}
        >
          {touchDeck && (
            <div className="fs-aircraft-strip" role="group" aria-label="Choose aircraft" data-testid="touch-deck-strip">
              {WEAPON_PLANE_ORDER.map((id, i) => (
                <div key={id} className={`hue-${WEAPON_HUE[id]}`} data-testid={`plane-card-${id}`} data-weapon={id}>
                  <NavButton
                    nav={itemNav(`deck:${id}`)}
                    testId={`weapon-${id}`}
                    className="fs-touch-plane"
                    pressed={id === p1Weapon}
                    controls="touch-deck-detail"
                    onActivate={() => onDeckActivate(i)}
                    ariaLabel={`Select ${WEAPON_PLANES[id].displayName}`}
                  >
                    <img src={v8PlaneSpriteUrl(id, 'p1')} alt="" width={46} height={48} draggable={false} />
                    {TOUCH_FLIGHT_GUIDE[id].name}
                  </NavButton>
                </div>
              ))}
            </div>
          )}
          {WEAPON_PLANE_ORDER.map((id, i) => {
            if (touchDeck && id !== p1Weapon) return null;
            const p1Here = coop ? deck.state.p1.index === i : soloPick === i;
            const p2Here = coop && deck.state.p2.index === i;
            const p1Locked = coop && deck.state.p1.confirmed && deck.state.p1.choice === i;
            const p2Locked = coop && deck.state.p2.confirmed && deck.state.p2.choice === i;
            return (
              <PlaneCard
                key={id}
                touch={touchDeck}
                weaponId={id}
                index={i}
                coop={coop}
                dualProps={coop ? deck.getItemProps(i) : null}
                nav={itemNav(`deck:${id}`)}
                focused={!coop && focusedIndex === i}
                active={touchDeck || (!coop && focusedIndex === i) || hover === i || (coop && (p1Here || p2Here))}
                p1Here={p1Here}
                p2Here={p2Here}
                p1Locked={p1Locked}
                p2Locked={p2Locked}
                p1Kit={kitsRelevant && p1Here ? loadoutLine(id, kitFor('p1', id)) : null}
                p2Kit={kitsRelevant && p2Here ? loadoutLine(id, kitFor('p2', id)) : null}
                hasSavedBuild={kind === 'boss_practice' && !arcadePure && getPracticeSnapshotForPlane(profile, id) !== null}
                badges={badges.cleared[id]}
                blocked={!coop && launchBlocked}
                reducedFlash={settings.reducedFlash}
                previewPaused={attractOpen}
                onBlocked={() => {
                  // A different card can still be selected while launch is waiting for storage.
                  if (!storageReady && i !== soloPick) setFocusedIndex(i);
                  cue('ui_error');
                }}
                onHover={(on) => setHover((h) => (on ? i : h === i ? null : h))}
                onActivate={() => onDeckActivate(i)}
              />
            );
          })}
        </section>

        {/* ---------------- launch ---------------- */}
        <section className="fs-fd-launch" aria-label="Launch" data-testid="launch-zone">
          {!coop && !hasCheckpoint && (
            <span className="fs-v8-launch-brief" data-testid="v8-launch-brief" aria-hidden="true">
              <b className="fs-v8-launch-plane">
                {WEAPON_PLANES[p1Weapon].code} · {WEAPON_PLANES[p1Weapon].callsign.toUpperCase()}
              </b>
              <span className="fs-v8-launch-sep">·</span>
              <span>{WEAPON_PLANES[p1Weapon].ruleTitle.toUpperCase()}</span>
              <span className="fs-v8-launch-sep">·</span>
              <span>
                {sortieCampaign === 'classic'
                  ? `CLASSIC ${CLASSIC_SECTOR_ORDER.length} STAGES`
                  : `${CONTENT_REGISTRY.sectorOrder.length} SECTORS`}{' '}
                ·{' '}
                {arcadePure ? 'ARCADE PURE' : kind === 'campaign' ? `THREAT T${threatRank}` : kind.replace('_', ' ').toUpperCase()}
              </span>
            </span>
          )}
          {coop && (
            <>
              <span className="fs-fd-ready" data-testid="coop-ready-state">
                <span className={cx('fs-fd-ready-pill is-p1', p1Ready && 'is-on')} data-ready={p1Ready}>
                  P1 {p1Ready ? 'READY' : '—'}
                </span>
                <span className={cx('fs-fd-ready-pill is-p2', p2Ready && 'is-on')} data-ready={p2Ready}>
                  P2 {p2Ready ? 'READY' : '—'}
                </span>
              </span>
              <NavButton nav={itemNav('launch:ready')} className="fs-btn-ghost" testId="p1-ready" pressed={p1Ready} onActivate={toggleP1Ready}>
                <Icon name="target" size={12} /> {p1Ready ? 'P1 UNREADY' : 'P1 READY'}
              </NavButton>
              <NavButton
                nav={itemNav('launch:swap')}
                className="fs-btn-ghost"
                testId="swap-coop-inputs"
                pressed={s.coopInputsSwapped}
                ariaLabel="Swap P1 and P2 inputs"
                onActivate={() => {
                  cue('ui_confirm');
                  actions.swapCoopInputSources();
                }}
              >
                <Icon name="swap" size={12} /> SWAP P1/P2 INPUTS
              </NavButton>
            </>
          )}
          <NavButton
            nav={itemNav('launch:go', launchBlocked)}
            disabled={launchBlocked}
            onDisabledActivate={() => cue('ui_error')}
            onActivate={() => launch()}
            className={cx('fs-fd-go', !launchBlocked && 'fs-btn-cta')}
            testId="launch-sortie"
          >
            <Icon name={launchBlocked ? 'warning' : 'play'} size={12} /> {launchLabel}
          </NavButton>
          {checkpoint !== null && (
            <span className="fs-fd-checkpoint" data-testid="checkpoint-row">
              <span className="fs-checkpoint-tag">
                <Icon name="star" size={12} /> {checkpoint.mode === 'coop' ? '2P' : '1P'} CHECKPOINT · {checkpoint.sectorName.toUpperCase()}
                {resumeBlocked && ' · CONNECT TWO INPUTS'}
              </span>
              <NavButton
                nav={itemNav('launch:resume', resumeBlocked)}
                disabled={resumeBlocked}
                onDisabledActivate={() => cue('ui_error')}
                onActivate={() => {
                  cue('ui_confirm');
                  actions.resumeCheckpoint();
                }}
                className="fs-btn-cta"
                testId="resume-checkpoint"
              >
                <Icon name="play" size={12} /> RESUME
              </NavButton>
              <NavButton
                nav={itemNav('launch:discard')}
                onActivate={() => {
                  cue('ui_cancel');
                  actions.discardCheckpoint();
                }}
                className="fs-btn-danger"
                testId="discard-checkpoint"
              >
                <Icon name="close" size={12} /> DISCARD
              </NavButton>
            </span>
          )}
        </section>

        <div className="fs-statusbar">
          <BezelBadges snapshot={s} actions={actions} className="is-inline" />
          <PromptBar
            actions={[
              { intent: 'move', label: 'SELECT' },
              { intent: 'confirm', label: coop ? 'READY' : 'LAUNCH' },
              { intent: 'cancel', label: 'UNREADY', hidden: !coop },
              { intent: 'tabs', label: 'KIT', keys: ['Q', 'E'], hidden: !kitsRelevant },
              { intent: 'alt2', label: coop ? '1P SOLO' : '2P CO-OP' },
            ]}
          />
        </div>
      </div>

      {sheet === 'options' && <OptionsOverlay snapshot={s} actions={actions} onClose={() => setSheet(null)} />}
      {sheet === 'controls' && (
        <ControlsOverlay actions={actions} coop={coop} swapped={s.coopInputsSwapped} onClose={() => setSheet(null)} />
      )}
      {attractOpen && <V8AttractScreen onDismiss={dismissAttract} />}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Aircraft card
// ─────────────────────────────────────────────────────────────────────────────

/** Per-pilot loadout line under a card: the Doctrine Kit, or the saved Boss Practice "My Last Build". */
export interface PlaneLoadoutLine {
  readonly kind: 'kit' | 'last';
  readonly text: string;
}

function PlaneCard(p: {
  readonly touch: boolean;
  readonly weaponId: WeaponId;
  readonly index: number;
  readonly coop: boolean;
  readonly dualProps: ReturnType<ReturnType<typeof useDualCursorNav>['getItemProps']> | null;
  readonly nav: ReturnType<ReturnType<typeof useFocusNav>['getItemProps']>;
  readonly focused: boolean;
  readonly active: boolean;
  readonly p1Here: boolean;
  readonly p2Here: boolean;
  readonly p1Locked: boolean;
  readonly p2Locked: boolean;
  readonly p1Kit: PlaneLoadoutLine | null;
  readonly p2Kit: PlaneLoadoutLine | null;
  readonly hasSavedBuild: boolean;
  readonly badges: readonly boolean[];
  readonly blocked: boolean;
  readonly reducedFlash: boolean;
  readonly previewPaused: boolean;
  /** Confirm or click on a card that cannot launch right now. */
  readonly onBlocked: () => void;
  readonly onHover: (on: boolean) => void;
  readonly onActivate: () => void;
}) {
  const id = p.weaponId;
  const plane = WEAPON_PLANES[id];
  const lit = p.badges.filter(Boolean).length;
  const noBay = plane.maxBombs === 0;
  const dual = p.dualProps;
  const { ref: dualRef, ...dualRest } = dual ?? { ref: undefined };
  // p6 (#12): track live preview level so the card-header REACH tag stays in sync without covering the preview
  const [previewLevel, setPreviewLevel] = useState(1);
  const reachPct = weaponReach(id, previewLevel).pct;
  return (
    <article
      ref={dualRef}
      {...(dual ? dualRest : {})}
      className={cx(
        'fs-wcard fs-plane-card',
        `hue-${WEAPON_HUE[id]}`,
        p.active && 'is-active',
        p.p1Here && 'is-primary',
        p.p1Here && p.coop && 'has-p1',
        p.p2Here && 'has-p2',
        p.p1Locked && 'is-p1-locked',
        p.p2Locked && 'is-p2-locked',
        p.blocked && 'is-blocked',
      )}
      data-weapon={id}
      data-saved-build={p.hasSavedBuild ? 'true' : undefined}
      id={p.touch ? 'touch-deck-detail' : dual?.id}
      data-testid={p.touch ? 'touch-deck-detail' : `plane-card-${id}`}
      aria-label={plane.displayName}
      onClick={p.coop ? p.onActivate : undefined}
      onPointerEnter={() => p.onHover(true)}
      onPointerLeave={() => p.onHover(false)}
    >
      <header className="fs-wcard-head">
        <span className="fs-wcard-idx">{String(p.index + 1).padStart(2, '0')}</span>
        <span className="fs-wcard-titles">
          <h3 className="fs-wcard-name">{plane.callsign.toUpperCase()}</h3>
          <span className="fs-wcard-full" title={`${plane.code} · ${plane.pillarLabel}`}>
            <b className="fs-wcard-code">{plane.code}</b>
            {' · '}
            {plane.pillarLabel.toUpperCase()}
          </span>
        </span>
        <span className="fs-v8-reach-tag" data-testid={`plane-reach-${id}`} aria-hidden="true">
          REACH {reachPct}%
        </span>
      </header>
      {p.touch && (
        <p className="fs-flight-tip" role="status" data-testid="touch-deck-tip">{TOUCH_FLIGHT_GUIDE[id].tip}</p>
      )}
      <div className="fs-plane-visual">
        {p.coop && (p.p1Here || p.p2Here) && (
          <span className="fs-plane-cursors" aria-hidden="true">
            {p.p1Here && <i className={cx('fs-plane-cursor is-p1', p.p1Locked && 'is-locked')}>{p.p1Locked ? 'P1 ✓' : 'P1'}</i>}
            {p.p2Here && <i className={cx('fs-plane-cursor is-p2', p.p2Locked && 'is-locked')}>{p.p2Locked ? 'P2 ✓' : 'P2'}</i>}
          </span>
        )}
        {p.hasSavedBuild && (
          <span className="fs-plane-saved" data-testid={`saved-build-${id}`} title="A Boss Practice build is saved for this plane">
            <Icon name="star" size={11} /> SAVED
          </span>
        )}
        <ShipSchematic weaponId={id} className="fs-plane-schematic" testId={`schematic-${id}`} />
        <V8PlaneBay weaponId={id} coop={p.coop} p1Here={p.p1Here} p2Here={p.p2Here} active={p.active} />
        <ShotPatternPreview
          weaponId={id}
          level={1}
          active={p.active}
          ambientCycle
          autoMorph
          onLevelChange={setPreviewLevel}
          reducedFlash={p.reducedFlash}
          paused={p.previewPaused}
          scale={1}
          className="fs-wcard-preview fs-plane-preview"
          testId={`preview-${id}`}
        />
      </div>
      <dl className="fs-plane-stats" data-testid={`plane-stats-${id}`}>
        <div>
          <dt>HITBOX</dt>
          <dd data-testid={`plane-hitbox-${id}`} title={`${formatHitbox(plane.hitboxRadiusFx)} px hitbox radius`}>
            {formatHitbox(plane.hitboxRadiusFx)}px
          </dd>
        </div>
        <div>
          <dt>SPEED</dt>
          <dd>{formatPlaneSpeed(plane.moveSpeedFx)}</dd>
        </div>
        <div>
          <dt>SHIELD</dt>
          <dd>
            {plane.startShieldCharges}/{plane.maxShieldCharges}
          </dd>
        </div>
        <div>
          <dt>BOMBS</dt>
          <dd className={cx(noBay && 'is-none')}>{noBay ? 'NO BAY' : `${plane.startBombs}/${plane.maxBombs}`}</dd>
        </div>
      </dl>
      <span className="fs-badge tone-amber fs-plane-rule" data-testid={`chassis-rule-${id}`} data-rule={plane.chassisRule} title={plane.ruleSummary}>
        <Icon name="shield" size={11} /> {plane.ruleTitle.toUpperCase()}
      </span>
      <div className="fs-plane-threat" data-testid={`threat-badges-${id}`} data-value={lit}>
        <span className="fs-plane-threat-label">THREAT</span>
        <span className="fs-plane-threat-cells" role="img" aria-label={`Threat clears ${lit} of 6`}>
          {p.badges.map((on, rank) => (
            <i key={rank} className={cx('fs-plane-threat-cell', on && 'is-lit')} title={`Threat ${rank}${on ? ' cleared' : ''}`} />
          ))}
        </span>
        <b>{lit}/6</b>
      </div>
      {(p.p1Kit !== null || p.p2Kit !== null) && (
        <div className="fs-plane-kits" data-testid={`plane-loadout-${id}`}>
          {p.p1Kit !== null && (
            <span className={cx('fs-plane-kit is-p1', p.p1Kit.kind === 'last' && 'is-last')} data-kind={p.p1Kit.kind} title={p.p1Kit.text}>
              {p.coop ? 'P1 ' : ''}
              {p.p1Kit.text}
            </span>
          )}
          {p.p2Kit !== null && (
            <span className={cx('fs-plane-kit is-p2', p.p2Kit.kind === 'last' && 'is-last')} data-kind={p.p2Kit.kind} title={p.p2Kit.text}>
              P2 {p.p2Kit.text}
            </span>
          )}
        </div>
      )}
      {!p.touch && (p.coop ? (
        <span
          ref={p.nav.ref}
          className={cx('fs-btn fs-wcard-launch', p.blocked && 'is-disabled')}
          data-testid={`weapon-${id}`}
          data-nav-index={p.nav['data-nav-index']}
          data-nav-zone={p.nav['data-nav-zone']}
          aria-hidden="true"
        >
          <Icon name="target" size={12} /> {p.p1Locked ? 'P1 LOCKED' : 'P1 SELECT'}
        </span>
      ) : (
        <NavButton
          nav={p.nav}
          disabled={p.blocked}
          onActivate={p.onActivate}
          onDisabledActivate={p.onBlocked}
          className={cx('fs-wcard-launch', p.p1Here && !p.blocked && 'fs-btn-cta', p.blocked && 'is-disabled')}
          testId={`weapon-${id}`}
          ariaLabel={p.blocked ? `${plane.displayName}: launch blocked` : `Launch ${plane.displayName}`}
        >
          {p.blocked ? (
            <>
              <Icon name="warning" size={12} /> LOCKED
            </>
          ) : (
            <>
              <Icon name="play" size={12} /> LAUNCH
            </>
          )}
        </NavButton>
      ))}
    </article>
  );
}
