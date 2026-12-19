// Fire Sharker v0.7 — amber 2P input-source warning (Flight Deck and Pause).
import type { CoopInputBannerState } from '@app/hudStore';
import { STRINGS_EN } from '@content/strings.en';
import type { ReactNode } from 'react';
import { Icon } from '../kit';

export function coopWarningText(status: CoopInputBannerState): string | null {
  switch (status.reason) {
    case 'ok':
      return null;
    case 'shared_keyboard_unsupported':
      return STRINGS_EN.warnings.sharedKeyboard2P;
    case 'missing_p2_source':
      if (status.p1Source === 'none') {
        return status.p2Source === null ? 'P1 AND P2 DISCONNECTED · RECONNECT BOTH GAMEPADS.' : 'P1 DISCONNECTED · RECONNECT PLAYER 1 GAMEPAD.';
      }
      return 'P2 INPUT MISSING · CONNECT A GAMEPAD FOR PLAYER 2.';
  }
}

/** Local 2P cannot launch / resume until two distinct input sources are assigned. */
export function isCoopInputBlocked(mode: 'solo' | 'coop', status: CoopInputBannerState): boolean {
  return mode === 'coop' && !status.valid;
}

export function CoopInputWarning({ status, children }: { readonly status: CoopInputBannerState; readonly children?: ReactNode }) {
  const text = status.valid ? null : coopWarningText(status);
  if (text === null) return null;
  return (
    <div className="fs-banner tone-amber fs-coop-warning" role="alert" data-testid="coop-warning">
      <strong>
        <Icon name="warning" size={13} /> 2P INPUT
      </strong>
      <span>{text}</span>
      <span className="fs-coop-sources">
        1P: {status.p1Source.toUpperCase()} · 2P: {(status.p2Source ?? 'NONE').toUpperCase()}
      </span>
      {children}
    </div>
  );
}
