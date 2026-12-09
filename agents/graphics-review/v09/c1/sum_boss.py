# Usage: python3 -I sum_boss.py data/boss_<label>.jsonl [ref_tag=pre09]
# Per (stage, level): mean fight seconds per tag and ratio vs the reference tag; plus mean flank-hit %, gap px.
import json, sys, collections
rs = [json.loads(l) for l in open(sys.argv[1])]
ref = sys.argv[2] if len(sys.argv) > 2 else 'pre09'
tags = list(dict.fromkeys(r['tag'] + ('' if r['weapon'] == 'wpn_flamer' else ':' + r['weapon'][4:]) for r in rs))
cells = collections.defaultdict(list)
for r in rs:
    t = r['tag'] + ('' if r['weapon'] == 'wpn_flamer' else ':' + r['weapon'][4:])
    cells[(r['stage'], r['level'], t)].append(r)
keys = list(dict.fromkeys((r['stage'], r['level']) for r in rs))
def m(x): return sum(x) / len(x) if x else float('nan')
print('| stage Lv | ' + ' | '.join(tags) + ' |')
print('|---|' + '---:|' * len(tags))
agg = collections.defaultdict(list)
for k in keys:
    base = m([r['bossSec'] for r in cells[(k[0], k[1], ref)]])
    row = []
    for t in tags:
        g = cells[(k[0], k[1], t)]
        s = m([r['bossSec'] for r in g])
        agg[t].append(s / base if base == base else float('nan'))
        row.append(f"{s:.0f}s ×{s/base:.2f} f{m([r['flankHitPct'] for r in g]):.0f}" if g else '-')
    print(f'| {k[0].replace("classic_s","C").replace("sec_","S")[:4]} L{k[1]} | ' + ' | '.join(row) + ' |')
print('| **geo-mean ratio** | ' + ' | '.join(f"×{(__import__('math').prod(agg[t]))**(1/len(agg[t])):.3f} (max ×{max(agg[t]):.2f})" for t in tags) + ' |')
