import { othersThanGiven } from "../src/shared/fourth-quarters.ts"; import { DatabaseSync } from "node:sqlite"; import { readFileSync } from "node:fs";
import { epsChangeFrom } from "../src/shared/series.ts"; import { takeAdjusted } from "../src/server/adjusted-release.ts"; import { companyGrades } from "../src/server/company-grades.ts"; import { estimated } from "../src/shared/eps-estimate.ts";
const n=(x:string)=>x===""?null:+x,D=(a:string,b:string)=>Math.abs(+new Date(a)-+new Date(b))/864e5;
const L=readFileSync(process.argv[2]!,"utf8").trim().split("\n").slice(1).map(l=>{const c=l.split(",");return{s:c[0]!,q:c[1]!,from:c[2]!,w:+c[3]!,g:+c[4]!,fy:n(c[5]!),t:c[6],y:n(c[7]!),b:n(c[8]!)}});
const same=(a:number|null,b:number|null)=>a!==null&&b!==null&&Math.abs(a-b)<.00501,near=(l:any)=>Math.abs(l.g-l.w)<=Math.max(.03,.1*Math.abs(l.w))+1e-9;
const by=Map.groupBy(L,l=>l.s+" "+l.q);
let pick:Record<string,(ls:any[])=>any>={
 year:ls=>ls.find(l=>same(l.y,l.fy)),
 "year, else near where no year is found":ls=>ls.find(l=>same(l.y,l.fy))??(ls.some(l=>l.y!==null&&l.fy!==null)?undefined:ls.find(near)),
};
const R=JSON.parse(readFileSync(`${process.argv[3]}/ratings.json`,"utf8"));takeAdjusted(R.adjusted);
const all=(new DatabaseSync(`${process.argv[3]}/companies.sqlite`,{readOnly:true}).prepare("select data from companies where data is not null").all() as any[]).map(r=>JSON.parse(r.data)).map((c:any)=>estimated(c,c)) as any[];
const blank=new Set<string>(Object.entries(R.grades.unrated).filter(([,w])=>String(w).includes("blank-check")).map(([s])=>s));
const now=companyGrades(all,R.day,undefined,blank).ranks as any;
const comp=new Map(all.map(c=>[c.symbol,c]));let refused:any[]=[];
pick={"year and (near or profit agrees)":ls=>{const t=ls.find(l=>same(l.y,l.fy));if(!t)return;const o=othersThanGiven(comp.get(t.s).quarters,[{quarter:t.q,official:{now:t.g,before:null}}] as any).find(o=>o.end===t.q);if(o&&!o.isTaken){refused.push(`${t.s} ${t.q} ${t.w}/${t.g}`);return}return t}};
for(const [name,p] of Object.entries(pick)){
 const take=new Map<string,any[]>();let taken=0;for(const[,ls]of by){const o=[...ls].sort((a,b)=>+(b.from==="later")-+(a.from==="later")),t=p(o);if(t){taken++;(take.get(t.s)??take.set(t.s,[]).get(t.s)!).push(t)}}
 let moved=0,g5=0,sums=0,s5=0,flips=0;const sizes:any={},cos=new Set,mv:any[]=[],gr:any[]=[],su:any[]=[];
 const neu=all.map(c=>{const ts=take.get(c.symbol);if(!ts)return c;
  const q=c.quarters.map((x:any)=>{const t=ts.find(t=>t.q===x.end);if(!t||x.eps===null||Math.abs(t.g-x.eps)<.005)return x;moved++;cos.add(c.symbol);const d=Math.abs(t.g-x.eps),k=d<=.0101?"1c":d<=.0301?"2-3c":d<=.1?"4-10c":"more";sizes[k]=(sizes[k]??0)+1;if(Math.sign(t.g)*Math.sign(x.eps)<0)flips++;mv.push([c.symbol,x.end,x.eps,t.g,d/Math.max(.05,Math.abs(x.eps))]);return{...x,eps:t.g}});
  q.forEach((x:any,i:number)=>{const b=q.find((y:any)=>Math.abs(D(x.end,y.end)-364.5)<=11&&y.end<x.end);if(!b||(x===c.quarters[i]&&b===c.quarters.find((y:any)=>y.end===b.end)))return;const e=epsChangeFrom(x.eps,b.eps) as any;const v=typeof e==="object"&&e!==null?(e.epsChange??e.change??null):e;const old=x.epsChange;const{epsFromLoss:_,...rest}=x;q[i]={...rest,...e};if(old!=null&&v!=null&&Math.abs(old-v)>=5){g5++;gr.push([c.symbol,x.end,Math.round(old),Math.round(v)])}});
  const last=c.quarters.length-1,d=c.quarters[last]?.epsDerived?0:c.quarters.reduce((t:number,x:any,i:number)=>t+(i>last-4?(q[i].eps??0)-(x.eps??0):0),0);
  const put=(t:any)=>t?.eps&&d?{...t,eps:{...t.eps,now:t.eps.now+d}}:t;if(c.trailing?.eps&&Math.abs(d)>.0051){sums++;const a=c.trailing.eps.now;if(Math.abs(d)>.05*Math.abs(a)){s5++;su.push([c.symbol,+a.toFixed(2),+(a+d).toFixed(2),Math.abs(d/a)])}}
  return{...c,quarters:q,trailing:put(c.trailing),trailing5:put(c.trailing5)}});
 const then=companyGrades(neu,R.day,undefined,blank).ranks as any;let up=0,down=0,one=0,letters=0;const big:any[]=[];
 for(const c of neu){const a=now[c.symbol]?.earnings??null,b=then[c.symbol]?.earnings??null;if(now[c.symbol]?.business!==then[c.symbol]?.business)letters++;if(a===b)continue;if(a===null||b===null){big.push([99,c.symbol,a,b]);continue}b>a?up++:down++;if(Math.abs(a-b)===1)one++;else big.push([Math.abs(a-b),c.symbol,a,b])}
 console.log("\n=====",name,{taken,moved,companies:cos.size,sizes,flips,growth5:g5,sums,sums5:s5,ratings:{up,down,byOne:one,letters}});
 console.log("REFUSED",refused.length,refused.join("; "));
 console.log("RATINGS",big.sort((a,b)=>b[0]-a[0]).map(b=>`${b[1]} ${b[2]}>${b[3]}${R.adjusted[b[1]]?"*":""}`).join(", "));
 console.log("MOVES",mv.sort((a,b)=>b[4]-a[4]).slice(0,70).map(m=>m.slice(0,4).join(" ")).join("; "));
 console.log("GROWTH",gr.sort((a,b)=>Math.abs(b[2]-b[3])-Math.abs(a[2]-a[3])).slice(0,25).map(m=>m.join(" ")).join("; "));
 console.log("SUMS",su.sort((a,b)=>b[3]-a[3]).slice(0,70).map(m=>m.slice(0,3).join(" ")).join("; "));
}

console.log("derived quarters",all.reduce((t,c)=>t+c.quarters.filter((q:any)=>q.epsDerived&&!q.epsEstimated&&q.eps!==null).length,0),"companies",all.filter(c=>c.quarters.some((q:any)=>q.epsDerived&&!q.epsEstimated&&q.eps!==null)).length);