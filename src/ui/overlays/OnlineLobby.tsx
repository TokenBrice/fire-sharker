import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import type { HudSnapshot } from '@app/hudStore';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import type { WeaponId } from '@content/types';
import { useClickOnConfirm } from '../kit';
import { useFocusNav, type FocusNavItemProps } from '../nav/useFocusNav';

type Props = {
  snapshot: HudSnapshot;
  invite: string;
  available: boolean;
  connect(code: string, campaign: 'core' | 'classic'): void;
  ready(weapon: WeaponId): void;
  back(): void;
};

const controls = ['campaign', 'create', 'code', 'join', 'copy', 'qr', 'aircraft', 'ready', 'back'] as const;
type Control = (typeof controls)[number];
type Item = (control: Control, disabled?: boolean) => FocusNavItemProps;

function Invitation({ code, item }: { code: string; item: Item }) {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set('room', code);
  const link = url.href;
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
      <input aria-label="Invite link" readOnly value={link} onFocus={(e) => e.target.select()} />
      <div className="fs-room-row">
        <button
          {...item('copy')}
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
  const initial = controls.indexOf(available ? (invite ? 'join' : 'create') : 'back');
  const { getItemProps, setFocusedIndex } = useFocusNav({
    itemCount: controls.length,
    initialIndex: initial,
    onConfirm,
    onCancel: back,
    onAdjust(index, dir) {
      if (controls[index] === 'campaign') setCampaign(campaign === 'core' ? 'classic' : 'core');
      else if (controls[index] === 'aircraft' && !localReady) {
        const order = WEAPON_PLANE_ORDER;
        setWeapon(order[(order.indexOf(weapon) + dir + order.length) % order.length]!);
      } else return false;
      return true;
    },
  });
  // Keep native Tab order and text editing alongside Flight Deck pad navigation.
  const item: Item = (control, disabled = false) => ({
    ...getItemProps(controls.indexOf(control), { disabled }),
    tabIndex: disabled ? -1 : 0,
    // Moving a pointer past this form must not steal focus while typing a code.
    onPointerMove: () => {},
  });
  useEffect(() => {
    if (room?.status !== 'lobby') setPending(false);
    if (room?.status === 'lobby') setFocusedIndex(controls.indexOf('ready'));
    else if (room?.status === 'ended') setFocusedIndex(initial);
  }, [room?.status, initial, setFocusedIndex]);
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
        {(!room || room.status === 'ended') && available && (
          <>
            <section>
              <label>
                Campaign{' '}
                <select {...item('campaign')} value={campaign} onChange={(e) => setCampaign(e.target.value as typeof campaign)}>
                  <option value="core">Core</option>
                  <option value="classic">Classic</option>
                </select>
              </label>
              <button {...item('create')} className="fs-btn-cta" onClick={() => connect('', campaign)}>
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
        {room?.status === 'lobby' && (
          <>
            {room.pilot === 0 && <Invitation code={room.code} item={item} />}
            <section>
              <h2>{room.campaign === 'core' ? 'Core' : 'Classic'} campaign</h2>
              <label>
                Pilot {room.pilot + 1} aircraft{' '}
                <select
                  {...item('aircraft', localReady)}
                  value={weapon}
                  disabled={localReady}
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
                className="fs-btn-cta"
                disabled={localReady}
                onClick={(event) => {
                  event.currentTarget.disabled = true;
                  setPending(true);
                  ready(weapon);
                }}
              >
                {localReady ? 'Ready · waiting' : 'Ready to fly'}
              </button>
              {room.ready[1 - room.pilot] && <p>Wingmate ready.</p>}
            </section>
          </>
        )}
        <button {...item('back')} onClick={back}>{room && room.status !== 'ended' ? 'Leave room' : 'Back to Flight Deck'}</button>
      </article>
    </main>
  );
}
