// Fire Sharker v0.7 — crisp inline-SVG top-down tactical blueprint of a weapon-bound aircraft.
//
// Picking a weapon IS picking a plane (IMPLEMENTATION_PLAN_V0.7 §2.1), so the schematic keys off
// `WeaponId` and draws straight from the unhashed `PLANE_HULLS` geometry (schematic units, 4 = 1
// logical px, hitbox at `(0, 0)`) inside a fixed `viewBox="-92 -92 184 184"` — large enough for the
// widest graze ring (20 px = 80 units). Socket-less: v0.7 has no hardpoint sockets.
//
// Highlights: hitbox core (true scale), graze ring, propulsion (jet exhausts / prop discs), wing
// pods and the muzzle. The SVG carries NO `<text>` — every label is HTML (`ShipSchematicLegend`) so
// the ≥ 11 px font floor holds at any rendered size.
import type { WeaponId } from '@content/types';
import { PLANE_HULLS, SCHEMATIC_UNITS_PER_LOGICAL_PX, planeHullSvgPath, type HullPoint } from '@content/planeHulls';
import { WEAPON_PLANES } from '@content/weaponPlanes';
import { FX_SCALE } from '@sim/constants';
import { cx } from '../kit';

export const SCHEMATIC_VIEWBOX = '-92 -92 184 184';
const VB_MIN = -92;
const VB_SIZE = 184;

export interface ShipSchematicProps {
  readonly weaponId: WeaponId;
  /** Thumbnail mode: hull + hitbox only (no graze ring / grid / pods). */
  readonly compact?: boolean;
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

export function ShipSchematic(p: ShipSchematicProps) {
  const hull = PLANE_HULLS[p.weaponId];
  const plane = WEAPON_PLANES[p.weaponId];
  const compact = p.compact === true;
  const hitR = fxToSchematicUnits(plane.hitboxRadiusFx);
  const grazeR = fxToSchematicUnits(plane.grazeRadiusFx);
  const gridId = `fs-bp-grid-${hull.shortKey}`;
  const propR = hull.propulsion.kind === 'prop' ? 6 : 3;
  return (
    <svg
      className={cx('fs-schematic', compact && 'is-compact', p.className)}
      viewBox={SCHEMATIC_VIEWBOX}
      role="img"
      aria-label={`${plane.displayName} schematic — hitbox ${(plane.hitboxRadiusFx / FX_SCALE).toFixed(2)} px`}
      data-testid={p.testId}
      data-weapon={p.weaponId}
      data-plane={hull.shortKey}
      data-propulsion={hull.propulsion.kind}
    >
      {!compact && (
        <>
          <defs>
            <pattern id={gridId} width="8" height="8" patternUnits="userSpaceOnUse" x={VB_MIN} y={VB_MIN}>
              <path d="M8 0H0V8" fill="none" stroke="#3fd6f0" strokeOpacity="0.08" strokeWidth="0.5" />
            </pattern>
          </defs>
          <rect x={VB_MIN} y={VB_MIN} width={VB_SIZE} height={VB_SIZE} fill={`url(#${gridId})`} />
          <path d={`M0 ${VB_MIN + 4}V${VB_MIN + VB_SIZE - 4}`} stroke="#3fd6f0" strokeOpacity="0.16" strokeWidth="0.6" strokeDasharray="3 2" />
          {p.hideGraze !== true && (
            <circle
              className="fs-schematic-graze"
              data-part="graze"
              cx="0"
              cy="0"
              r={grazeR}
              fill="#b98cff"
              fillOpacity="0.04"
              stroke="#b98cff"
              strokeOpacity="0.55"
              strokeWidth="0.9"
              strokeDasharray="5 4"
            />
          )}
        </>
      )}
      {/* hull (mirrored right-half union; nonzero fill unions overlapping parts) */}
      <path
        className="fs-schematic-hull"
        data-part="hull"
        d={planeHullSvgPath(p.weaponId)}
        fill="#3fd6f0"
        fillOpacity={compact ? 0.22 : 0.1}
        stroke="#7fe6f7"
        strokeWidth={compact ? 1.6 : 1.1}
        strokeLinejoin="miter"
        fillRule="nonzero"
      />
      {!compact &&
        hull.spars.map(([a, b], i) => (
          <path key={i} d={segPath(a, b, 1) + segPath(a, b, -1)} stroke="#3fd6f0" strokeOpacity="0.45" strokeWidth="0.7" fill="none" />
        ))}
      <path
        className="fs-schematic-canopy"
        data-part="canopy"
        d={polyPath(hull.canopy, 1) + polyPath(hull.canopy, -1)}
        fill="#eaf6ff"
        fillOpacity="0.35"
        stroke="#eaf6ff"
        strokeOpacity="0.6"
        strokeWidth="0.6"
      />
      {!compact && (
        <g className="fs-schematic-propulsion" data-part="propulsion" data-kind={hull.propulsion.kind}>
          {hull.propulsion.offsets.map(([x, y], i) =>
            hull.propulsion.kind === 'prop' ? (
              <g key={i}>
                <circle cx={x} cy={y} r={propR} fill="none" stroke="#f5b324" strokeOpacity="0.75" strokeWidth="0.8" strokeDasharray="2 2" />
                <path d={`M${x - propR} ${y}H${x + propR}`} stroke="#f5b324" strokeWidth="1" />
              </g>
            ) : (
              <g key={i}>
                <rect x={x - 2} y={y - 1} width="4" height="4" fill="#f5b324" fillOpacity="0.85" />
                <path d={`M${x} ${y + 3}v8`} stroke="#f5b324" strokeOpacity="0.5" strokeWidth="1.6" />
              </g>
            ),
          )}
        </g>
      )}
      {!compact && (
        <g className="fs-schematic-pods" data-part="wing-pods">
          {hull.wingPods.map(([x, y], i) => (
            <rect key={i} x={x - 2.5} y={y - 2.5} width="5" height="5" fill="#05090e" stroke="#2ee58d" strokeWidth="1.1" />
          ))}
          <path d={`M${hull.muzzle[0]} ${hull.muzzle[1]}v-7`} stroke="#eaf6ff" strokeOpacity="0.8" strokeWidth="1" data-part="muzzle" />
        </g>
      )}
      {/* hitbox core — true scale relative to the hull */}
      <circle className="fs-schematic-hitbox" data-part="hitbox" cx="0" cy="0" r={hitR} fill="#e03c3c" stroke="#fff" strokeWidth="0.8" />
      {!compact && <circle cx="0" cy="0" r={hitR + 3} fill="none" stroke="#e03c3c" strokeOpacity="0.6" strokeWidth="0.6" />}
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
