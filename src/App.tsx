import { Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { GameController } from './app/gameController';
import { WeaponSelectOverlay } from './ui/overlays/WeaponSelectOverlay';
import './ui/styles/arcade.css';
import './ui/styles/touch.css';
import './ui/styles/online.css';
import { roomEndpoint } from './platform/onlineRoom';

const loadCombatFrame = () => import('./ui/hud/CombatFrame').then((m) => ({ default: m.CombatFrame }));
const loadCombatOverlays = () => import('./ui/overlays/CombatOverlays').then((m) => ({ default: m.CombatOverlays }));
const loadOnlineLobby = () => import('./ui/overlays/OnlineLobby').then((m) => ({ default: m.OnlineLobby }));

const CombatFrame = lazy(loadCombatFrame);
const CombatOverlays = lazy(loadCombatOverlays);
const OnlineLobby = lazy(loadOnlineLobby);

function CombatMountEffect({
  controller,
  canvasHostRef,
}: {
  readonly controller: GameController;
  readonly canvasHostRef: RefObject<HTMLDivElement | null>;
}) {
  useEffect(() => {
    controller.mountCanvas(canvasHostRef.current);
    return () => controller.mountCanvas(null);
  }, [controller, canvasHostRef]);
  return null;
}

export function App() {
  const [invite] = useState(() => new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '');
  const [lobby, setLobby] = useState(!!invite);
  const [controller] = useState(() => new GameController());
  const snapshot = useSyncExternalStore(
    controller.hudStore.subscribe,
    controller.hudStore.getSnapshot,
    controller.hudStore.getSnapshot,
  );
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const inCombat = snapshot.screen === 'combat';
  const settings = snapshot.profileV4.settings;

  useEffect(() => {
    void controller.init();
    return () => controller.dispose();
  }, [controller]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefetch = (): void => {
      void loadCombatFrame().catch(() => undefined);
      void loadCombatOverlays().catch(() => undefined);
    };
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const handle = win.requestIdleCallback(prefetch, { timeout: 1_200 });
      return () => win.cancelIdleCallback?.(handle);
    }
    const timer = setTimeout(prefetch, 800);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (inCombat) setLobby(false);
  }, [inCombat]);

  // v0.7: two screens only — the Flight Deck (`title`) and `combat`.
  let body: ReactNode;
  if (inCombat) {
    body = (
      <Suspense fallback={null}>
        <CombatFrame snapshot={snapshot} actions={controller.actions} canvasMountRef={canvasHostRef}>
          <CombatMountEffect controller={controller} canvasHostRef={canvasHostRef} />
          <Suspense fallback={null}>
            <CombatOverlays snapshot={snapshot} actions={controller.actions} />
          </Suspense>
        </CombatFrame>
      </Suspense>
    );
  } else if (lobby || snapshot.online) {
    body = (
      <Suspense fallback={null}>
        <OnlineLobby
          snapshot={snapshot}
          invite={invite}
          available={!!roomEndpoint()}
          connect={(code, campaign) => controller.connectRoom(code, campaign)}
          ready={(weapon) => controller.readyRoom(weapon)}
          back={() => {
            controller.closeRoom();
            setLobby(false);
          }}
        />
      </Suspense>
    );
  } else {
    body = <WeaponSelectOverlay snapshot={snapshot} actions={controller.actions} openOnline={() => setLobby(true)} />;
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
