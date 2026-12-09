# Usage: python3 -I summarize.py data/<label>.jsonl [...]  -> Markdown tables on stdout.
# Boss fight seconds = world.boss.elapsedTicks / 60 over fights that ended (defeated or timed out).
import json, sys
NAMES = {'wpn_flamer': 'Fire Shark', 'wpn_beam': 'Prism Lancer', 'wpn_spread': 'Cyan Shrike', 'wpn_seeker': 'Volt Wasp', 'wpn_flame': 'Torch Bulwark'}
def mean(x): return sum(x) / len(x) if x else float('nan')
for path in sys.argv[1:]:
    rs = [json.loads(l) for l in open(path)]
    if not rs: continue
    camp = rs[0]['campaign']; n_st = 10 if camp == 'classic' else 6; P = 'C' if camp == 'classic' else 'S'
    print(f'\n### {path} ({camp})\n')
    print('| preset | plane | clear | deaths ' + '/'.join(f'{P}{i+1}' for i in range(n_st)) + ' (in boss) | timeouts |')
    print('|---|---|---:|---|---:|')
    for preset in ('average', 'skilled'):
        for w in NAMES:
            g = [r for r in rs if r['preset'] == preset and r['weapon'] == w]
            if not g: continue
            c = sum(r['outcome'] == 'Victory' for r in g)
            d = [0] * n_st; db = [0] * n_st
            for r in g:
                if r['deathStage']:
                    d[r['deathStage'] - 1] += 1
                    if r['deathInBoss']: db[r['deathStage'] - 1] += 1
            to = sum(sum(r['bossTimedOut']) for r in g)
            ds = '/'.join(f'{d[i]}' + (f'({db[i]})' if db[i] else '') for i in range(n_st))
            print(f'| {preset} | {NAMES[w]} | {c}/{len(g)} ({100*c/len(g):.0f}%) | {ds} | {to} |')
    print('\nMean boss fight seconds (n fights), max in brackets; boss arrival Lv mean\n')
    print('| preset | plane | ' + ' | '.join(f'{P}{i+1}' for i in range(n_st)) + ' |')
    print('|---|---|' + '---:|' * n_st)
    for preset in ('average', 'skilled'):
        for w in NAMES:
            g = [r for r in rs if r['preset'] == preset and r['weapon'] == w]
            if not g: continue
            cells = []
            for i in range(n_st):
                f = [r['bossFightTicks'][i] / 60 for r in g if len(r['bossFightTicks']) > i and r['bossId'][i] and (r['bossDefeated'][i] or r['bossTimedOut'][i])]
                lv = [r['bossArrLv'][i] for r in g if len(r['bossFightTicks']) > i and r['bossId'][i] and (r['bossDefeated'][i] or r['bossTimedOut'][i])]
                cells.append(f'{mean(f):.1f} ({len(f)}) [{max(f):.0f}] L{mean(lv):.1f}' if f else '-')
            print(f'| {preset} | {NAMES[w]} | ' + ' | '.join(cells) + ' |')
