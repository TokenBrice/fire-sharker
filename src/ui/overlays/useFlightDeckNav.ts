// Fire Sharker — Flight Deck cursors: one `useFocusNav` cursor on the strip / launch zones (deck too in solo) and
// `useDualCursorNav` on the 2P deck, with P1 walking between the two.
//
// Both hooks stay bound to their pilots' sources all the time; `p1InDeck` alone decides which one P1 drives, so
// nobody's held input is reset by a hand-off. A READY-locked pilot never detaches from its choice.
// The effects run in declaration order: seed the deck cursors, retain focus, hydrate, then hand off.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { GameActions, HudSnapshot } from '@app/hudStore';
import type { WeaponId } from '@content/types';
import { WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import {
  NO_INPUT,
  useDualCursorNav,
  useFocusNav,
  type FocusNavItemProps,
  type NavHandoff,
  type NavInputSource,
  type PlayerSlot,
} from '../nav/useFocusNav';
import { coopNavBindings } from '../nav/coopNav';
import { DECK_COUNT, TITLE_ZONES, TITLE_ZONES_SOLO, deckIndexOf, indexAfterVanish, zoneOfItem } from './flightDeckModel';

const NO_SOURCES: readonly NavInputSource[] = [NO_INPUT];

export interface FlightDeckNavOptions {
  readonly snapshot: HudSnapshot;
  readonly cue: GameActions['playUiCue'];
  /** False until the saved profile and checkpoint have loaded. */
  readonly storageReady: boolean;
  /** False while a sheet or the attract curtain covers the deck. */
  readonly enabled: boolean;
  /** Item keys in cursor order (`buildFlightDeckItems`). */
  readonly keys: readonly string[];
  /** Launch is blocked for a reason other than a pilot who is not READY. */
  readonly sortieBlocked: boolean;
  readonly resumeBlocked: boolean;
  readonly maxThreat: number;
  readonly onConfirm: (index: number) => void;
  readonly onToggleMode: () => void;
  readonly onCycleBoss: (step: -1 | 1) => void;
  readonly onCyclePhase: (step: -1 | 1) => void;
  readonly onCycleKit: (player: PlayerSlot, weaponId: WeaponId, step: -1 | 1) => void;
  /** The save arrived and the pilot has not chosen anything yet: show its sortie selection. */
  readonly onHydrate: () => void;
}

export function useFlightDeckNav(o: FlightDeckNavOptions) {
  const { snapshot: s, cue, storageReady, keys } = o;
  const { lastP1Weapon, lastP2Weapon } = s.profileV4;
  const coop = s.mode === 'coop';
  const hasCheckpoint = s.runCheckpoint !== null;

  const [soloPick, setSoloPick] = useState<number>(() => deckIndexOf(lastP1Weapon));
  const [p1InDeck, setP1InDeck] = useState(() => !hasCheckpoint);
  const p1DrivesDeck = coop && p1InDeck;
  const bindings = useMemo(() => coopNavBindings(s.coopInputStatus), [s.coopInputStatus]);
  const handoff = useRef<NavHandoff>({ handledKey: null }).current;
  /** Only aircraft choices and READY actions take precedence over the saved aircraft. */
  const userInteractedRef = useRef(false);
  // Forward-declared: the deck hands P1 to the strip cursor, which is created below it.
  const leaveDeckRef = useRef<(zone: 'submode' | 'launch') => void>(() => undefined);

  /* ---------------------------------------------------------------- */
  /* Dual-cursor deck (2P)                                              */
  /* ---------------------------------------------------------------- */

  const deck = useDualCursorNav({
    itemCount: DECK_COUNT,
    enabled: o.enabled && coop,
    wrap: false,
    p1Sources: coop ? bindings.p1.sources : NO_SOURCES,
    p2Sources: coop ? bindings.p2.sources : NO_SOURCES,
    p1Active: p1DrivesDeck,
    handoff,
    onConfirm: () => {
      userInteractedRef.current = true;
      cue('ui_confirm');
    },
    onCancel: () => cue('ui_cancel'),
    onEdge: (player, dir) => {
      if (player === 'p1' && (dir === 'up' || dir === 'down')) {
        cue('ui_nav');
        leaveDeckRef.current(dir === 'up' ? 'submode' : 'launch');
        return;
      }
      cue('ui_error');
    },
    onTab: (player, step) => {
      const weaponId = WEAPON_PLANE_ORDER[deckRef.current.state[player].index];
      if (weaponId !== undefined) o.onCycleKit(player, weaponId, step);
    },
    onAlt2: (player) => {
      if (player === 'p1') o.onToggleMode();
    },
  });
  const deckRef = useRef(deck);
  deckRef.current = deck;
  const { p1, p2 } = deck.state;

  // Detect actual cursor moves while loading, excluding the automatic hand-off on a mode change.
  const deckDefaults = useRef({ p1: p1.index, p2: p2.index });
  useEffect(() => {
    const defaults = deckDefaults.current;
    if (!storageReady && (p1.index !== defaults.p1 || p2.index !== defaults.p2)) userInteractedRef.current = true;
  }, [storageReady, p1.index, p2.index]);

  // Seed both deck cursors from the saved planes once they have loaded.
  const seeded = useRef(false);
  const seededAtRender = seeded.current;
  useEffect(() => {
    if (seeded.current || !storageReady) return;
    seeded.current = true;
    if (userInteractedRef.current) return;
    deck.dispatch({ type: 'batch', actions: [
      { type: 'setIndex', player: 'p1', index: deckIndexOf(lastP1Weapon) },
      { type: 'setIndex', player: 'p2', index: deckIndexOf(lastP2Weapon ?? lastP1Weapon) },
    ] });
  }, [deck, storageReady, lastP1Weapon, lastP2Weapon]);

  const p1Index = coop ? p1.index : soloPick;
  const p1Weapon = WEAPON_PLANE_ORDER[p1Index] ?? 'wpn_seeker';
  const p2Weapon = WEAPON_PLANE_ORDER[p2.index] ?? p1Weapon;
  const launchBlocked = o.sortieBlocked || (coop && !(p1.confirmed && p2.confirmed));

  /* ---------------------------------------------------------------- */
  /* Single cursor (strip + launch; deck too in solo)                   */
  /* ---------------------------------------------------------------- */

  const initialIndex = Math.max(0, keys.indexOf(hasCheckpoint ? 'launch:resume' : `deck:${lastP1Weapon}`));
  const quietFocus = useRef(false);
  const nav = useFocusNav({
    itemCount: keys.length,
    itemKeys: keys,
    enabled: o.enabled,
    suspended: p1DrivesDeck,
    handoff,
    ...(coop ? { sources: bindings.p1.sources } : {}),
    initialIndex,
    zoneLinks: coop ? TITLE_ZONES : TITLE_ZONES_SOLO,
    onConfirm: o.onConfirm,
    onTab: (step) => {
      const key = keys[navRef.current.focusedIndex] ?? '';
      if (key === 'sub:boss') o.onCycleBoss(step);
      else if (key === 'sub:phase') o.onCyclePhase(step);
      else o.onCycleKit('p1', p1Weapon, step);
    },
    onAlt2: o.onToggleMode,
    onBlocked: () => cue('ui_error'),
    onFocusChange: (index) => {
      if (quietFocus.current) return;
      if (!coop && index < DECK_COUNT && index !== soloPick) userInteractedRef.current = true;
      cue('ui_nav');
    },
  });
  const navRef = useRef(nav);
  navRef.current = nav;
  const { focusedIndex, setFocusedIndex, resetZoneMemory } = nav;
  const focusQuietly = (index: number): void => {
    quietFocus.current = true;
    setFocusedIndex(index);
    quietFocus.current = false;
  };

  // Keep the cursor on the same logical item when the item list reshapes (mode / kind / checkpoint changes).
  const keySig = keys.join('|');
  const focusMemo = useRef<{ sig: string; key: string }>({ sig: keySig, key: keys[focusedIndex] ?? '' });
  const lastStripKey = useRef<string | null>(null);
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
        const zone = zoneOfItem(memo.key);
        resetZoneMemory(zone);
        const locks = { launchBlocked, resumeBlocked: o.resumeBlocked, maxThreat: o.maxThreat };
        const target = indexAfterVanish(keys, zone, focusedIndex, coop, locks, p1Index);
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
    o.onHydrate();
    setSoloPick(deckIndexOf(lastP1Weapon));
    setP1InDeck(coop && !hasCheckpoint);
    focusQuietly(initialIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, on the first hydrated snapshot
  }, [storageReady]);

  // Solo: the selected plane follows the cursor through the deck.
  useEffect(() => {
    if (!coop && focusedIndex < DECK_COUNT) setSoloPick(focusedIndex);
  }, [coop, focusedIndex]);

  // 2P hand-off: the single cursor entering the deck (DOWN from submode / UP from launch) gives P1 to the
  // dual cursor. `setIndex` is ignored for a READY-locked pilot, so a lock never detaches.
  useEffect(() => {
    if (hydratingNow || !coop || p1InDeck || !o.enabled || focusedIndex >= DECK_COUNT) return;
    deckDefaults.current.p1 = focusedIndex;
    deck.dispatch({ type: 'setIndex', player: 'p1', index: focusedIndex });
    setP1InDeck(true);
  }, [hydratingNow, coop, p1InDeck, o.enabled, focusedIndex, deck]);

  // While P1 drives the deck, mirror its card into the single cursor (zone memory / hand-back target).
  useEffect(() => {
    if (!seededAtRender || !coop || !p1InDeck || p1.index === focusedIndex) return;
    focusQuietly(p1.index);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `focusQuietly` only wraps `setFocusedIndex`
  }, [seededAtRender, coop, p1InDeck, p1.index, focusedIndex, setFocusedIndex]);

  // Leaving 2P: the single cursor owns everything again.
  useEffect(() => {
    if (!coop) setP1InDeck(false);
  }, [coop]);

  leaveDeckRef.current = (zone) => {
    const last = zone === 'submode' && lastStripKey.current !== null ? keys.indexOf(lastStripKey.current) : -1;
    const target = last >= 0 ? last : keys.indexOf(zone === 'submode' ? 'sub:arcade' : launchBlocked ? 'launch:ready' : 'launch:go');
    if (target < 0) return;
    setP1InDeck(false);
    setFocusedIndex(target);
  };

  /* ---------------------------------------------------------------- */
  /* Pointer / confirm actions                                          */
  /* ---------------------------------------------------------------- */

  const toggleP1Ready = (): void => {
    userInteractedRef.current = true;
    cue(p1.confirmed ? 'ui_cancel' : 'ui_confirm');
    deck.dispatch({ type: p1.confirmed ? 'cancel' : 'confirm', player: 'p1' });
  };

  /** Solo: select the card. 2P: move P1 there (unless locked) and toggle READY. */
  const pickCard = (i: number): void => {
    if (!coop) {
      userInteractedRef.current = true;
      setSoloPick(i);
    } else if (!p1.confirmed) {
      userInteractedRef.current = true;
      cue('ui_confirm');
      deck.dispatch({ type: 'batch', actions: [{ type: 'setIndex', player: 'p1', index: i }, { type: 'confirm', player: 'p1' }] });
    } else if (p1.choice === i) {
      cue('ui_cancel');
      deck.dispatch({ type: 'cancel', player: 'p1' });
    } else {
      cue('ui_error');
    }
  };

  return {
    deck,
    focusedIndex,
    setFocusedIndex,
    p1InDeck,
    /** Tab or a click landed on the 2P listbox itself: P1's input has to follow it there. */
    enterDeck: () => setP1InDeck(true),
    p1Index,
    p1Weapon,
    p2Weapon,
    launchBlocked,
    itemNav: (key: string, disabled = false): FocusNavItemProps =>
      nav.getItemProps(Math.max(0, keys.indexOf(key)), { zone: zoneOfItem(key), disabled }),
    toggleP1Ready,
    pickCard,
  };
}
