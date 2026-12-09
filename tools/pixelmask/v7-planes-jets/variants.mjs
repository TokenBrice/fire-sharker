// p1 (v7-planes-jets): P2 livery recolour of the compiled P1 jet frames.
// P1 is the v0.7 Crimson family (`livery_red`), P2 the v0.7 Amber family (`jets_amber`); the weapon accent, glass
// and metals are shared, so each plane keeps its weapon colour identity in both liveries. The recolour is a pure
// ramp-to-ramp index map (no pixel edits), so P1 and P2 masks are identical by construction.

/** Ramp map P1 -> P2 (same index in the target ramp). */
export const P2_RAMP_MAP = { livery_red: 'jets_amber' };

export function recolourCells(cells, map) {
  return cells.map((ref) => {
    if (!ref) return ref;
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
    const cells = recolourCells(s.cells, P2_RAMP_MAP);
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
