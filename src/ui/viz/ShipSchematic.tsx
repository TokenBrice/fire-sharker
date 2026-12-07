// Fire Sharker v0.2 — crisp inline-SVG top-down tactical blueprint of an Airframe with 6 hardpoint
// socket nodes (PRIMARY · SECONDARY · SHIELD CORE · WINGMAN · ORDNANCE · AVIONICS) and leader lines.
//
// Pure presentation: sockets are pointer-clickable (`onSocket`) but sit outside spatial nav
// (tabIndex −1); the Hangar Command Deck can overlay its own nav buttons using
// `schematicSocketAnchor()` percentages.
import type { AirframeId } from '@content/types';
import { AIRFRAME_HULLS, type AirframeHullSpec, type HullPoint, type HullSocketId } from '@content/airframeHulls';
import { STRINGS_EN } from '@content/strings.en';
import { cx } from '../kit';

export type SocketId = HullSocketId;

export const SCHEMATIC_SOCKET_ORDER: readonly SocketId[] = ['primary', 'secondary'];

export const SOCKET_LABEL: Readonly<Record<SocketId, string>> = {
  primary: 'PRIMARY',
  secondary: 'SECONDARY',
  shield_core: 'SHIELD CORE',
  wingman: 'WINGMAN',
  ordnance: 'ORDNANCE',
  avionics: 'AVIONICS',
};

export type SocketTone = 'cyan' | 'amber' | 'emerald' | 'lime' | 'cobalt' | 'crimson' | 'violet';

export interface SocketState {
  readonly filled: boolean;
  /** Short item name shown under the socket label. */
  readonly label?: string;
  readonly tone?: SocketTone;
  readonly locked?: boolean;
}

export interface ShipSchematicProps {
  readonly airframeId: AirframeId;
  readonly sockets?: Partial<Record<SocketId, SocketState>>;
  readonly activeSocket?: SocketId | null;
  readonly onSocket?: (id: SocketId) => void;
  /** Hide labels + leader lines (thumbnail mode). */
  readonly compact?: boolean;
  readonly className?: string;
  readonly testId?: string;
}

const VB_W = 240;
const VB_H = 150;
const CX = 120;
/**
 * Full (non-compact) view box: 26 units of breathing room on each side of the 240-unit hull
 * field, so the outboard socket labels ("SHIELD CORE", "SECONDARY") sit fully inside the SVG
 * at 1280×720 instead of overhanging it.
 */
const VIEW_X = -26;
const VIEW_W = VB_W - 2 * VIEW_X;
export const SCHEMATIC_VIEWBOX = `${VIEW_X} 0 ${VIEW_W} ${VB_H}`;

const LABEL_SLOTS: Readonly<Record<SocketId, { readonly side: 'l' | 'r'; readonly y: number }>> = {
  primary: { side: 'l', y: 42 },
  shield_core: { side: 'l', y: 76 },
  wingman: { side: 'l', y: 118 },
  secondary: { side: 'r', y: 68 },
  ordnance: { side: 'r', y: 94 },
  avionics: { side: 'r', y: 120 },
};

const toPath = (pts: readonly HullPoint[]): string => `M${pts.map(([x, y]) => `${x},${y}`).join('L')}Z`;

function hullOutline(spec: AirframeHullSpec): string {
  const right = spec.half.map(([x, y]) => [CX + x, y] as const);
  const left = [...spec.half].reverse().map(([x, y]) => [CX - x, y] as const);
  return toPath([...right, ...left]);
}

/** Socket anchor as % of the schematic box (for overlaying nav buttons in the Hangar). */
export function schematicSocketAnchor(airframeId: AirframeId, id: SocketId): { readonly xPct: number; readonly yPct: number } {
  const [x, y] = AIRFRAME_HULLS[airframeId].sockets[id];
  return { xPct: ((CX + x - VIEW_X) * 100) / VIEW_W, yPct: (y * 100) / VB_H };
}

const TONE_HEX: Readonly<Record<SocketTone, string>> = {
  cyan: '#3fd6f0',
  amber: '#f5b324',
  emerald: '#2ee58d',
  lime: '#b8ef3a',
  cobalt: '#4294ff',
  crimson: '#e03c3c',
  violet: '#b98cff',
};

export function ShipSchematic(p: ShipSchematicProps) {
  const spec = AIRFRAME_HULLS[p.airframeId];
  const compact = p.compact === true;
  const name = STRINGS_EN.airframes[p.airframeId].name;
  return (
    <svg
      className={cx('fs-schematic', compact && 'is-compact', p.className)}
      viewBox={compact ? `${CX - 64} 0 128 ${VB_H}` : SCHEMATIC_VIEWBOX}
      role="img"
      aria-label={`${name} hardpoint schematic`}
      data-testid={p.testId}
      data-airframe={p.airframeId}
    >
      <defs>
        <pattern id={`fs-bp-grid-${p.airframeId}`} width="10" height="10" patternUnits="userSpaceOnUse">
          <path d="M10 0H0V10" fill="none" stroke="#3fd6f0" strokeOpacity="0.08" strokeWidth="0.5" />
        </pattern>
      </defs>
      <rect x={VIEW_X} y="0" width={VIEW_W} height={VB_H} fill={`url(#fs-bp-grid-${p.airframeId})`} />
      {/* centreline */}
      <path d={`M${CX},2V${VB_H - 4}`} stroke="#3fd6f0" strokeOpacity="0.18" strokeWidth="0.6" strokeDasharray="3 2" />
      {/* hull */}
      <path className="fs-schematic-hull" d={hullOutline(spec)} fill="#3fd6f0" fillOpacity="0.07" stroke="#7fe6f7" strokeWidth="1.2" strokeLinejoin="miter" />
      {spec.spars.map(([a, b], i) => (
        <g key={i} stroke="#3fd6f0" strokeOpacity="0.45" strokeWidth="0.7">
          <path d={`M${CX + a[0]},${a[1]}L${CX + b[0]},${b[1]}`} />
          <path d={`M${CX - a[0]},${a[1]}L${CX - b[0]},${b[1]}`} />
        </g>
      ))}

      {SCHEMATIC_SOCKET_ORDER.map((id) => {
        const st = p.sockets?.[id];
        const [sx0, sy] = spec.sockets[id];
        const sx = CX + sx0;
        const active = p.activeSocket === id;
        const tone = st?.locked === true ? '#55667a' : TONE_HEX[st?.tone ?? (st?.filled === true ? 'emerald' : 'cyan')];
        const slot = LABEL_SLOTS[id];
        const lx = slot.side === 'l' ? 52 : VB_W - 52;
        const elbowX = slot.side === 'l' ? lx + 8 : lx - 8;
        const clickable = p.onSocket !== undefined;
        return (
          <g
            key={id}
            className={cx('fs-socket', active && 'is-active', st?.filled === true && 'is-filled', st?.locked === true && 'is-locked')}
            data-socket={id}
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? -1 : undefined}
            aria-label={clickable ? `${SOCKET_LABEL[id]}${st?.label ? `: ${st.label}` : ''}` : undefined}
            aria-pressed={clickable ? active : undefined}
            onClick={clickable ? () => p.onSocket?.(id) : undefined}
            style={{ cursor: clickable ? 'pointer' : undefined }}
          >
            {!compact && (
              <>
                <path d={`M${sx},${sy}L${elbowX},${slot.y}L${lx},${slot.y}`} fill="none" stroke={tone} strokeOpacity={active ? 1 : 0.55} strokeWidth={active ? 1.2 : 0.8} />
                <text
                  x={slot.side === 'l' ? lx - 2 : lx + 2}
                  y={slot.y - 2}
                  textAnchor={slot.side === 'l' ? 'end' : 'start'}
                  className="fs-socket-label"
                  fill={active ? '#eaf6ff' : '#8796a8'}
                >
                  {SOCKET_LABEL[id]}
                </text>
                <text
                  x={slot.side === 'l' ? lx - 2 : lx + 2}
                  y={slot.y + 9}
                  textAnchor={slot.side === 'l' ? 'end' : 'start'}
                  className="fs-socket-value"
                  fill={tone}
                >
                  {st?.locked === true ? 'LOCKED' : st?.label !== undefined ? st.label : st?.filled === true ? 'FITTED' : 'EMPTY'}
                </text>
                {clickable && (
                  <rect
                    x={slot.side === 'l' ? VIEW_X : lx}
                    y={slot.y - 10}
                    width={52 - VIEW_X}
                    height={24}
                    fill="transparent"
                  />
                )}
              </>
            )}
            <circle cx={sx} cy={sy} r={clickable ? 10 : 0} fill="transparent" />
            {active && <rect x={sx - 8} y={sy - 8} width="16" height="16" fill="none" stroke="#eaf6ff" strokeWidth="1" strokeDasharray="4 8" strokeDashoffset="2" />}
            <circle cx={sx} cy={sy} r="4.2" fill="#05090e" stroke={tone} strokeWidth="1.4" />
            {st?.filled === true && <circle cx={sx} cy={sy} r="2" fill={tone} />}
          </g>
        );
      })}
    </svg>
  );
}
