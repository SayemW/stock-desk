"""figures.py OLD NEW: what a night changed in adjusted EPS, growth over three years and EPS Ratings."""
import collections, datetime as D, gzip, json, sys

def load(folder):
    return json.loads(gzip.open(folder + '/ratings.json.gz').read())

old, new = load(sys.argv[1]), load(sys.argv[2])
A, B = old['adjusted'], new['adjusted']
RA, RB = old['grades']['ranks'], new['grades']['ranks']
SPLIT = set('LABT AUUD MYND OPTT OGEN AKAN FRGT MYSZ SMX ELAB AIDX BOXL DUO FFAI JEM KTTA MIRA SEGG SES'.split())
FUNDS = 'APO ARES BAM BX CG KKR OWL PS STEP TPG'.split()
LENDERS = 'ABR ACRE ARR CMTG FBRT LFT TRTX RMR'.split()
# quarter to September 2026 (now, year before), and the EPS Rating expected
WANT = dict(APO=(2.07, 2.17, 22), ARES=(1.26, 1.19, 77), BAM=(.47, .41, 63), BX=(1.32, 1.52, 58), CG=(1.12, .96, 58),
            KKR=(1.78, 1.41, 87), OWL=(.24, .22, 62), PS=(.12, .14, 6), STEP=(.66, .54, 73), TPG=(None, None, 78),
            ABR=(None, None, 5), ACRE=(.12, None, 40), ARR=(.71, None, 12), CMTG=(None, None, 12), FBRT=(-.02, .22, 16),
            LFT=(-.13, None, 4), TRTX=(.07, .23, 20), RMR=(None, None, 8))
rank = lambda R, s: (R.get(s) or {}).get('earnings')
parts = lambda R, s: (R.get(s) or {}).get('adjusted', [])

print('day', old['day'], '->', new['day'], '| companies with adjusted', len(A), '->', len(B))
print('\n## Funds and lenders')
for s in FUNDS + LENDERS:
    q = (B.get(s) or {}).get('quarters', [])
    first = q[0] if q else None
    w = WANT[s]
    got = (first[2], first[3]) if first else (None, None)
    said = '' if w[0] is None else (' as expected' if got == w[:2] else f' EXPECTED {w[:2]}')
    print(f"{s:5} {first[0] if first else '-':10} {got}{said} | rating {rank(RA, s)} -> {rank(RB, s)} (expected {w[2]}) | "
          f"{parts(RB, s)} | growth {json.dumps((B.get(s) or {}).get('growth'))[:160]}")

print('\n## Growth over three years')
ga, gb = ({s for s, x in X.items() if x.get('growth') is not None} for X in (A, B))
print('had', len(ga), 'has', len(gb), '| new', len(gb - ga), '| gone', len(ga - gb))
print('new :', *sorted(gb - ga))
print('gone:', *sorted(ga - gb))
print('asked for:', {s: (s in gb, rank(RA, s), rank(RB, s)) for s in ('TTI', 'TSLX', 'BLMN', 'WT')})
print('changed:', *[f"{s} {json.dumps(A[s]['growth'])[:90]} -> {json.dumps(B[s]['growth'])[:90]}" for s in sorted(ga & gb)
                    if json.dumps(A[s]['growth']) != json.dumps(B[s]['growth'])][:40], sep='\n  ')

print('\n## Figures')
def figures(x):
    return {('Y' if k == 'years' else 'Q', v[0]): v for k in ('quarters', 'older', 'years') for v in (x or {}).get(k, [])}
out = collections.defaultdict(list)
for s in sorted(A.keys() | B.keys()):
    a, b = figures(A.get(s)), figures(B.get(s))
    for k in sorted(a.keys() | b.keys()):
        x, y = a.get(k), b.get(k)
        kind = ('lost' if not y else 'came' if not x else 'changed' if x[2] != y[2] else
                'year before' if x[3] != y[3] else 'same')
        out[kind].append((s, k, x and x[2:4], y and y[2:4]))
for kind, rows in out.items():
    print(kind, len(rows), 'at', len({r[0] for r in rows}))
for kind in ('lost', 'changed', 'year before', 'came'):
    rows = [r for r in out[kind] if r[0] not in SPLIT]
    print(f'\n### {kind}, without the split ones: {len(rows)} at {len({r[0] for r in rows})}')
    for s, k, x, y in rows[:400]:
        print(' ', s, *k, x, '->', y)

print('\n## EPS Ratings that moved by 10 or more')
moved = [(s, rank(RA, s), rank(RB, s)) for s in sorted(RA.keys() & RB.keys())
         if rank(RA, s) is not None and rank(RB, s) is not None and abs(rank(RA, s) - rank(RB, s)) >= 10]
print(len(moved), *[f"{s}{'*' if s in SPLIT else ''} {a}->{b}" for s, a, b in moved], sep='\n  ')
print('rating lost:', *[s for s in RA if rank(RA, s) is not None and rank(RB, s) is None])
print('rating came:', *[s for s in RB if rank(RB, s) is not None and rank(RA, s) is None])
