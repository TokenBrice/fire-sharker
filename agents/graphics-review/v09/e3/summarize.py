# Usage: python3 -I summarize.py data/before.jsonl data/after.jsonl  -> Markdown tables on stdout.
import json, sys
NAMES = {'wpn_flamer': 'Fire Shark', 'wpn_beam': 'Prism Lancer', 'wpn_spread': 'Cyan Shrike', 'wpn_flame': 'Torch Bulwark'}
for path in sys.argv[1:]:
    rs = [json.loads(l) for l in open(path)]
    print(f'\n### {path}\n')
    print('| preset | plane | clear | deaths S1/S2/S3/S4/S5/S6 (boss) | boss timeouts | mean arrival Lv S1..S6 (n reaching) |')
    print('|---|---|---:|---|---:|---|')
    for preset in ('average', 'skilled'):
        tot = 0; n = 0; dist = [0] * 6; dboss = [0] * 6; arr = [[] for _ in range(6)]; to = 0
        for w in NAMES:
            g = [r for r in rs if r['preset'] == preset and r['weapon'] == w]
            g.sort(key=lambda r: r['seed'])
            c = sum(r['outcome'] == 'Victory' for r in g)
            d = [0] * 6; db = [0] * 6; a = [[] for _ in range(6)]; t = 0
            for r in g:
                if r['deathSector']:
                    d[r['deathSector'] - 1] += 1
                    if r['deathInBoss']: db[r['deathSector'] - 1] += 1
                for i, lv in enumerate(r['arrLv']): a[i].append(lv)
                t += sum(r['bossTimedOut'])
            tot += c; n += len(g); to += t
            for i in range(6): dist[i] += d[i]; dboss[i] += db[i]; arr[i] += a[i]
            ds = '/'.join(f'{d[i]}({db[i]})' for i in range(6))
            al = ' '.join(f'{sum(x)/len(x):.2f}({len(x)})' if x else '-' for x in a)
            print(f'| {preset} | {NAMES[w]} | {c}/{len(g)} ({100*c/len(g):.1f}%) | {ds} | {t} | {al} |')
        ds = '/'.join(f'{dist[i]}({dboss[i]})' for i in range(6))
        al = ' '.join(f'{sum(x)/len(x):.2f}' if x else '-' for x in arr)
        print(f'| **{preset}** | **4-plane** | **{tot}/{n} ({100*tot/n:.1f}%)** | {ds} | {to} | {al} |')
