# release A against B: ratings, letters, EPS by what changed underneath. usage: python3 -I compare.py DIR-A DIR-B
import json,sys,sqlite3
H=''
a,b=sys.argv[1:3]
A,C=(json.load(open(H+d+'/ratings.json')) for d in(a,b))
def rows(d):
  c=sqlite3.connect('file:'+d+'/companies.sqlite?mode=ro',uri=True)
  return {s:(f,json.loads(x) if x else {}) for s,f,x in c.execute('select symbol,filed,data from companies')}
O,N=rows(a),rows(b)
def eps(d,t): return {q['end'][:7]:q.get('eps') for q in d.get(t) or []}
def adj(R,s): return {t+q[0][:7]:q[2] for t in('quarters','older','years') for q in (R['adjusted'].get(s)or{}).get(t)or[]}
def why(s):
  if s not in O or s not in N: return 'only one'
  (f,o),(g,n)=O[s],N[s]; w=[]
  if f!=g: w.append('new report')
  e=lambda d:(eps(d,'quarters'),eps(d,'years'))
  if e(o)!=e(n): w.append('eps')
  if adj(A,s)!=adj(C,s): w.append('adj')
  return '+'.join(w) or 'none'
x,y=A['grades']['ranks'],C['grades']['ranks']
print('symbols',len(x),len(y),'gone',sorted(set(x)-set(y)),'new',sorted(set(y)-set(x)))
for k in('earnings','business'):
  print(k,'rated',sum(v.get(k) is not None for v in x.values()),sum(v.get(k) is not None for v in y.values()))
  m=[(s,x[s].get(k),y[s].get(k)) for s in x if s in y and x[s].get(k)!=y[s].get(k)]
  L={}
  for z in m: L.setdefault(why(z[0]),[]).append(z)
  for w,l in sorted(L.items()):
    far=[z for z in l if None in z or k=='business' or abs(z[1]-z[2])>=(2 if w=='none' else 5)]
    print(' ##',w,'moved',len(l),'far',len(far),', '.join('%s %s>%s'%z for z in sorted(far,key=lambda z:-abs((z[1] or 0)-(z[2] or 0)) if k=='earnings' and None not in z else 0)))
