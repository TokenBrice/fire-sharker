import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
  type RefObject,
} from 'react';
import { GameController } from './app/gameController';
import type { CombatFrame as CombatFrameComponent } from './ui/hud/CombatFrame';
import type { CombatOverlays as CombatOverlaysComponent } from './ui/overlays/CombatOverlays';
import type { OnlineLobby as OnlineLobbyComponent } from './ui/overlays/OnlineLobby';
import { WeaponSelectOverlay } from './ui/overlays/WeaponSelectOverlay';
import './ui/styles/arcade.css';
import './ui/styles/touch.css';
import './ui/styles/online.css';
import { roomEndpoint } from './platform/onlineRoom';

export const LAZY_CHIP_DELAY_MS = 350;
export const LAZY_STALL_TIMEOUT_MS = 5_000;

export type CombatFrameLoader = () => Promise<{ default: ComponentType<ComponentProps<typeof CombatFrameComponent>> }>;
export type CombatOverlaysLoader = () => Promise<{ default: ComponentType<ComponentProps<typeof CombatOverlaysComponent>> }>;
export type OnlineLobbyLoader = () => Promise<{ default: ComponentType<ComponentProps<typeof OnlineLobbyComponent>> }>;

export interface AppProps {
  readonly createController?: () => GameController;
  readonly loadCombatFrame?: CombatFrameLoader;
  readonly loadCombatOverlays?: CombatOverlaysLoader;
  readonly loadOnlineLobby?: OnlineLobbyLoader;
  readonly reload?: () => void;
  readonly chipDelayMs?: number;
  readonly stallTimeoutMs?: number;
}

const defaultLoadCombatFrame: CombatFrameLoader = () =>
  import('./ui/hud/CombatFrame').then((m) => ({ default: m.CombatFrame }));
const defaultLoadCombatOverlays: CombatOverlaysLoader = () =>
  import('./ui/overlays/CombatOverlays').then((m) => ({ default: m.CombatOverlays }));
const defaultLoadOnlineLobby: OnlineLobbyLoader = () =>
  import('./ui/overlays/OnlineLobby').then((m) => ({ default: m.OnlineLobby }));
const defaultReload = (): void => {
  window.location.reload();
};

interface LazyChunkBoundaryProps {
  readonly onError: (error: Error) => void;
  readonly children: ReactNode;
}

class LazyChunkBoundary extends Component<LazyChunkBoundaryProps, { readonly hasError: boolean }> {
  override state = { hasError: false };

  static getDerivedStateFromError(): { readonly hasError: boolean } {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, _info: ErrorInfo): void {
    this.props.onError(error instanceof Error ? error : new Error(String(error)));
  }

  override render(): ReactNode {
    return this.state.hasError ? null : this.props.children;
  }
}

function MountedSignal({ onMounted }: { readonly onMounted: (mounted: boolean) => void }) {
  useEffect(() => {
    onMounted(true);
    return () => onMounted(false);
  }, [onMounted]);
  return null;
}

function CombatMountEffect({
  controller,
  canvasHostRef,
  onMounted,
}: {
  readonly controller: GameController;
  readonly canvasHostRef: RefObject<HTMLDivElement | null>;
  readonly onMounted: (mounted: boolean) => void;
}) {
  useEffect(() => {
    onMounted(true);
    controller.mountCanvas(canvasHostRef.current);
    return () => {
      onMounted(false);
      controller.mountCanvas(null);
    };
  }, [controller, canvasHostRef, onMounted]);
  return null;
}

function LazyRecoveryCard({
  kicker,
  title,
  detail,
  retrying = false,
  onRetry,
  onReturn,
  onReload,
}: {
  readonly kicker: string;
  readonly title: string;
  readonly detail: string;
  readonly retrying?: boolean;
  readonly onRetry: () => void;
  readonly onReturn: () => void;
  readonly onReload: () => void;
}) {
  return (
    <div
      className="fs-modal fs-modal-fixed"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="lazy-recovery-title"
      data-testid="lazy-recovery-overlay"
    >
      <div className="fs-modal-card fs-deck-card is-narrow">
        <header className="fs-modal-head">
          <span className="fs-kicker">{kicker}</span>
          <h2 id="lazy-recovery-title" className="fs-modal-title tone-amber">
            {title}
          </h2>
        </header>

        <div className="fs-banner tone-amber" role="status" data-testid="lazy-recovery-detail">
          {detail}
        </div>

        <p className="fs-modal-note">
          RETRY LOADING THE MODULE, RETURN TO THE FLIGHT DECK, OR RELOAD IF A NEWER VERSION WAS DEPLOYED.
        </p>

        <div className="fs-menu">
          <button
            type="button"
            className="fs-btn fs-btn-wide fs-btn-cta"
            data-testid="lazy-recovery-retry"
            disabled={retrying}
            onClick={onRetry}
          >
            {retrying ? 'RETRYING...' : 'RETRY'}
          </button>
          <button
            type="button"
            className="fs-btn fs-btn-wide"
            data-testid="lazy-recovery-reload"
            onClick={onReload}
          >
            RELOAD
          </button>
          <button
            type="button"
            className="fs-btn fs-btn-wide fs-btn-danger"
            data-testid="lazy-recovery-return"
            onClick={onReturn}
          >
            RETURN TO FLIGHT DECK
          </button>
        </div>
      </div>
    </div>
  );
}

export function App({
  createController,
  loadCombatFrame = defaultLoadCombatFrame,
  loadCombatOverlays = defaultLoadCombatOverlays,
  loadOnlineLobby = defaultLoadOnlineLobby,
  reload = defaultReload,
  chipDelayMs = LAZY_CHIP_DELAY_MS,
  stallTimeoutMs = LAZY_STALL_TIMEOUT_MS,
}: AppProps) {
  const [invite] = useState(() => new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '');
  const [lobby, setLobby] = useState(!!invite);
  const [controller] = useState(() => (createController ? createController() : new GameController()));
  const snapshot = useSyncExternalStore(
    controller.hudStore.subscribe,
    controller.hudStore.getSnapshot,
    controller.hudStore.getSnapshot,
  );
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const inCombat = snapshot.screen === 'combat';
  const inLobby = !inCombat && (lobby || Boolean(snapshot.online));
  const settings = snapshot.profileV4.settings;

  // Resettable lazy attempts so Retry creates fresh lazy() instances instead of rethrowing cached rejections.
  const [combatAttempt, setCombatAttempt] = useState(0);
  const [combatError, setCombatError] = useState<Error | null>(null);
  const [combatMounted, setCombatMounted] = useState(false);
  const [overlaysMounted, setOverlaysMounted] = useState(false);
  const [combatChipVisible, setCombatChipVisible] = useState(false);
  const [combatStalled, setCombatStalled] = useState(false);

  const [lobbyAttempt, setLobbyAttempt] = useState(0);
  const [lobbyError, setLobbyError] = useState<Error | null>(null);
  const [lobbyMounted, setLobbyMounted] = useState(false);
  const [lobbyChipVisible, setLobbyChipVisible] = useState(false);
  const [lobbyStalled, setLobbyStalled] = useState(false);

  const CombatFrame = useMemo(() => lazy(loadCombatFrame), [loadCombatFrame, combatAttempt]);
  const CombatOverlays = useMemo(() => lazy(loadCombatOverlays), [loadCombatOverlays, combatAttempt]);
  const OnlineLobby = useMemo(() => lazy(loadOnlineLobby), [loadOnlineLobby, lobbyAttempt]);

  useEffect(() => {
    controller.init().catch((err: unknown) => {
      // The controller already opened the Flight Deck and published a warning.
      console.error('[App] Startup failed:', err);
    });
    return () => controller.dispose();
  }, [controller]);

  useEffect(() => {
    if (inCombat) setLobby(false);
  }, [inCombat]);

  // Reset combat lazy state when leaving combat.
  useEffect(() => {
    if (inCombat) return;
    setCombatError(null);
    setCombatStalled(false);
    setCombatChipVisible(false);
    setCombatMounted(false);
    setOverlaysMounted(false);
  }, [inCombat]);

  // Reset lobby lazy state when leaving lobby.
  useEffect(() => {
    if (inLobby) return;
    setLobbyError(null);
    setLobbyStalled(false);
    setLobbyChipVisible(false);
    setLobbyMounted(false);
  }, [inLobby]);

  // Delayed loading chip + stall recovery timer for Combat chunks (rendered outside <Suspense>).
  useEffect(() => {
    if (!inCombat || (combatMounted && overlaysMounted) || combatError !== null) {
      setCombatChipVisible(false);
      setCombatStalled(false);
      return;
    }
    setCombatChipVisible(false);
    setCombatStalled(false);
    const chipTimer = setTimeout(() => setCombatChipVisible(true), chipDelayMs);
    const stallTimer = setTimeout(() => setCombatStalled(true), stallTimeoutMs);
    return () => {
      clearTimeout(chipTimer);
      clearTimeout(stallTimer);
    };
  }, [inCombat, combatMounted, overlaysMounted, combatError, combatAttempt, chipDelayMs, stallTimeoutMs]);

  // Delayed loading chip + stall recovery timer for OnlineLobby chunk (rendered outside <Suspense>).
  useEffect(() => {
    if (!inLobby || lobbyMounted || lobbyError !== null) {
      setLobbyChipVisible(false);
      setLobbyStalled(false);
      return;
    }
    setLobbyChipVisible(false);
    setLobbyStalled(false);
    const chipTimer = setTimeout(() => setLobbyChipVisible(true), chipDelayMs);
    const stallTimer = setTimeout(() => setLobbyStalled(true), stallTimeoutMs);
    return () => {
      clearTimeout(chipTimer);
      clearTimeout(stallTimer);
    };
  }, [inLobby, lobbyMounted, lobbyError, lobbyAttempt, chipDelayMs, stallTimeoutMs]);

  const handleCombatError = useCallback((err: Error) => {
    setCombatError(err);
  }, []);

  const handleLobbyError = useCallback((err: Error) => {
    setLobbyError(err);
  }, []);

  const handleRetryCombat = useCallback(() => {
    const err = controller.hudStore.getSnapshot().sectorLoadError;
    if (err?.retrying && combatError === null && !combatStalled) return;
    setCombatError(null);
    setCombatStalled(false);
    setCombatChipVisible(false);
    setCombatMounted(false);
    setOverlaysMounted(false);
    setCombatAttempt((n) => n + 1);
    // Also needed without an error: it restarts the canvas deadline the failed attempt left running.
    controller.actions.retrySectorLoad();
  }, [controller, combatError, combatStalled]);

  const handleReturnFromCombat = useCallback(() => {
    setCombatError(null);
    setCombatStalled(false);
    setCombatChipVisible(false);
    setCombatMounted(false);
    setOverlaysMounted(false);
    setCombatAttempt((n) => n + 1);
    controller.leaveFailedLoad();
  }, [controller]);

  const handleRetryLobby = useCallback(() => {
    setLobbyError(null);
    setLobbyStalled(false);
    setLobbyChipVisible(false);
    setLobbyMounted(false);
    setLobbyAttempt((n) => n + 1);
  }, []);

  const handleReturnFromLobby = useCallback(() => {
    setLobbyError(null);
    setLobbyStalled(false);
    setLobbyChipVisible(false);
    setLobbyMounted(false);
    setLobbyAttempt((n) => n + 1);
    controller.closeRoom();
    setLobby(false);
  }, [controller]);

  const combatReady = combatMounted && overlaysMounted && combatError === null;
  const combatRetrying =
    Boolean(snapshot.sectorLoadError?.retrying) && combatError === null && !combatStalled;
  const showCombatRecovery =
    inCombat && !combatReady && (combatError !== null || combatStalled || snapshot.sectorLoadError !== null);
  const showCombatChip = inCombat && !combatReady && !showCombatRecovery && combatChipVisible;

  const lobbyReady = lobbyMounted && lobbyError === null;
  const showLobbyRecovery = inLobby && !lobbyReady && (lobbyError !== null || lobbyStalled);
  const showLobbyChip = inLobby && !lobbyMounted && !showLobbyRecovery && lobbyChipVisible;

  // v0.7: two screens only — the Flight Deck (`title`) and `combat`.
  let body: ReactNode;
  if (inCombat) {
    body = (
      <>
        <LazyChunkBoundary key={`combat-${combatAttempt}`} onError={handleCombatError}>
          <Suspense fallback={null}>
            <CombatFrame snapshot={snapshot} actions={controller.actions} canvasMountRef={canvasHostRef}>
              <MountedSignal onMounted={setCombatMounted} />
              <LazyChunkBoundary key={`overlays-${combatAttempt}`} onError={handleCombatError}>
                <Suspense fallback={null}>
                  <CombatOverlays
                    snapshot={snapshot}
                    actions={controller.actions}
                    onLeaveFailedLoad={controller.actions.leaveFailedLoad}
                    hasSteppedCombat={snapshot.hasSteppedCombat}
                  />
                  <CombatMountEffect controller={controller} canvasHostRef={canvasHostRef} onMounted={setOverlaysMounted} />
                </Suspense>
              </LazyChunkBoundary>
            </CombatFrame>
          </Suspense>
        </LazyChunkBoundary>
        {showCombatChip && (
          <div className="fs-loading-chip" role="status" aria-live="polite" data-testid="lazy-loading-chip">
            LOADING COMBAT...
          </div>
        )}
        {showCombatRecovery && (
          <LazyRecoveryCard
            kicker={`COMBAT LOAD ERROR · ${snapshot.sectorName.toUpperCase()}`}
            title={combatRetrying ? 'RETRYING COMBAT INTERFACE...' : 'COMBAT INTERFACE UNAVAILABLE'}
            detail={
              combatRetrying
                ? 'Retrying combat interface load...'
                : combatError?.message ||
                  snapshot.sectorLoadError?.message ||
                  'Combat interface took too long to load.'
            }
            retrying={combatRetrying}
            onRetry={handleRetryCombat}
            onReturn={handleReturnFromCombat}
            onReload={reload}
          />
        )}
      </>
    );
  } else if (inLobby) {
    body = (
      <>
        <LazyChunkBoundary key={`lobby-${lobbyAttempt}`} onError={handleLobbyError}>
          <Suspense fallback={null}>
            <OnlineLobby
              snapshot={snapshot}
              invite={invite}
              available={!!roomEndpoint()}
              connect={(code, campaign) => controller.connectRoom(code, campaign)}
              ready={(weapon) => controller.readyRoom(weapon)}
              back={handleReturnFromLobby}
            />
            <MountedSignal onMounted={setLobbyMounted} />
          </Suspense>
        </LazyChunkBoundary>
        {showLobbyChip && (
          <div className="fs-loading-chip" role="status" aria-live="polite" data-testid="lazy-loading-chip">
            LOADING LOBBY...
          </div>
        )}
        {showLobbyRecovery && (
          <LazyRecoveryCard
            kicker="ONLINE CO-OP"
            title="ONLINE LOBBY UNAVAILABLE"
            detail={lobbyError?.message || 'Online lobby took too long to load.'}
            onRetry={handleRetryLobby}
            onReturn={handleReturnFromLobby}
            onReload={reload}
          />
        )}
      </>
    );
  } else {
    body = (
      <WeaponSelectOverlay
        snapshot={snapshot}
        actions={controller.actions}
        openOnline={() => setLobby(true)}
        storageReady={snapshot.storageReady === true}
      />
    );
  }

  return (
    <div
      className="fs-root fs-app-shell"
      data-reduced-flash={settings.reducedFlash ? 'on' : 'off'}
      data-cvd={settings.colorBlindMode}
    >
      {body}
    </div>
  );
}
