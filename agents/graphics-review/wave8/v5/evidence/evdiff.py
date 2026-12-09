# Throwaway: compare pre-R2 vs R2 authored spawn events (dumped by events.exp.ts).
import json, sys, collections
B=[json.loads(l) for l in open(sys.argv[1])]; A=[json.loads(l) for l in open(sys.argv[2])]
def grp(rows):
    d=collections.defaultdict(list)
    for r in rows: d[r['g']].append(r)
    return d
gb,ga=grp(B),grp(A)
changed=0; shifts=[]; reorder=[]; formation=[]; overrun=[]; idswap=[]; capped=[]; per=collections.Counter()
for g in ga:
    b,a=gb[g],ga[g]
    if len(a)!=len(b): print('COUNT CHANGE',g); continue
    # match by (id,ei) else by id multiset
    ch=[(x,y) for x,y in zip(b,a) if x['at']!=y['at'] or x['id']!=y['id']]
    for x,y in ch:
        changed+=1; per[g.split('#')[0]]+=1
        if x['id']!=y['id']: idswap.append((g,x['id'],x['at'],y['id'],y['at']))
        else: shifts.append(y['at']-x['at'])
    def order(rows): return [r['id']+':'+str(r['ei']) for r in sorted(rows,key=lambda r:(r['at'],r['ei']))]
    ob,oa=order(b),order(a)
    if ob!=oa and not a[0]['scroll']:
        reorder.append((g,[ (r['id'].replace('enemy_',''),r['at']) for r in sorted(b,key=lambda r:(r['at'],r['ei']))],[(r['id'].replace('enemy_',''),r['at']) for r in sorted(a,key=lambda r:(r['at'],r['ei']))]))
    fb=collections.defaultdict(list); fa=collections.defaultdict(list)
    for x,y in zip(b,a):
        if x['f']: fb[x['f']].append(x['at']); fa[y['f']].append(y['at'])
    for f in fa:
        rb=[t-min(fb[f]) for t in fb[f]]; ra=[t-min(fa[f]) for t in fa[f]]
        if rb!=ra: formation.append((g,f,fb[f],fa[f]))
    for y in a:
        if y['dur']>0 and not y['scroll']:
            end=y['at']+(y['n']-1)*y['sp']
            if end>=y['dur']: overrun.append((g,y['id'],y['at'],end,y['dur']))
        if not y['scroll'] and not y['coop'] and y['L']>y['at']: capped.append((g,y['id'],y['at'],y['L']))
print('changed events',changed, dict(per)); 
if shifts: print('shift min/max/mean',min(shifts),max(shifts),sum(shifts)/len(shifts),'negative',sum(s<0 for s in shifts))
print('id swaps',len(idswap)); [print('  ',s) for s in idswap]
print('reordered groups',len(reorder))
for r in reorder: print('  ',r[0]); print('     before',r[1]); print('     after ',r[2])
print('formation relative-offset changes',len(formation)); [print('  ',f) for f in formation]
print('fixed-segment overruns (last member at >= duration)',len(overrun)); [print('  ',o) for o in overrun]
print('capped member0 (L>at, non-scroll, non-coop)',len(capped)); [print('  ',c) for c in capped[:20]]
