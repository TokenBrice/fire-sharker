#!/usr/bin/env python3
"""v09 m2: turns evidence/out/*.jsonl into the markdown tables quoted in WEAPONS.md (written to out/tables.md).
Usage: python3 summarize.py  (run from anywhere)."""
import glob, json, os, statistics as st
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')
SHORT = {'wpn_flamer': 'Fire Shark', 'wpn_beam': 'Lancer', 'wpn_spread': 'Shrike', 'wpn_seeker': 'Wasp', 'wpn_flame': 'Torch'}
W5 = ['wpn_flamer', 'wpn_beam', 'wpn_spread', 'wpn_seeker', 'wpn_flame']
STAGE = {'sec_1_emerald_foothills': 'Core S1', 'sec_2_azure_armada': 'Core S2', 'classic_s1': 'Classic S1', 'classic_s2': 'Classic S2', 'classic_s3': 'Classic S3', 'classic_s4': 'Classic S4'}


def load(pattern):
    rows = []
    for f in sorted(glob.glob(os.path.join(OUT, pattern))):
        rows += [json.loads(l) for l in open(f) if l.strip()]
    return rows


def mean(xs):
    xs = [x for x in xs if x is not None]
    return st.mean(xs) if xs else float('nan')


lines = []
P = lines.append


def table(head, rows):
    P('| ' + ' | '.join(head) + ' |')
    P('|' + '---|' * len(head))
    for r in rows:
        P('| ' + ' | '.join(str(x) for x in r) + ' |')
    P('')


# ---------------------------------------------------------------- bench: seeker single target
bench = load('bench_main.jsonl') + load('bench_v07.jsonl') + load('bench_main_seekerfix.jsonl')
B = {(r['tree'], r['weapon'], r['level'], r['mask'], r['scen']): r for r in bench if r['set'] == 'single'}
P('## A1. Volt Wasp single target, delivered HP/s (v0.7 / main / main + steer fix); emitted in brackets')
for scen, label in [('S_120_0', 'stationary 120 px ahead'), ('MOV', 'fighter sweeping 40-230 px at 2 px/t, 150 px ahead, pilot still')]:
    P(f'**{label}**')
    rows = []
    for m in ['bare', 'macross1', 'breach1', 'salvo1', 'macross3', 'breach3', 'salvo3']:
        row = [m]
        for l in range(1, 7):
            a, b, c = B.get(('v07', 'wpn_seeker', l, m, scen)), B[('main', 'wpn_seeker', l, m, scen)], B.get(('main_fix', 'wpn_seeker', l, m, scen))
            row.append(f"{a['deliveredTotal'] if a else '-':.0f} / {b['deliveredTotal']:.0f} / {c['deliveredTotal'] if c else float('nan'):.0f} ({b['emittedTotal']:.0f})")
        rows.append(row)
    table(['mask'] + [f'Lv{l}' for l in range(1, 7)], rows)
P('**bare missile telemetry (main, stationary / moving)**: hit % · stalled (min speed < 2 px/t) % · expired %')
rows = []
for l in range(1, 7):
    s, m = B[('main', 'wpn_seeker', l, 'bare', 'S_120_0')]['missiles'], B[('main', 'wpn_seeker', l, 'bare', 'MOV')]['missiles']
    rows.append([f'Lv{l}', f"{s['hitPct']} / {m['hitPct']}", f"{s['stalledPct']} / {m['stalledPct']}", f"{s['expiredPct']} / {m['expiredPct']}", f"{s['perSec']}"])
table(['level', 'hit %', 'stalled %', 'expired %', 'missiles/s'], rows)

P('## A2. All planes, single target (bare tier), delivered HP/s main (v0.7)')
rows = []
for w in W5:
    for scen in ['S_120_0', 'MOV']:
        row = [SHORT[w], scen]
        for l in range(1, 7):
            b, a = B.get(('main', w, l, 'bare', scen)), B.get(('v07', w, l, 'bare', scen))
            row.append(f"{b['deliveredTotal']:.0f} ({a['deliveredTotal'] if a else float('nan'):.0f}) /e{b['emittedTotal']:.0f}" if b else '-')
        rows.append(row)
table(['plane', 'scenario'] + [f'Lv{l}' for l in range(1, 7)], rows)

# ---------------------------------------------------------------- bench: lateral profile
PR = {}
for r in load('bench_main.jsonl') + load('bench_main_seekerfix.jsonl') + load('bench_flamer_*.jsonl'):
    if r['set'] == 'profile':
        PR[(r.get('cf') or r['tree'], r['weapon'], r['level'], r['mask'], r['gap'], r['dx'])] = r
DX = [0, 20, 40, 60, 80, 100, 120]
P('## B1. Lateral damage profile, bare tier, main: delivered HP/s on a 10 px dummy at dx px to the side (columns), gap px ahead')
for l in [1, 3, 4, 6]:
    rows = []
    for w in W5:
        for g in [60, 120, 200]:
            r0 = [PR.get(('main', w, l, 'bare', g, dx)) for dx in DX]
            if None in r0: continue
            rows.append([SHORT[w], g] + [f"{r['deliveredTotal']:.0f}" for r in r0])
    P(f'**Lv{l}**')
    table(['plane', 'gap'] + [f'{dx}' for dx in DX], rows)

P('## B2. Fire Shark: emitted share core / flank (other = Hydra darts, Nova orbs, splits) from the S_120_0 cell')
rows = []
for m in ['bare', 'hydra3', 'nova3', 'dragon3']:
    row = [m]
    for l in range(1, 7):
        e = PR[('main', 'wpn_flamer', l, m, 120, 0)]['emitted']
        t = sum(e.values())
        row.append(f"{t:.0f}: {100 * e.get('core', 0) / t:.0f}/{100 * e.get('flank', 0) / t:.0f}/{100 * (t - e.get('core', 0) - e.get('flank', 0)) / t:.0f}")
    rows.append(row)
table(['mask'] + [f'Lv{l} (HP/s: core/flank/other %)' for l in range(1, 7)], rows)

P('## B3. Fire Shark redesign candidates, lateral profile at gap 120 px (dx columns), bare tier')
for l in [1, 3, 6]:
    rows = []
    for cf in ['main', 'flamerWide:s50old', 'flamerWide:w40', 'flamerWide:w50', 'flamerWide:w50f', 'flamerWide:w50wide', 'flamerWide:w60', 'flamerWide:w50s', 'flamerWide:w60s']:
        for g in [60, 120, 200]:
            r0 = [PR.get((cf, 'wpn_flamer', l, 'bare', g, dx)) for dx in DX]
            if None in r0: continue
            side = mean([r['deliveredTotal'] for r in r0[2:6]])
            rows.append([cf.replace('flamerWide:', ''), g] + [f"{r['deliveredTotal']:.0f}" for r in r0] + [f"{100 * side / max(1, r0[0]['deliveredTotal']):.0f}%"])
    P(f'**Lv{l}**')
    table(['variant', 'gap'] + [f'{dx}' for dx in DX] + ['mean(40..100)/centre'], rows)

# ---------------------------------------------------------------- waves
WV = load('waves_main_s1c1_*.jsonl') + load('waves_v07_s1c1.jsonl') + load('waves_fix_s1c1.jsonl') + load('waves_main_c2c3s2.jsonl') + load('waves_cf_*.jsonl')
agg = defaultdict(list)
for r in WV:
    key = (r['tree'] if not r.get('cf') else r['cf'], r['stage'], r['weapon'], r['level'], r['mask'], r['bot'])
    agg[key].append(r)


def wsum(key, field):
    rs = agg.get(key)
    if not rs: return None
    return mean([r[field] for r in rs])


P('## C1. Waves (spawns before the boss, fixed level, bare tier): HP-weighted kill % / delivered HP/s / leaked per run / mean live enemies — perfect bot')
for stage in ['sec_1_emerald_foothills', 'classic_s1']:
    rows = []
    for w in W5:
        row = [SHORT[w]]
        for l in range(1, 7):
            k = ('main', stage, w, l, 'bare', 'perfect')
            if k not in agg: row.append('-'); continue
            row.append(f"{wsum(k, 'hpKillPct'):.0f}% / {wsum(k, 'dmgPerSec'):.0f} / {wsum(k, 'leaked'):.0f} / {wsum(k, 'meanAlive'):.1f}")
        rows.append(row)
    k0 = ('main', stage, 'wpn_flamer', 1, 'bare', 'perfect')
    P(f"**{STAGE[stage]}** (HP inflow {wsum(k0, 'hpInPerSec'):.0f} HP/s)")
    table(['plane'] + [f'Lv{l}' for l in range(1, 7)], rows)


P('## C1h. Same, degraded "human" bot (12-tick input delay, +-24 px aim wander): HP-weighted kill % / leaked per run')
for stage in ['sec_1_emerald_foothills', 'classic_s1']:
    rows = []
    for w in W5:
        row = [SHORT[w]]
        for l in range(1, 7):
            k = ('main', stage, w, l, 'bare', 'human')
            row.append(f"{wsum(k, 'hpKillPct'):.0f}% / {wsum(k, 'leaked'):.0f}" if k in agg else '-')
        rows.append(row)
    P(f'**{STAGE[stage]}**')
    table(['plane'] + [f'Lv{l}' for l in range(1, 7)], rows)

P('## A3. Volt Wasp waves, bare tier, perfect bot: HP-weighted kill % v0.7 / main / main + steer fix (seeker missile hit %, main)')
for stage in ['sec_1_emerald_foothills', 'classic_s1']:
    rows = []
    for l in range(1, 7):
        a, b, c = [('%s' % t, stage, 'wpn_seeker', l, 'bare', 'perfect') for t in ['v07', 'main', 'main_fix']]
        vals = [wsum(k, 'hpKillPct') for k in (a, b, c)]
        mh = mean([r['missiles']['hitPct'] for r in agg.get(b, []) if r.get('missiles')]); ms = mean([r['missiles']['stalledPct'] for r in agg.get(b, []) if r.get('missiles')]); mo = mean([r['missiles']['hitsOnOtherThanLockPct'] for r in agg.get(b, []) if r.get('missiles')])
        rows.append([f'Lv{l}'] + ['-' if v is None else f'{v:.0f}' for v in vals] + [f'{mh:.0f} / {ms:.0f} / {mo:.0f}'])
    P(f'**{STAGE[stage]}**')
    table(['level', 'v0.7', 'main', 'main+fix', 'missiles (main): hit % / stalled % / hit a non-locked foe %'], rows)

P('## C2. Harder stages at par build (L3 bare, L4 1 OH, L5 2 OH, L6 4 OH): HP-weighted kill % perfect / human; leaked perfect / human')
for stage in ['classic_s2', 'classic_s3', 'sec_2_azure_armada']:
    rows = []
    for w in W5:
        row = [SHORT[w]]
        for l in range(3, 7):
            ks = [k for k in agg if k[0] == 'main' and k[1] == stage and k[2] == w and k[3] == l and (k[4] != 'bare' or l == 3)]
            kp = [k for k in ks if k[5] == 'perfect']; kh = [k for k in ks if k[5] == 'human']
            if not kp: row.append('-'); continue
            row.append(f"{wsum(kp[0], 'hpKillPct'):.0f}/{wsum(kh[0], 'hpKillPct'):.0f}% · {wsum(kp[0], 'leaked'):.0f}/{wsum(kh[0], 'leaked'):.0f}")
        rows.append(row)
    kk = [k for k in agg if k[0] == 'main' and k[1] == stage and k[5] == 'perfect']
    P(f"**{STAGE[stage]}** (HP inflow ~{mean([wsum(k, 'hpInPerSec') for k in kk]):.0f} HP/s)")
    table(['plane'] + [f'Lv{l}' for l in range(3, 7)], rows)

P('## C3. Keep-up sweep (human bot): all player damage x k. HP-weighted kill % / leaked. Reference = Classic stage one notch easier at the same level, k = 1')
for stage, ref, levels in [('sec_1_emerald_foothills', 'classic_s1', [2, 3]), ('sec_2_azure_armada', 'classic_s2', [3, 4])]:
    rows = []
    for w in W5:
        for l in levels:
            for fix in ([False, True] if w == 'wpn_seeker' else [False]):
                row = [SHORT[w] + (' +fix' if fix else ''), l]
                for kf in [1.0, 1.25, 1.5, 2.0]:
                    if kf == 1.0:
                        tree = 'main_fix' if fix else 'main'
                        ks = [k for k in agg if k[0] == tree and k[1] == stage and k[2] == w and k[3] == l and k[5] == 'human' and (k[4] != 'bare' or l == 3 or stage.startswith('sec_1'))]
                    else:
                        cfk = f'dmgK:all:{kf:g}'
                        ks = [k for k in agg if k[0] == cfk and k[1] == stage and k[2] == w and k[3] == l and k[5] == 'human']
                        ks = [k for k in ks if all((r.get('fix') in (True, '1')) == fix for r in agg[k])]
                    row.append(f"{wsum(ks[0], 'hpKillPct'):.0f}% / {wsum(ks[0], 'leaked'):.0f}" if ks else '-')
                rk = [k for k in agg if k[0] == ('main_fix' if fix else 'main') and k[1] == ref and k[2] == w and k[3] == l and k[5] == 'human' and (k[4] != 'bare' or l == 3 or ref == 'classic_s1')]
                row.append(f"{wsum(rk[0], 'hpKillPct'):.0f}% / {wsum(rk[0], 'leaked'):.0f}" if rk else '-')
                rows.append(row)
    P(f'**{STAGE[stage]} vs {STAGE[ref]}**')
    table(['plane', 'Lv', 'k=1', 'k=1.25', 'k=1.5', 'k=2', f'{STAGE[ref]} k=1'], rows)

P('## C4. Survival (human bot, real deaths, lives topped up): deaths per run / HP-weighted kill % / mean enemy bullets on screen')
SV = load('waves_cf_surv.jsonl') + load('waves_cf_survfix.jsonl')
sv = defaultdict(list)
for r in SV: sv[(r['stage'], r['level'], r['weapon'], r['fix'])].append(r)
rows = []
for stage in ['sec_1_emerald_foothills', 'classic_s2', 'sec_2_azure_armada']:
    for l in [3, 4]:
        row = [STAGE[stage], l]
        for w in W5:
            rs = sv.get((stage, l, w, False))
            row.append(f"{mean([r['deaths'] for r in rs]):.1f} / {mean([r['hpKillPct'] for r in rs]):.0f}% / {mean([r['meanBullets'] for r in rs]):.1f}" if rs else '-')
        rf = sv.get((stage, l, 'wpn_seeker', True))
        row.append(f"{mean([r['deaths'] for r in rf]):.1f} / {mean([r['hpKillPct'] for r in rf]):.0f}%" if rf else '-')
        rows.append(row)
table(['stage', 'Lv'] + [SHORT[w] for w in W5] + ['Wasp +fix'], rows)

# ---------------------------------------------------------------- bosses
BS = load('boss_*.jsonl')
bb = defaultdict(list)
for r in BS:
    bb[(r.get('cf') or r['tree'], r['stage'], r['weapon'], r['level'], 'bare' if r['mask'] == 'bare' else 'par')].append(r)
P('## D1. Boss Practice fight length (ticks, mean of 2 seeds; perfect bot, no bombs). Wasp: main / +live steer fix / +steer AND calibration-ghost fix')
rows = []
for stage in ['classic_s2', 'classic_s3', 'classic_s4', 'sec_1_emerald_foothills', 'sec_2_azure_armada']:
    for l in [3, 4, 5, 6]:
        for m in (['bare'] if l == 3 else ['bare', 'par']):
            g = lambda t, w: mean([r['bossTicks'] for r in bb.get((t, stage, w, l, m), [])])
            row = [STAGE[stage], l, m] + [f"{g('main', w):.0f}" for w in W5 if w != 'wpn_seeker']
            row += [f"{g('main', 'wpn_seeker'):.0f} / {g('main_fix', 'wpn_seeker'):.0f} / {g('main_fix2', 'wpn_seeker'):.0f}"]
            others = mean([g('main', w) for w in W5 if w != 'wpn_seeker'])
            row += [f"{g('main', 'wpn_seeker') / others:.2f} → {g('main_fix2', 'wpn_seeker') / others:.2f}"]
            rows.append(row)
table(['stage', 'Lv', 'kit', 'Fire Shark', 'Lancer', 'Shrike', 'Torch', 'Wasp main / fix / fix2', 'Wasp ÷ mean(others)'], rows)

P('## D2. Boss bisect: geometric-mean fight length vs v0.7 (same fixed builds, 35 cells x 2 seeds per plane)')
rows = []
for w in W5:
    row = [SHORT[w]]
    for t in ['r1', 'r2', 'r21', 'r22', 'main']:
        rat = []
        for k, rs in bb.items():
            if k[0] == t and k[2] == w:
                v = bb.get(('v07',) + k[1:])
                if v: rat.append(mean([r['bossTicks'] for r in rs]) / mean([r['bossTicks'] for r in v]))
        row.append(f'{st.geometric_mean(rat):.3f} ({min(rat):.2f}-{max(rat):.2f})' if rat else '-')
    rows.append(row)
table(['plane', 'R1 dd5a620', 'R2 fa440da', 'R2.1 acd27e1', 'R2.2 2cd50b5', 'main'], rows)

P('## B4. Fire Shark redesign candidates in play: waves (HP-weighted kill % / leaked, human bot) and bosses (ticks, par kit)')
VAR = ['main', 'flamerWide:w40', 'flamerWide:w50', 'flamerWide:w50wide', 'flamerWide:w60', 'flamerWide:w50s', 'flamerWide:w60s']
rows = []
for stage in ['sec_1_emerald_foothills', 'classic_s1']:
    for l in range(1, 7):
        row = [STAGE[stage], l]
        for v in VAR:
            ks = [k for k in agg if k[0] == v and k[1] == stage and k[2] == 'wpn_flamer' and k[3] == l and k[4] == 'bare' and k[5] == 'human']
            row.append(f"{wsum(ks[0], 'hpKillPct'):.0f}% / {wsum(ks[0], 'leaked'):.0f}" if ks else '-')
        rows.append(row)
table(['stage', 'Lv'] + [v.replace('flamerWide:', '') for v in VAR], rows)
rows = []
for stage in ['classic_s2', 'sec_2_azure_armada']:
    for l in [3, 4, 5, 6]:
        m = 'bare' if l == 3 else 'par'
        row = [STAGE[stage], l]
        for v in VAR:
            rs = bb.get((v, stage, 'wpn_flamer', l, m))
            row.append(f"{mean([r['bossTicks'] for r in rs]):.0f}" if rs else '-')
        rows.append(row)
table(['boss', 'Lv'] + [v.replace('flamerWide:', '') for v in VAR], rows)


P('## C5. Required single-target DPS to keep up (human bot): mean HP-weighted kill % binned by the build\'s bench delivered DPS on a stationary target 120 px ahead (all weapons, all k, Wasp only with steer fix or overhaul)')
BS1 = {}
for r in load('bench_main.jsonl') + load('bench_main_seekerfix.jsonl'):
    if r['set'] == 'single': BS1[(r['tree'], r['weapon'], r['level'], r['mask'], r['scen'])] = r
bins = defaultdict(lambda: defaultdict(list))
inflow = defaultdict(list)
for r in WV:
    if r['bot'] != 'human' or 'flamerWide' in (r.get('cf') or '') or 'wpn_seeker:' in (r.get('cf') or '') or r.get('god') is False: continue
    cf = r.get('cf') or ''
    kf = float(cf.split(':')[2]) if cf.startswith('dmgK:all') else 1.0
    fix = r.get('fix') in (True, '1')
    if r['weapon'] == 'wpn_seeker' and not fix and r['mask'] == 'bare': continue
    b = BS1.get(('main_fix' if fix else 'main', r['weapon'], r['level'], r['mask'], 'S_120_0')) or BS1.get(('main', r['weapon'], r['level'], r['mask'], 'S_120_0'))
    if not b: continue
    bins[r['stage']][min(800, int(b['deliveredTotal'] * kf // 100) * 100)].append(r['hpKillPct'])
    inflow[r['stage']].append(r['hpInPerSec'])
BINS = [100, 200, 300, 400, 500, 600, 700, 800]
rows = []
for stage in ['classic_s1', 'classic_s2', 'classic_s3', 'sec_1_emerald_foothills', 'sec_2_azure_armada']:
    rows.append([STAGE[stage], f'{mean(inflow[stage]):.0f}'] + [f'{mean(bins[stage][b]):.0f}% (n{len(bins[stage][b])})' if bins[stage][b] else '-' for b in BINS])
table(['stage', 'HP inflow/s'] + [f'{b}-{b + 99}' if b < 800 else '800+' for b in BINS], rows)

P('## A4. Derived time-to-kill (s) = mean spawn HP in Core S1 / bench delivered DPS (bare tier; stationary 120 px ahead / moving fighter). Not a per-type measurement: it ignores hit radius and approach paths.')
HPS = {}
for r in WV:
    if r['stage'] == 'sec_1_emerald_foothills' and r.get('byType'):
        for t, v in r['byType'].items(): HPS.setdefault(t, v['hp'])
TYPES = ['enemy_scout_fighter', 'enemy_flank_interceptor', 'enemy_light_tank', 'enemy_missile_corvette', 'enemy_heavy_tank', 'enemy_heavy_gunship']
rows = []
for l in [1, 3, 6]:
    for w in W5:
        b, m = BS1[('main', w, l, 'bare', 'S_120_0')]['deliveredTotal'], BS1[('main', w, l, 'bare', 'MOV')]['deliveredTotal']
        rows.append([f'Lv{l}', SHORT[w]] + [f"{HPS[t] / b:.2f} / {HPS[t] / m:.1f}" if b > 0 else f"∞ / {HPS[t] / m:.1f}" for t in TYPES])
table(['Lv', 'plane'] + [f"{t.replace('enemy_', '')} ({HPS[t]} HP)" for t in TYPES], rows)

open(os.path.join(OUT, 'tables.md'), 'w').write('\n'.join(lines) + '\n')
print('\n'.join(lines))
