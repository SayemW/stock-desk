import {readFileSync,readdirSync} from 'node:fs'; const R="/home/agent/openherd/glad-sprout-12/";
const {salesOf:o}=await import(R+'labels/src/server/sales.ts'),{salesByLabel:n}=await import(R+'labels/src/server/labels.ts'),{currencyOf}=await import(R+'labels/src/server/facts.ts');
const m=(x:any)=>x==null?'-':(x/1e6).toFixed(Math.abs(x)<1e7?2:0); let same=0; const kind=(d:any)=>d.facts?.['us-gaap']?.NoninterestIncome?'bank':'';
for(const f of readdirSync(R+'kept/sec/facts')){const d=JSON.parse(readFileSync(R+'kept/sec/facts/'+f,'utf8')),c=currencyOf(d); const mp=(l:any[])=>new Map(l.filter(v=>v.start>='2020').map(v=>[v.start+' '+v.end,v.val])); const a=mp(o(d,c)),b=mp(n(d,c));
 const ks=[...new Set([...a.keys(),...b.keys()])].filter(k=>a.get(k)!==b.get(k)).sort(); if(!ks.length){same++;continue;} const ys=ks.filter(k=>Date.parse(k.slice(11))-Date.parse(k.slice(0,10))>300*864e5);
 console.log(f.slice(0,-5),kind(d),c==='USD'?'':c,`${ks.length} of ${new Set([...a.keys(),...b.keys()]).size}:`,(ys.length?ys:ks).slice(-3).map(k=>k.slice(2,7)+'/'+k.slice(13,18)+' '+m(a.get(k))+' > '+m(b.get(k))).join(', '));}
console.log('same',same);
