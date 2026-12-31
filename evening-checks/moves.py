"""moves.py OLD NEW: a night's moves in earnings and equity as filed, held against the lists of #648 and #649."""
import csv, gzip, json, os, sqlite3, sys
HERE = os.path.dirname(os.path.abspath(__file__))
rows = lambda name: list(csv.DictReader(open(os.path.join(HERE, name))))
taken = {(r['symbol'], r['quarter']): float(r['given']) for r in rows('q4-taken.csv')}
moves = {(r['symbol'], r['year_end']): r for r in rows('equity-moves.csv')}
letters = {r['symbol']: (r['letter_before'], r['letter_after']) for r in rows('equity-moves.csv')}
uncounted = set(open(os.path.join(HERE, 'equity-not-counted.txt')).read().split())
rated = {r['symbol']: r for r in rows('q4-ratings.csv')}

def load(folder):
    db = sqlite3.connect(f'file:{folder}/companies.sqlite?mode=ro', uri=True)
    return {s: (f.split(' ', 1)[1] if f else '', json.loads(d), json.loads(o) if o else None)
            for s, f, d, o in db.execute('SELECT symbol, filed, data, older FROM companies WHERE data IS NOT NULL')}
A, B = load(sys.argv[1]), load(sys.argv[2])
filed = {s for s in A.keys() & B.keys() if A[s][0] != B[s][0]}

def quarters(one):
    _, d, o = one
    q = {e: (x, False) for e, x in zip(o['quarters']['end'], o['quarters']['eps'])} if o else {}
    return q | {p['end']: (p['eps'], bool(p.get('epsGiven'))) for p in d['quarters']}
def show(title, found, most=60):
    print(f'\n## {title}: {len(found)}')
    for f in found[:most]: print('  ', *f)
    if len(found) > most: print('   ... and', len(found) - most)
differ = lambda x, y: (x is None) != (y is None) or (x is not None and abs(x - y) > 5e-5)

print('companies', len(A), '->', len(B), '| gone', *sorted(A.keys() - B.keys()), '| new', *sorted(B.keys() - A.keys()))
print('with a new filing or split:', len(filed), *sorted(filed))
given, other, off, missing = [], [], [], []
for s in sorted(A.keys() & B.keys()):
    a, b = quarters(A[s]), quarters(B[s])
    for e in sorted(a.keys() & b.keys()):
        x, (y, isGiven) = a[e][0], b[e]
        want = taken.get((s, e))
        if want is not None:
            if y is None or abs(y - want) > 5e-5: (missing if not differ(x, y) else off).append((s, e, x, '->', y, 'list says', want, 'new filing' if s in filed else ''))
        elif differ(x, y): (given if isGiven else other).append((s, e, x, '->', y, 'new filing' if s in filed else ''))
print('on the list and as it says:', len(taken) - len(off) - len(missing) - sum(k[0] not in B for k in taken))
print('marked as given in all:', sum(bool(p.get('epsGiven')) for _, d, _ in B.values() for p in d['quarters']))
show('On the list, moved to another figure', off); show('On the list, not taken', missing)
show('Given, not on the list', given)
show('EPS MOVED WITHOUT BEING GIVEN, no new filing', [r for r in other if not r[-1]]); show('the same with a new filing', [r for r in other if r[-1]])
gone = [(s, e, a[e][0]) for s in sorted(A.keys() & B.keys()) for a, b in [(quarters(A[s]), quarters(B[s]))] for e in sorted(a) if a[e][0] is not None and b.get(e, (None,))[0] is None]
show('EPS there and gone', gone)

equity = lambda one: {y['end']: y['equity'] for y in one[1].get('annuals') or []} 
good, wrong, un, new, odd = 0, [], [], [], []
for s in sorted(A.keys() & B.keys()):
    a, b = equity(A[s]), equity(B[s])
    for e in sorted(a.keys() & b.keys()):
        w = moves.get((s, e))
        if w:
            want = float(w['equity_after']) if w['equity_after'] else None
            if not differ(b[e], want): good += 1
            else: wrong.append((s, e, a[e], '->', b[e], 'list says', want, 'new filing' if s in filed else ''))
        elif differ(a[e], b[e]): (un if s in uncounted else new if s in filed else odd).append((s, e, a[e], '->', b[e]))
print('\nequity on the list and as it says:', good, 'of', len(moves))
show('On the list, another equity', wrong); show('Equity of the 251', un, 150); show('Equity, new filing', new); show('EQUITY OUTSIDE THE LISTS', odd)

ranks = lambda f: json.loads(gzip.open(f + '/ratings.json.gz').read())['grades']['ranks']
R, S = ranks(sys.argv[1]), ranks(sys.argv[2])
of = lambda X, s, k: (X.get(s) or {}).get(k)
e = [(s, of(R, s, 'earnings'), '->', of(S, s, 'earnings'), f"list {rated[s]['eps_rating_before']} > {rated[s]['after']}" if s in rated else 'not listed', 'new filing' if s in filed else '')
     for s in sorted(R.keys() & S.keys()) if of(R, s, 'earnings') != of(S, s, 'earnings')]
show('EPS Ratings that moved', e, 0)
show('of these by more than 2 and not listed, without a new filing', [r for r in e if r[4] == 'not listed' and not r[5] and (None in (r[1], r[3]) or abs(r[1] - r[3]) > 2)])
show('listed, but elsewhere by more than 1', [(s, of(S, s, 'earnings'), 'list', r['after']) for s, r in rated.items() if of(S, s, 'earnings') is None or abs(of(S, s, 'earnings') - int(r['after'])) > 1])
key = sys.argv[3] if len(sys.argv) > 3 else 'business'
l = [(s, of(R, s, key), '->', of(S, s, key), f'list {letters[s]}' if s in letters else '251' if s in uncounted else 'new filing' if s in filed else 'NOT LISTED')
     for s in sorted(R.keys() & S.keys()) if of(R, s, key) != of(S, s, key)]
show(f'Letters ({key}) that moved', l, 120)
