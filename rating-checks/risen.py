# Stocks whose 12-month RS Rating rose by 45 or more since the week before: a split that nobody lists looks like that. usage: python3 -I risen.py DIR
import json,sys
R=json.load(open(sys.argv[1]+'/ratings.json'));P=R['prices'];week=P['prior'][0]
known={x['symbol'] for k in('splits','open') for x in R['found'][k]}
print('against',week['date'])
for s,v in sorted(P['ratings'].items()):
  a,b=week['ranks'].get(s),v['months12']
  if a is not None and b is not None and b-a>=45: print(s,a,'>',b,'known as a jump' if s in known else 'LOOK at its daily prices')
