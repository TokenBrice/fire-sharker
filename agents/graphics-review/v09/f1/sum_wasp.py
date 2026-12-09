# Usage: python3 -I sum_wasp.py <dir>  -> Wasp mean boss s per multiplier vs the mean of the other four planes,
# per campaign (24 seeds), plus clears. Files: camp_w<mult>_{cl,core}.jsonl, camp_oth_avg24_{cl,core}.jsonl.
import json, sys, glob, collections, os
D = sys.argv[1]
def load(f): return [json.loads(l) for l in open(f)]
def means(rs):
    nb = max(len(r['bossFightTicks']) for r in rs); out = []
    for i in range(nb):
        t = [r['bossFightTicks'][i] / 60 for r in rs if i < len(r['bossDefeated']) and (r['bossDefeated'][i] or r['bossTimedOut'][i])]
        out.append(sum(t) / len(t) if t else None)
    return out
for camp in ('cl', 'core'):
    oth = collections.defaultdict(list)
    for r in load(f'{D}/camp_oth_avg24_{camp}.jsonl'): oth[r['weapon']].append(r)
    om = {w: means(rs) for w, rs in oth.items()}
    nb = len(next(iter(om.values())))
    has = [any(om[w][i] for w in om) for i in range(nb)]
    ref = [sum(om[w][i] for w in om if om[w][i]) / sum(1 for w in om if om[w][i]) if has[i] else None for i in range(nb)]
    fast = [min(om[w][i] for w in om if om[w][i]) if has[i] else None for i in range(nb)]
    slowest = [max(om[w][i] for w in om if om[w][i]) if has[i] else None for i in range(nb)]
    print(f'\n## {camp}: other-4 mean boss s: ' + ' '.join(f'{x:.1f}' for x in ref if x))
    for w, rs in sorted(oth.items()): print(f'  {w:11} clear {sum(r["outcome"]=="Victory" for r in rs)}/{len(rs)}  ' + ' '.join(f'{x:.1f}' if x else '-' for x in om[w]))
    for f in sorted(glob.glob(f'{D}/camp_w*_{camp}.jsonl')):
        rs = load(f); wm = means(rs); lab = os.path.basename(f)[5:-len(camp) - 7]
        ratio = [wm[i] / ref[i] for i in range(nb) if wm[i] and ref[i]]
        fastest = [wm[i] / fast[i] for i in range(nb) if wm[i] and ref[i]]
        nslow = sum(1 for i in range(nb) if wm[i] and ref[i] and wm[i] > slowest[i])
        allm = sum(wm[i] for i in range(nb) if wm[i] and ref[i]) / sum(ref[i] for i in range(nb) if wm[i] and ref[i])
        print(f'  {lab:8} clear {sum(r["outcome"]=="Victory" for r in rs)}/{len(rs)} TO {sum(sum(r["bossTimedOut"]) for r in rs)} | Wasp s: ' + ' '.join(f'{x:.1f}' if x else '-' for x in wm)
              + f' | ×other-4 per boss {min(ratio):.2f}–{max(ratio):.2f}, pooled ×{allm:.2f} | ×fastest-other per boss {min(fastest):.2f}–{max(fastest):.2f}')
