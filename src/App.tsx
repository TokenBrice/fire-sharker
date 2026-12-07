import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { GameController } from './app/gameController';
import { CombatFrame } from './ui/hud/CombatFrame';
import { CombatOverlays } from './ui/overlays/CombatOverlays';
import { HangarScreen } from './ui/hangar/HangarScreen';
import { WeaponSelectOverlay } from './ui/overlays/WeaponSelectOverlay';
import './ui/styles/arcade.css';

export function App() {
  const [controller] = useState(() => new GameController());
  const snapshot = useSyncExternalStore(
    controller.hudStore.subscribe,
    controller.hudStore.getSnapshot,
    controller.hudStore.getSnapshot,
  );
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const inCombat = snapshot.screen === 'combat';
  const settings = snapshot.saveV3.settings;

  useEffect(() => {
    void controller.init();
    return () => controller.dispose();
  }, [controller]);

  useEffect(() => {
    if (!inCombat) return;
    controller.mountCanvas(canvasHostRef.current);
    return () => controller.mountCanvas(null);
  }, [controller, inCombat]);

  let body: ReactNode;
  if (inCombat) {
    body = (
      <CombatFrame snapshot={snapshot} actions={controller.actions} canvasMountRef={canvasHostRef}>
        <CombatOverlays snapshot={snapshot} actions={controller.actions} />
      </CombatFrame>
    );
  } else if (snapshot.screen === 'hangar') {
    body = <HangarScreen snapshot={snapshot} actions={controller.actions} />;
  } else {
    body = <WeaponSelectOverlay snapshot={snapshot} actions={controller.actions} />;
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
