import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import qrcode from 'qrcode-generator';
import type { HudSnapshot } from '@app/hudStore';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import type { WeaponId } from '@content/types';
import { useClickOnConfirm } from '../kit';
import { useFocusNav, useModalFocusTrap, type FocusNavItemProps } from '../nav/useFocusNav';
import '../styles/online.css';

type Props = {
  snapshot: HudSnapshot;
  invite: string;
  available: boolean;
  connect(code: string, campaign: 'core' | 'classic'): void;
  ready(weapon: WeaponId): void;
  back(): void;
};

type Control = 'campaign' | 'create' | 'code' | 'join' | 'copy' | 'qr' | 'aircraft' | 'ready' | 'back' | 'stay' | 'leave';
type Item = (control: Control, disabled?: boolean) => FocusNavItemProps;

/** Invite link for `code` on this page. Sandboxed and file pages have an opaque origin, so `href` is the base. */
export function roomInviteUrl(code: string, href: string): string {
  const url = new URL(href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  return url.href;
}

function Invitation({
  code,
  item,
  onFieldKeyDown,
}: {
  code: string;
  item: Item;
  onFieldKeyDown: (e: ReactKeyboardEvent<HTMLElement>, nextControl: Control) => void;
}) {
  const link = roomInviteUrl(code, location.href);
  const image = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    return qr.createDataURL(4);
  }, [link]);
  const [feedback, setFeedback] = useState('');
  return (
    <section aria-label="Invite your wingmate">
      <h3>Invite your wingmate</h3>
      <p>
        Room <strong>{code}</strong>
      </p>
      <input
        aria-label="Invite link"
        readOnly
        value={link}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => onFieldKeyDown(e, 'copy')}
      />
      <div className="fs-room-row">
        <button
          {...item('copy')}
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setFeedback('Link copied.');
            } catch {
              setFeedback('Select the link above to copy it.');
            }
          }}
        >
          Copy link
        </button>
        <details>
          <summary {...item('qr')}>Show QR code</summary>
          <img src={image} alt="Scan to join this room" />
        </details>
      </div>
      <span role="status">{feedback}</span>
    </section>
  );
}

export function OnlineLobby({ snapshot, invite, available, connect, ready, back }: Props) {
  const room = snapshot.online;
  const [code, setCode] = useState(invite);
  const [campaign, setCampaign] = useState(snapshot.campaignMode);
  const [weapon, setWeapon] = useState(snapshot.profileV4.lastP1Weapon);
  const [validCode, setValidCode] = useState(true);
  const [pending, setPending] = useState(false);
  const localReady = pending || !!room?.ready[room.pilot];
  const { containerRef, onConfirm } = useClickOnConfirm();

  const showJoinCreate = (!room || room.status === 'ended') && available;
  const showLobby = room?.status === 'lobby';
  const connected = showLobby && room.connected[1 - room.pilot];
  const [leaveCode, setLeaveCode] = useState<string | null>(null);
  const confirming = connected && leaveCode === room.code;
  useModalFocusTrap(containerRef, confirming);
  const requestLeave = () => connected ? setLeaveCode(room.code) : back();
  const showInvite = showLobby && room.pilot === 0;
  const mountedControls = useMemo<readonly Control[]>(() => {
    if (confirming) return ['stay', 'leave'];
    const list: Control[] = [];
    if (showJoinCreate) list.push('campaign', 'create', 'code', 'join');
    if (showInvite) list.push('copy', 'qr');
    if (showLobby) list.push('aircraft', 'ready');
    list.push('back');
    return list;
  }, [confirming, showJoinCreate, showInvite, showLobby]);

  const indexOf = (control: Control): number => mountedControls.indexOf(control);
  const initialControl: Control = showJoinCreate ? (invite ? 'join' : 'create') : showLobby && !localReady ? 'ready' : 'back';
  const initial = Math.max(0, indexOf(initialControl));

  const { getItemProps, setFocusedIndex } = useFocusNav({
    itemCount: mountedControls.length,
    initialIndex: initial,
    onConfirm,
    onCancel: confirming ? () => setLeaveCode(null) : requestLeave,
    onAdjust(index, dir) {
      const control = mountedControls[index];
      if (control === 'campaign') setCampaign(campaign === 'core' ? 'classic' : 'core');
      else if (control === 'aircraft' && !localReady) {
        const order = WEAPON_PLANE_ORDER;
        setWeapon(order[(order.indexOf(weapon) + dir + order.length) % order.length]!);
      } else return false;
      return true;
    },
  });
  // Keep native Tab order and text editing alongside Flight Deck pad navigation.
  const item: Item = (control, disabled = false) => ({
    ...getItemProps(Math.max(0, indexOf(control)), { disabled }),
    tabIndex: disabled ? -1 : 0,
    // Moving a pointer past this form must not steal focus while typing a code.
    onPointerMove: () => {},
  });

  const exitFieldTo = (targetIdx: number, field: HTMLElement): void => {
    if (targetIdx >= 0) {
      setFocusedIndex(targetIdx);
      const targetEl = containerRef.current?.querySelector<HTMLElement>(`[data-nav-index="${targetIdx}"]`);
      if (targetEl && document.activeElement !== targetEl) {
        targetEl.focus({ preventScroll: true });
      }
      if (document.activeElement === field) {
        field.blur();
      }
    } else {
      field.blur();
    }
  };

  const onFieldKeyDown = (e: ReactKeyboardEvent<HTMLElement>, nextControl: Control): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      exitFieldTo(indexOf('back'), e.currentTarget);
    } else if (e.key === 'ArrowDown' && e.currentTarget.tagName === 'INPUT') {
      e.preventDefault();
      e.stopPropagation();
      const nextIdx = indexOf(nextControl);
      const backIdx = indexOf('back');
      exitFieldTo(nextIdx >= 0 ? nextIdx : backIdx, e.currentTarget);
    }
  };

  // A new room starts unready, even when it replaces the last one without leaving the lobby.
  useEffect(() => setPending(false), [room?.code]);

  useEffect(() => {
    if (confirming) {
      setFocusedIndex(indexOf('stay'));
      return;
    }
    if (room?.status !== 'lobby') setPending(false);
    const backIdx = indexOf('back');
    if (leaveCode !== null) {
      // The wingmate disconnected or the room changed while the dialog was open.
      setLeaveCode(null);
      setFocusedIndex(backIdx);
    } else if (room?.status === 'connecting' || (room?.status === 'lobby' && localReady)) {
      if (backIdx >= 0) setFocusedIndex(backIdx);
    } else if (room?.status === 'lobby') {
      const readyIdx = indexOf('ready');
      if (readyIdx >= 0) setFocusedIndex(readyIdx);
    } else if (room?.status === 'ended') {
      setFocusedIndex(initial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on room state & mounted layout
  }, [confirming, room?.status, localReady, initial, mountedControls, setFocusedIndex]);

  if (confirming) {
    return (
      <main className="fs-room-screen" ref={containerRef}>
        <article className="fs-room-card fs-deck-card" role="alertdialog" aria-modal="true" aria-labelledby="leave-room-title">
          <h1 id="leave-room-title">Leave room?</h1>
          <p>Your wingmate is connected. Leaving will end the room for both pilots.</p>
          <button {...item('stay')} type="button" onClick={() => setLeaveCode(null)}>Stay in room</button>
          <button {...item('leave')} type="button" onClick={back}>Leave room</button>
        </article>
      </main>
    );
  }

  const join = () => {
    const valid = /^[0-9A-F]{8}$/.test(code.trim());
    setValidCode(valid);
    if (valid) connect(code.trim(), campaign);
  };
  return (
    <main className="fs-room-screen" ref={containerRef}>
      <article className="fs-room-card fs-deck-card">
        <h1>Play with a friend</h1>
        <p role="status">
          {room?.message ||
            (room ? 'Wingmate connected.' : 'Two pilots, one campaign. Each pilot flies on their own device.')}
        </p>
        {!available && <p role="alert">Online rooms are unavailable on this host.</p>}
        {showJoinCreate && (
          <>
            <section>
              <label>
                Campaign{' '}
                <select
                  {...item('campaign')}
                  value={campaign}
                  onChange={(e) => setCampaign(e.target.value as typeof campaign)}
                  onKeyDown={(e) => onFieldKeyDown(e, 'create')}
                >
                  <option value="core">Core</option>
                  <option value="classic">Classic</option>
                </select>
              </label>
              <button {...item('create')} type="button" className="fs-btn-cta" onClick={() => connect('', campaign)}>
                Create room
              </button>
            </section>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                join();
              }}
            >
              <label>
                Room code{' '}
                <input
                  {...item('code')}
                  value={code}
                  maxLength={8}
                  autoCapitalize="characters"
                  spellCheck={false}
                  onKeyDown={(e) => onFieldKeyDown(e, 'join')}
                  onChange={(e) => {
                    setCode(e.target.value.toUpperCase());
                    setValidCode(true);
                  }}
                />
              </label>
              <button {...item('join')} type="submit">Join room</button>
              {!validCode && <span role="alert">Enter the eight-character room code.</span>}
            </form>
          </>
        )}
        {showLobby && (
          <>
            {showInvite && <Invitation code={room.code} item={item} onFieldKeyDown={onFieldKeyDown} />}
            <section>
              <h2>{room.campaign === 'core' ? 'Core' : 'Classic'} campaign</h2>
              <label>
                Pilot {room.pilot + 1} aircraft{' '}
                <select
                  {...item('aircraft', localReady)}
                  value={weapon}
                  disabled={localReady}
                  onKeyDown={(e) => onFieldKeyDown(e, localReady ? 'back' : 'ready')}
                  onChange={(e) => setWeapon(e.target.value as WeaponId)}
                >
                  {WEAPON_PLANE_ORDER.map((id) => (
                    <option key={id} value={id}>
                      {WEAPON_PLANES[id].displayName}
                    </option>
                  ))}
                </select>
              </label>
              <button
                {...item('ready', localReady)}
                type="button"
                className="fs-btn-cta"
                disabled={localReady}
                onClick={() => {
                  if (localReady) return;
                  flushSync(() => setPending(true));
                  ready(weapon);
                }}
              >
                {localReady ? 'Ready · waiting' : 'Ready to fly'}
              </button>
              {room.ready[1 - room.pilot] && <p>Wingmate ready.</p>}
            </section>
          </>
        )}
        <button {...item('back')} type="button" onClick={requestLeave}>{room && room.status !== 'ended' ? 'Leave room' : 'Back to Flight Deck'}</button>
      </article>
    </main>
  );
}
