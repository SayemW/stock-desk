// A trial, not for main: counts odd and moved company figures in releases. Put each release's companies.sqlite in a folder beside this file: n22, n23, f23.
import {DatabaseSync} from 'node:sqlite';
const load=(d:string)=>{const db=new DatabaseSync(`${import.meta.dirname}/${d}/companies.sqlite`,{readOnly:true});return new Map((db.prepare("select symbol,data,filed from companies where outcome='ok'").all() as any[]).map(r=>[r.symbol,{c:JSON.parse(r.data),basis:String(r.filed).split(' ').slice(1).join(' ')}]));};
const DAY=864e5,gap=(a:string,b:string)=>Math.abs(Date.parse(a)-Date.parse(b))/DAY;
type F=Map<string,Set<string>>; const NAMES=['LICN','PFSI','BETR','TYGO','CHYM','UPC','IONQ'];
function standing(n:any){const f:F=new Map(),add=(k:string,s:string)=>f.set(k,(f.get(k)??new Set()).add(s));
 for(const [s,{c}] of n){ for(const [kind,l] of [['q',c.quarters],['y',c.years]] as any){ const v=l.filter((p:any)=>p.sales>0);
   for(let i=1;i<v.length-1;i++){const a=v[i-1],b=v[i],d=v[i+1]; if(gap(a.end,b.end)>400||gap(b.end,d.end)>400)continue; const lo=Math.min(a.sales,d.sales),hi=Math.max(a.sales,d.sales); if(hi/lo<5&&(b.sales>10*hi||b.sales<lo/10)&&Math.max(hi,b.sales)>5e6)add('sales 10x off both neighbours, '+kind,s);}
   const e=v.at(-1),p=v.at(-2); if(e&&p&&(e.sales>20*p.sales||e.sales<p.sales/20)&&Math.max(e.sales,p.sales)>5e6)add('newest sales 20x off the one before, '+kind,s);
   for(const p of l.slice(kind==='q'?-4:-2)){ if(p.margin==null||p.sales==null||p.eps==null)continue; const prof=p.common??p.margin*p.sales/100; if(p.eps>0&&prof<0&&Math.abs(p.margin)>1)add('gain a share beside a loss, last '+(kind==='q'?'4 quarters':'2 years')+(p.epsDerived?' (worked out)':' (filed)'),s);} }
  for(const y of c.years)if(y.sales>1e6&&c.quarters.some((q:any)=>q.end===y.end&&q.sales===y.sales))add('a year the same as its last quarter',s);
  for(const y of c.years.slice(-2)){const q=c.quarters.filter((x:any)=>x.sales!=null&&x.start>=y.start&&x.end<=y.end); if(q.length===4&&y.sales>0){const t=q.reduce((a:number,x:any)=>a+x.sales,0); if(Math.abs(t/y.sales-1)>.5)add('four quarters half off their year',s);}}
 } return f;}
function moved(o:any,n:any){const f:F=new Map(),add=(k:string,s:string)=>f.set(k,(f.get(k)??new Set()).add(s));
 for(const [s,b] of n){const a=o.get(s); if(!a){add('newly there',s);continue;} const same=a.basis===b.basis;
  const key=(p:any)=>p.start+p.end, was=new Map([...a.c.quarters,...a.c.years].map((p:any)=>[key(p),p])); const w=same?' without a new report':' with a new report';
  for(const p of [...b.c.quarters,...b.c.years]){const x:any=was.get(key(p)); if(!x)continue; if(x.sales>0&&p.sales!=null&&(p.sales/x.sales>1.5||p.sales/x.sales<1/1.5))add('past sales moved over 1.5x'+w,s); if(x.eps!=null&&p.eps!=null&&Math.abs(p.eps-x.eps)>Math.max(.05,.25*Math.abs(x.eps)))add('past EPS moved over 25%'+w,s); if(x.sales!=null&&p.sales==null)add('past sales gone'+w,s);if(x.eps!=null&&p.eps==null)add('past EPS gone'+w,s);}
  const l=a.c.quarters.at(-1); if(l&&!b.c.quarters.some((q:any)=>gap(q.end,l.end)<20))add('newest quarter gone',s);}
 for(const s of o.keys())if(!n.has(s))add('company gone',s); return f;}
const show=(t:string,f:F)=>{console.log('\n## '+t);for(const [k,s] of [...f].sort())console.log(`${k}: ${s.size}  ${NAMES.filter(x=>s.has(x)).join(',')} | ${[...s].slice(0,8).join(' ')}`);console.log('companies in all',new Set([...f.values()].flatMap(s=>[...s])).size);};
const A=load('n22'),B=load('n23'),C=load('f23'); show('standing 22',standing(A));show('standing 23',standing(B));show('standing forced',standing(C));show('22>23',moved(A,B));show('23>forced (READING changed)',moved(B,C));
