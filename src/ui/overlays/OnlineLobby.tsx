import { useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import type { HudSnapshot } from '@app/hudStore';
import { WEAPON_PLANES, WEAPON_PLANE_ORDER } from '@content/weaponPlanes';
import type { WeaponId } from '@content/types';

type Props = {
  snapshot: HudSnapshot;
  invite: string;
  available: boolean;
  connect(code: string, campaign: 'core' | 'classic'): void;
  ready(weapon: WeaponId): void;
  back(): void;
};

function Invitation({ code }: { code: string }) {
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
          <summary>Show QR code</summary>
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
  const localReady = room?.ready[room.pilot];
  const join = () => {
    const valid = /^[0-9A-F]{8}$/.test(code.trim());
    setValidCode(valid);
    if (valid) connect(code.trim(), campaign);
  };
  return (
    <main className="fs-room-screen">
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
                <select value={campaign} onChange={(e) => setCampaign(e.target.value as typeof campaign)}>
                  <option value="core">Core</option>
                  <option value="classic">Classic</option>
                </select>
              </label>
              <button className="fs-btn-cta" onClick={() => connect('', campaign)}>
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
              <button type="submit">Join room</button>
              {!validCode && <span role="alert">Enter the eight-character room code.</span>}
            </form>
          </>
        )}
        {room?.status === 'lobby' && (
          <>
            {room.pilot === 0 && <Invitation code={room.code} />}
            <section>
              <h2>{room.campaign === 'core' ? 'Core' : 'Classic'} campaign</h2>
              <label>
                Pilot {room.pilot + 1} aircraft{' '}
                <select value={weapon} disabled={!!localReady} onChange={(e) => setWeapon(e.target.value as WeaponId)}>
                  {WEAPON_PLANE_ORDER.map((id) => (
                    <option key={id} value={id}>
                      {WEAPON_PLANES[id].displayName}
                    </option>
                  ))}
                </select>
              </label>
              <button className="fs-btn-cta" disabled={!!localReady} onClick={() => ready(weapon)}>
                {localReady ? 'Ready · waiting' : 'Ready to fly'}
              </button>
              {room.ready[1 - room.pilot] && <p>Wingmate ready.</p>}
            </section>
          </>
        )}
        <button onClick={back}>{room && room.status !== 'ended' ? 'Leave room' : 'Back to Flight Deck'}</button>
      </article>
    </main>
  );
}
