# Usage: python3 -I analyze_diag.py data/<diag label>.jsonl [...] -> Markdown tables on stdout.
# Pre-boss stage stats (S1, S2) per plane, hit attribution, per-enemy-type on-screen life.
import json, sys, collections
NAMES = {'wpn_beam': 'Lancer', 'wpn_flame': 'Torch', 'wpn_spread': 'Shrike', 'wpn_seeker': 'Wasp', 'wpn_flamer': 'FireShark'}
def mean(x): return sum(x) / len(x) if x else float('nan')

rows = []
for path in sys.argv[1:]:
    rows += [json.loads(l) for l in open(path)]
groups = collections.OrderedDict()
for r in rows:
    key = (r['tag'], r['weapon'])
    groups.setdefault(key, []).append(r)

print('## Stage stats (pre-boss), sums over runs\n')
print('| tag | plane | sec | runs | min | hits/min | deaths | arr lives | travel px/s | mean dx tgt px | under tgt % | under any % | fire % | dmg HP/firing s | vis enemies | bullets | bullets <72px | mean Lv | y 180-225/225-270/270-315/315+ % |')
print('|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|')
for (tag, w), g in groups.items():
    for sec in (1, 2):
        ss = [s for r in g for s in r['stages'] if s['sec'] == sec]
        if not ss: continue
        T = sum(s['ticks'] for s in ss)
        if T == 0: continue
        hits = sum(s['hits'] for s in ss)
        yh = [sum(s['yHist'][i] for s in ss) for i in range(4)]
        print(f"| {tag} | {NAMES[w]} | S{sec} | {len(ss)} | {T/3600:.1f} | {hits/(T/3600):.2f} | {sum(s['deaths'] for s in ss)} | {mean([s['arrLives'] for s in ss]):.2f} | "
              f"{sum(s['travelPx'] for s in ss)/(T/60):.1f} | {sum(s['dxTgtSum'] for s in ss)/max(1,sum(s['dxTgtN'] for s in ss)):.1f} | "
              f"{100*sum(s['underTgt'] for s in ss)/max(1,sum(s['dxTgtN'] for s in ss)):.0f} | {100*sum(s['underAny'] for s in ss)/T:.0f} | {100*sum(s['fireTicks'] for s in ss)/T:.0f} | "
              f"{sum(s['dmgHp'] for s in ss)/max(1,sum(s['fireTicks'] for s in ss)/60):.0f} | {sum(s['visSum'] for s in ss)/T:.2f} | {sum(s['bulSum'] for s in ss)/T:.1f} | "
              f"{sum(s['bulNearSum'] for s in ss)/T:.2f} | {sum(s['lvSum'] for s in ss)/T:.2f} | {'/'.join(f'{100*v/T:.0f}' for v in yh)} |")

print('\n## Hit attribution (pre-boss stage hits only)\n')
for sec in (1, 2):
    print(f'\n### S{sec}\n')
    print('| tag | plane | hits | bullet/body/other % | aimed (<6 deg) % of bullet hits | src = locked target % | |tgt dx| <= 12 px % | median |tgt dx| | median |nearest-above dx| | |src dx at fire| <= 16 px % | dodging % | mean bullets <72px | top sources |')
    print('|---|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---|')
    for (tag, w), g in groups.items():
        hs = [h for r in g for h in r['hits'] if h['sec'] == sec and not h['boss']]
        if not hs:
            print(f'| {tag} | {NAMES[w]} | 0 | | | | | | | | | | |'); continue
        n = len(hs)
        bul = [h for h in hs if h['kind'] in ('bullet', 'ordnance', 'beam')]
        body = [h for h in hs if h['kind'] == 'body']
        aimed = [h for h in bul if 0 <= h['aimErr'] < 6]
        src_tgt = [h for h in bul if h['tgtIsSrc']]
        with_tgt = [h for h in hs if h['tgtDx'] is not None]
        under = [h for h in with_tgt if abs(h['tgtDx']) <= 12]
        med = lambda xs: sorted(xs)[len(xs)//2] if xs else float('nan')
        srcfire = [h for h in bul if h['srcDxFire'] is not None]
        srcunder = [h for h in srcfire if abs(h['srcDxFire']) <= 16]
        c = collections.Counter(h['src'] for h in hs).most_common(4)
        print(f"| {tag} | {NAMES[w]} | {n} | {100*len(bul)/n:.0f}/{100*len(body)/n:.0f}/{100*(n-len(bul)-len(body))/n:.0f} | {100*len(aimed)/max(1,len(bul)):.0f} | {100*len(src_tgt)/max(1,len(bul)):.0f} | "
              f"{100*len(under)/max(1,len(with_tgt)):.0f} | {med([abs(h['tgtDx']) for h in with_tgt])} | {med([abs(h['nearDx']) for h in hs if h['nearDx'] != 999])} | "
              f"{100*len(srcunder)/max(1,len(srcfire)):.0f} | {100*sum(h['dodging'] for h in hs)/n:.0f} | {mean([h['near72'] for h in hs]):.1f} | "
              + ', '.join(f"{k.replace('enemy_','')} {v}" for k, v in c) + ' |')

print('\n## Per enemy type (pre-boss), all runs: on-screen seconds per unit, bullets fired per unit, kill %, mean vis->kill s\n')
types = collections.Counter()
for (tag, w), g in groups.items():
    for r in g:
        for s in r['stages']:
            if s['sec'] in (1, 2):
                for k, t in s['types'].items(): types[(s['sec'], k)] += t['n']
top = [k for k, _ in types.most_common(14)]
hdr = ' | '.join(f"S{sec} {k.replace('enemy_','')}" for sec, k in top)
print('| tag | plane | ' + hdr + ' |')
print('|---|---|' + '---|' * len(top))
for (tag, w), g in groups.items():
    cells = []
    for sec, k in top:
        ts = [s['types'][k] for r in g for s in r['stages'] if s['sec'] == sec and k in s['types']]
        n = sum(t['n'] for t in ts)
        if n == 0: cells.append('-'); continue
        kN = sum(t['kN'] for t in ts)
        cells.append(f"{sum(t['visTicks'] for t in ts)/60/n:.1f}s/{sum(t['fired'] for t in ts)/n:.1f}b/{100*sum(t['killed'] for t in ts)/n:.0f}%/{(sum(t['killVisTicks'] for t in ts)/60/kN if kN else float('nan')):.1f}")
    print(f'| {tag} | {NAMES[w]} | ' + ' | '.join(cells) + ' |')

print('\n## Stage totals per minute: bullets fired by stage enemies, leaks\n')
print('| tag | plane | sec | enemy bullets fired /min | leaked /min | killed % | unit on-screen s per unit |')
print('|---|---|---|---:|---:|---:|---:|')
for (tag, w), g in groups.items():
    for sec in (1, 2):
        ss = [s for r in g for s in r['stages'] if s['sec'] == sec and s['ticks'] > 0]
        T = sum(s['ticks'] for s in ss)
        if not T: continue
        ts = [t for s in ss for t in s['types'].values()]
        n = sum(t['n'] for t in ts)
        print(f"| {tag} | {NAMES[w]} | S{sec} | {sum(t['fired'] for t in ts)/(T/3600):.0f} | {sum(t['leaked'] for t in ts)/(T/3600):.1f} | {100*sum(t['killed'] for t in ts)/max(1,n):.1f} | {sum(t['visTicks'] for t in ts)/60/max(1,n):.2f} |")
