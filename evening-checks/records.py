"""records.py OLD NEW [SYMBOL...]: which companies lost or got all their figures, and whose share count is from an older day; or some companies in full.

OLD and NEW are folders with ratings.json.gz and companies.sqlite (unzipped) of two releases of the day's data."""
import gzip, json, sqlite3, sys

def load(folder):
    rows = sqlite3.connect(folder + '/companies.sqlite').execute('select symbol, outcome, filed, data from companies')
    return {s: (outcome, filed or '', json.loads(data) if data else {}) for s, outcome, filed, data in rows}

def ranks(folder):
    return json.loads(gzip.open(folder + '/ratings.json.gz').read())['grades']['ranks']

old, new, *asked = sys.argv[1:]
A, B = load(old), load(new)
if asked:
    grades = {old: ranks(old), new: ranks(new)}
    for s in asked:
        for folder, X in ((old, A), (new, B)):
            outcome, filed, x = X.get(s, ('not there', '', {}))
            print(s, folder, outcome, filed[:90], json.dumps(grades[folder].get(s)))
            for what in ('quarters', 'years'):
                print('   ', what, [(q['end'], q['eps'], q['sales']) for q in x.get(what, [])])
            print('    shares', x.get('shares'), x.get('counts', [])[-3:])
    sys.exit()

has = lambda x: bool(x.get('quarters') or x.get('years'))
both = sorted(A.keys() & B.keys())
print('lost all figures:', *[s for s in both if has(A[s][2]) and not has(B[s][2])])
print('got figures     :', *[s for s in both if has(B[s][2]) and not has(A[s][2])])
print('newest quarter older:', *[s for s in both if A[s][2].get('quarters') and B[s][2].get('quarters') and A[s][2]['quarters'][-1]['end'] > B[s][2]['quarters'][-1]['end']])
print('newest share count from an older day (as in the file; the app puts one a thousandfold off right by itself):')
for s in both:
    x, y = A[s][2].get('counts') or [], B[s][2].get('counts') or []
    if x and y and x[-1]['from'] > y[-1]['from']:
        print('  ', s, x[-1], '->', y[-1])
