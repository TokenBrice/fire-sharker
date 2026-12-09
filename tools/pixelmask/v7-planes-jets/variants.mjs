// p1 (v7-planes-jets) + p6 (wave 7): P2 livery recolour of the compiled P1 jet frames.
// P1 is Crimson (`livery_red`), P2 is cool White / Pale Steel with Cyan-Teal trim (`naval_steel` + `livery_teal` +
// `jets_cyan`) so P2 separates cleanly from P1 red, orange fire, and gold enemy fighters while holding crisp contrast
// against snow/clouds (Classic S9, Core S5, Core S6). The weapon accent, glass and metals are shared, so each plane
// keeps its weapon colour identity in both liveries. Pure cell-ref remap: P1 and P2 masks are identical.

/** Cell-ref remap P1 -> P2 (exact ramp-index mapping, <= same colour count). */
export const P2_CELL_MAP = {
  'livery_red[0]': 'livery_teal[0]',
  'livery_red[1]': 'livery_teal[2]',
  'livery_red[2]': 'naval_steel[3]',
  'livery_red[3]': 'naval_steel[4]',
  'livery_red[4]': 'jets_cyan[2]',
  'livery_ivory[2]': 'jets_cyan[1]',
  'livery_ivory[3]': 'jets_cyan[2]',
  'livery_ivory[4]': 'jets_cyan[2]',
};

export function recolourCells(cells, map) {
  return cells.map((ref) => {
    if (!ref) return ref;
    if (map[ref]) return map[ref];
    const m = /^([a-z_]+)\[(\d+)\]$/.exec(ref);
    if (!m || !map[m[1]]) return ref;
    return `${map[m[1]]}[${m[2]}]`;
  });
}

export function rasterCells(cells, palette) {
  const data = new Uint8Array(cells.length * 4);
  cells.forEach((ref, i) => {
    if (!ref) return;
    const e = palette.byRef.get(ref);
    if (!e) throw new Error(`palette ref ${ref} missing from units.json`);
    data.set(e.rgba, i * 4);
  });
  return data;
}

/** All pack sprites: P1 frames as authored, P2 frames recoloured, exhaust frames as authored. */
export function withVariants(sprites, palette) {
  const out = [];
  for (const s of sprites) {
    out.push(s);
    if (!/^v8s_jet_[a-z]+_p1_b/.test(s.id)) continue;
    const cells = recolourCells(s.cells, P2_CELL_MAP);
    out.push({
      ...s,
      id: s.id.replace('_p1_', '_p2_'),
      tags: s.tags.map((t) => (t === 'p1' ? 'p2' : t)),
      replaces: s.replaces ? s.replaces.replace('_p1_', '_p2_') : null,
      cells,
      data: rasterCells(cells, palette),
    });
  }
  return out;
}
