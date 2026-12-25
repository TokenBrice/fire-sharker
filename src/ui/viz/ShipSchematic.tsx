// Fire Sharker v0.7 — crisp inline-SVG top-down tactical schematic of a weapon-bound aircraft.
//
// Picking a weapon IS picking a plane (IMPLEMENTATION_PLAN_V0.7 §2.1), so the schematic keys off
// `WeaponId` and draws straight from the unhashed `PLANE_HULLS` geometry (schematic units, 4 = 1
// logical px, hitbox at `(0, 0)`) inside a fixed `viewBox="-92 -92 184 184"` — large enough for the
// widest graze ring (20 px = 80 units). Socket-less: v0.7 has no hardpoint sockets.
//
// Highlights: true-scale hitbox core (+ crisp 4-tick reticle), subtle dashed graze ring, propulsion
// (jet exhaust plumes / prop discs) and wing pods with leader-line callouts that key into the HTML
// `ShipSchematicLegend`, and the muzzle. The SVG carries NO `<text>` — every label is HTML so the
// ≥ 11 px font floor holds at any rendered size.
//
// Variants: `full` (schematic grid + spars + callouts), `deck` (compact socket-less Flight Deck card:
// no grid / spars / callouts, bolder hull, keeps graze / propulsion / pods / muzzle) and `compact`
// (thumbnail: hull + canopy + hitbox only).
import type { WeaponId } from '@content/types';
import { PLANE_HULLS, SCHEMATIC_UNITS_PER_LOGICAL_PX, planeHullSvgPath, type HullPoint } from '@content/planeHulls';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import { FX_SCALE } from '@sim/constants';
import { cx } from '../kit';

export const SCHEMATIC_VIEWBOX = '-92 -92 184 184';
const VB_MIN = -92;
const VB_SIZE = 184;
/** Callout rail x (schematic units) — inside the viewBox, outside the widest 14 px half-span (56 units). */
const CALLOUT_X = 78;

export type ShipSchematicVariant = 'full' | 'deck' | 'compact';

/** D-100 signature hull hues per aircraft (HG-9 Iron Bastion uses gunmetal + solar brass with zero cyan/blue). */
const SCHEMATIC_PALETTE: Readonly<
  Record<
    WeaponId,
    {
      readonly fill: string;
      readonly stroke: string;
      readonly grid: string;
      readonly canopy: string;
      readonly pod: string;
    }
  >
> = {
  wpn_spread: { fill: '#dce8f2', stroke: '#3fd6f0', grid: '#3fd6f0', canopy: '#eaf6ff', pod: '#3fd6f0' },
  wpn_flame: { fill: '#8a867c', stroke: '#f2ca38', grid: '#d4a84b', canopy: '#fff4d4', pod: '#e8c468' },
  wpn_beam: { fill: '#2ee58d', stroke: '#98ffca', grid: '#2ee58d', canopy: '#e8fff0', pod: '#2ee58d' },
  wpn_seeker: { fill: '#f5c828', stroke: '#ffe57a', grid: '#f5c828', canopy: '#fff9d6', pod: '#a8f000' },
  wpn_flamer: { fill: '#e63e2e', stroke: '#ff9478', grid: '#e63e2e', canopy: '#fff4d4', pod: '#ffd652' },
  wpn_chakram: { fill: '#3b7cff', stroke: '#9ec8ff', grid: '#4a8cff', canopy: '#eaf6ff', pod: '#8cc4ff' },
};

export interface ShipSchematicProps {
  readonly weaponId: WeaponId;
  /** Thumbnail mode: hull + hitbox only (no graze ring / grid / pods). Same as `variant: 'compact'`. */
  readonly compact?: boolean;
  /** `full` (default), `deck` (socket-less Flight Deck card) or `compact` (thumbnail). */
  readonly variant?: ShipSchematicVariant;
  /** Hide the graze ring even in full mode. */
  readonly hideGraze?: boolean;
  readonly className?: string;
  readonly testId?: string;
}

/** Q24.8 radius → schematic units. */
export function fxToSchematicUnits(fx: number): number {
  return (fx * SCHEMATIC_UNITS_PER_LOGICAL_PX) / FX_SCALE;
}

const segPath = (a: HullPoint, b: HullPoint, sx: 1 | -1): string => `M${a[0] * sx} ${a[1]}L${b[0] * sx} ${b[1]}`;

function polyPath(poly: readonly HullPoint[], sx: 1 | -1): string {
  let d = '';
  for (let i = 0; i < poly.length; i++) {
    const pt = poly[i] as HullPoint;
    d += `${i === 0 ? 'M' : 'L'}${pt[0] * sx} ${pt[1]}`;
  }
  return `${d}Z`;
}

/** Elbow leader line from a part at `(x, y)` out to the callout rail on side `sx` at row `ry`. */
function leaderPath(x: number, y: number, sx: 1 | -1, ry: number): string {
  const railX = CALLOUT_X * sx;
  const elbowX = railX - 10 * sx;
  return `M${x} ${y}L${elbowX} ${ry}H${railX}`;
}

/** Resolved variant (legacy `compact` flag wins for backward compatibility). */
export function schematicVariant(p: Pick<ShipSchematicProps, 'compact' | 'variant'>): ShipSchematicVariant {
  return p.compact === true ? 'compact' : (p.variant ?? 'full');
}

export function ShipSchematic(p: ShipSchematicProps) {
  const hull = PLANE_HULLS[p.weaponId];
  const plane = WEAPON_PLANES[p.weaponId];
  const pal = SCHEMATIC_PALETTE[p.weaponId];
  const variant = schematicVariant(p);
  const compact = variant === 'compact';
  const full = variant === 'full';
  const hitR = fxToSchematicUnits(plane.hitboxRadiusFx);
  const grazeR = fxToSchematicUnits(plane.grazeRadiusFx);
  const gridId = `fs-bp-grid-${hull.shortKey}`;
  const isProp = hull.propulsion.kind === 'prop';
  const propR = isProp ? 6 : 3;
  // Callouts: propulsion on the starboard rail (first part with x >= 0), wing pods on the port rail.
  const propAnchor = hull.propulsion.offsets.find(([x]) => x >= 0) ?? hull.propulsion.offsets[0]!;
  const podAnchor = hull.wingPods[0];
  const reticleIn = hitR + 2;
  const reticleOut = hitR + 6;
  return (
    <svg
      className={cx('fs-schematic', compact && 'is-compact', variant === 'deck' && 'is-deck', p.className)}
      viewBox={SCHEMATIC_VIEWBOX}
      role="img"
      aria-label={`${plane.displayName} schematic — hitbox ${(plane.hitboxRadiusFx / FX_SCALE).toFixed(2)} px`}
      data-testid={p.testId}
      data-weapon={p.weaponId}
      data-plane={hull.shortKey}
      data-propulsion={hull.propulsion.kind}
      data-variant={variant}
      shapeRendering="geometricPrecision"
    >
      {full && (
        <>
          <defs>
            <pattern id={gridId} width="8" height="8" patternUnits="userSpaceOnUse" x={VB_MIN} y={VB_MIN}>
              <path d="M8 0H0V8" fill="none" stroke={pal.grid} strokeOpacity="0.08" strokeWidth="0.5" />
            </pattern>
          </defs>
          <rect x={VB_MIN} y={VB_MIN} width={VB_SIZE} height={VB_SIZE} fill={`url(#${gridId})`} />
          <path d={`M0 ${VB_MIN + 4}V${VB_MIN + VB_SIZE - 4}`} stroke={pal.grid} strokeOpacity="0.16" strokeWidth="0.6" strokeDasharray="3 2" />
        </>
      )}
      {!compact && p.hideGraze !== true && (
        <circle
          className="fs-schematic-graze"
          data-part="graze"
          cx="0"
          cy="0"
          r={grazeR}
          fill="#b98cff"
          fillOpacity="0.035"
          stroke="#b98cff"
          strokeOpacity="0.5"
          strokeWidth="0.8"
          strokeDasharray="4 4"
        />
      )}
      {/* hull (mirrored right-half union; nonzero fill unions overlapping parts) */}
      <path
        className="fs-schematic-hull"
        data-part="hull"
        d={planeHullSvgPath(p.weaponId)}
        fill={pal.fill}
        fillOpacity={compact ? 0.28 : variant === 'deck' ? 0.2 : 0.14}
        stroke={pal.stroke}
        strokeWidth={compact ? 1.6 : variant === 'deck' ? 1.3 : 1.1}
        strokeLinejoin="miter"
        fillRule="nonzero"
      />
      {full &&
        hull.spars.map(([a, b], i) => (
          <path key={i} d={segPath(a, b, 1) + segPath(a, b, -1)} stroke={pal.grid} strokeOpacity="0.45" strokeWidth="0.7" fill="none" />
        ))}
      <path
        className="fs-schematic-canopy"
        data-part="canopy"
        d={polyPath(hull.canopy, 1) + polyPath(hull.canopy, -1)}
        fill={pal.canopy}
        fillOpacity="0.35"
        stroke={pal.canopy}
        strokeOpacity="0.6"
        strokeWidth="0.6"
      />
      {!compact && (
        <g className="fs-schematic-propulsion" data-part="propulsion" data-kind={hull.propulsion.kind}>
          {hull.propulsion.offsets.map(([x, y], i) =>
            isProp ? (
              <g key={i}>
                <circle cx={x} cy={y} r={propR} fill="#f5b324" fillOpacity="0.08" stroke="#f5b324" strokeOpacity="0.75" strokeWidth="0.8" strokeDasharray="2 2" />
                <path d={`M${x - propR} ${y}H${x + propR}M${x} ${y - 1.5}v3`} stroke="#f5b324" strokeWidth="1" />
              </g>
            ) : (
              <g key={i}>
                {/* tapered afterburner plume trailing the nozzle */}
                <path d={`M${x - 1.6} ${y + 3}L${x} ${y + 13}L${x + 1.6} ${y + 3}Z`} fill="#f5b324" fillOpacity="0.35" />
                <rect x={x - 2} y={y - 1} width="4" height="4" fill="#f5b324" fillOpacity="0.85" />
                <path d={`M${x} ${y + 3}v5`} stroke="#ffd652" strokeOpacity="0.8" strokeWidth="1" />
              </g>
            ),
          )}
        </g>
      )}
      {!compact && (
        <g className="fs-schematic-pods" data-part="wing-pods">
          {hull.wingPods.map(([x, y], i) => (
            <rect key={i} x={x - 2.5} y={y - 2.5} width="5" height="5" fill="#05090e" stroke={pal.pod} strokeWidth="1.1" />
          ))}
          <path d={`M${hull.muzzle[0]} ${hull.muzzle[1]}v-7`} stroke={pal.canopy} strokeOpacity="0.8" strokeWidth="1" data-part="muzzle" />
        </g>
      )}
      {full && (
        <g className="fs-schematic-callouts" data-part="callouts" fill="none" strokeWidth="0.6">
          <path data-callout="propulsion" d={leaderPath(propAnchor[0], propAnchor[1], 1, 64)} stroke="#f5b324" strokeOpacity="0.55" />
          <rect x={CALLOUT_X - 1.5} y={62.5} width="3" height="3" fill="#f5b324" />
          <path data-callout="pods" d={leaderPath(podAnchor[0], podAnchor[1], -1, 64)} stroke={pal.pod} strokeOpacity="0.55" />
          <rect x={-CALLOUT_X - 1.5} y={62.5} width="3" height="3" fill="none" stroke={pal.pod} strokeWidth="0.8" />
        </g>
      )}
      {/* hitbox core — true scale relative to the hull, crisp 4-tick reticle */}
      {!compact && (
        <path
          className="fs-schematic-reticle"
          data-part="hitbox-reticle"
          d={`M${-reticleOut} 0H${-reticleIn}M${reticleIn} 0H${reticleOut}M0 ${-reticleOut}V${-reticleIn}M0 ${reticleIn}V${reticleOut}`}
          stroke="#ffffff"
          strokeOpacity="0.9"
          strokeWidth="0.8"
          strokeLinecap="square"
        />
      )}
      <circle className="fs-schematic-hitbox" data-part="hitbox" cx="0" cy="0" r={hitR} fill="#e03c3c" stroke="#fff" strokeWidth="0.8" />
      {!compact && <circle cx="0" cy="0" r={hitR + 3} fill="none" stroke="#e03c3c" strokeOpacity="0.5" strokeWidth="0.5" />}
    </svg>
  );
}

export interface ShipSchematicLegendProps {
  readonly weaponId: WeaponId;
  readonly className?: string;
}

/** HTML legend for the schematic highlights (kept out of the SVG for the ≥ 11 px font floor). */
export function ShipSchematicLegend(p: ShipSchematicLegendProps) {
  const plane = WEAPON_PLANES[p.weaponId];
  const hull = PLANE_HULLS[p.weaponId];
  return (
    <ul className={cx('fs-schematic-legend', p.className)} data-testid={`schematic-legend-${p.weaponId}`}>
      <li data-key="hitbox">
        <i className="fs-sw fs-sw-hitbox" aria-hidden="true" />
        Hitbox {(plane.hitboxRadiusFx / FX_SCALE).toFixed(2)} px
      </li>
      <li data-key="graze">
        <i className="fs-sw fs-sw-graze" aria-hidden="true" />
        Graze {Math.round(plane.grazeRadiusFx / FX_SCALE)} px
      </li>
      <li data-key="propulsion">
        <i className="fs-sw fs-sw-prop" aria-hidden="true" />
        {hull.propulsion.kind === 'prop' ? 'Props' : 'Jets'} ×{hull.propulsion.offsets.length}
      </li>
      <li data-key="pods">
        <i className="fs-sw fs-sw-pod" aria-hidden="true" />
        Wing pods
      </li>
    </ul>
  );
}
