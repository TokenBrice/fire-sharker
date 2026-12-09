# Usage: python3 -I sum_c10.py data/c10diag.jsonl  -> per (cf, weapon): mean fight s, phase entry s, bastion death s,
# core-armoured %, lock share on quad / bastions, damage split (HP), mean dx to the locked part.
import json, sys, collections
rs = [json.loads(l) for l in open(sys.argv[1])]
g = collections.defaultdict(list)
for r in rs: g[(r['cf'] or 'shipped', r['weapon'])].append(r)
m = lambda x: sum(x) / len(x) if x else float('nan')
print('| cf | plane | n | fight s mean (min–max) | phase 2 / 3 at s | 4th bastion dies s | core armoured % | lock quad % | lock bastions % | dmg HP: core armoured / core open / quad / bastions | HP/s |')
print('|---|---|---:|---|---|---:|---:|---:|---:|---|---:|')
for k in sorted(g):
    x = g[k]; f = [r['bossSec'] for r in x]
    ph = [r['phaseAt'] for r in x]
    last = [max(r['deaths'].get(b, r['bossSec']) for b in ('fl', 'fr', 'rl', 'rr')) for r in x]
    lb = [sum(r['lockPct'].get(b, 0) for b in ('fl', 'fr', 'rl', 'rr')) for r in x]
    d = lambda key: m([r['dmgHp'].get(key, 0) for r in x])
    bas = m([sum(r['dmgHp'].get(b, 0) for b in ('fl', 'fr', 'rl', 'rr')) for r in x])
    print(f"| {k[0]} | {k[1]} | {len(x)} | {m(f):.1f} ({min(f):.0f}–{max(f):.0f}) | {m([p[1] for p in ph if len(p) > 1]):.0f} / {m([p[2] for p in ph if len(p) > 2]):.0f} | {m(last):.0f} | {m([r['coreArmoredPct'] for r in x]):.0f} | {m([r['lockPct'].get('quad', 0) for r in x]):.0f} | {m(lb):.0f} | {d('core_armored'):.0f} / {d('core_open'):.0f} / {d('quad'):.0f} / {bas:.0f} | {m([r['dmgHpPerSec'] for r in x]):.0f} |")
