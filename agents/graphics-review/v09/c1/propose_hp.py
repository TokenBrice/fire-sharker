# Usage: python3 -I propose_hp.py data/camp_<label>.jsonl "<C2..C10 current mult>" "<C2..C10 target s>"
# Proportional re-size (b1 method): new = round(old x target / measured mean average Fire Shark fight, 100 bps).
# Fights include a fixed non-damage share (entry, phase gates), so the step is applied as-is and re-measured.
import json, sys
rs = [json.loads(l) for l in open(sys.argv[1]) if json.loads(l)['weapon'] == 'wpn_flamer' and json.loads(l)['preset'] == 'average']
old = [int(x) for x in sys.argv[2].split(',')]
tgt = [float(x) for x in sys.argv[3].split(',')]
new = []
for i in range(9):
    st = i + 1  # C2 is index 1
    f = [r['bossFightTicks'][st] / 60 for r in rs if len(r['bossFightTicks']) > st and r['bossId'][st] and r['bossDefeated'][st]]
    m = sum(f) / len(f)
    n = int(round(old[i] * tgt[i] / m / 100) * 100)
    new.append(n)
    print(f'C{st+1}: measured {m:.1f} s (n={len(f)}), target {tgt[i]:.0f} s, {old[i]} -> {n}')
print(','.join(str(x) for x in new))
