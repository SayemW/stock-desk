import {readFileSync} from "node:fs";import {DatabaseSync} from "node:sqlite";
const rep=JSON.parse(readFileSync("../r128/reports.json")).filter(r=>r.truth!==null&&r.s);
const W=["today","first","own","late","foot","facenew","faceq2","faceq1"],DB={};
for(const w of W){DB[w]=new Map;for(const r of new DatabaseSync(`../r128/lab-${w}.sqlite`,{readOnly:true}).prepare("select symbol,data from companies where outcome='ok'").all()){const d=JSON.parse(r.data);DB[w].set(r.symbol,{c:d.currency??"USD",q:d.quarters.map(p=>[Date.parse(p.end),p.sales]),y:d.years.map(p=>[Date.parse(p.end),p.sales])})}}
const val=(w,r)=>{const d=DB[w].get(r.s);if(!d||d.c!==r.cur)return undefined;const e=Date.parse(`${r.end.slice(0,4)}-${r.end.slice(4,6)}-${r.end.slice(6)}`);const p=(r.q==="1"?d.q:d.y).find(p=>Math.abs(p[0]-e)<=16*864e5);return p?p[1]:undefined};
const k=(v,t)=>v==null?"none":Math.abs(v-t)<=.005*Math.abs(t)+1?"same":Math.abs(v-t)<=.05*Math.abs(t)?"near":"off";
const C=rep.map(r=>({r,v:Object.fromEntries(W.map(w=>[w,val(w,r)]))})).filter(x=>W.every(w=>x.v[w]!==undefined));
const show=(n,S)=>{console.log(n,S.length);for(const w of W){const c={same:0,near:0,off:0,none:0};for(const x of S)c[k(x.v[w],x.r.truth)]++;console.log("  ",w.padEnd(8),...Object.entries(c).flat(),(100*c.same/S.length).toFixed(2)+"%")}};
show("all statements",C);show("filed Jul-Sep 2026",C.filter(x=>x.r.filed>="20260701"));show("filed Apr-Jun 2026",C.filter(x=>x.r.filed>="20260401"&&x.r.filed<"20260701"));show("filed before Apr 2026",C.filter(x=>x.r.filed<"20260401"));
const by=[...Map.groupBy(C,x=>x.r.s)].filter(([,l])=>l.length>=2);
console.log("companies with 2+ statements",by.length);for(const w of W){const bad=by.map(([s,l])=>[s,l.filter(x=>k(x.v[w],x.r.truth)!=="same").length,l.length]);console.log("  ",w.padEnd(8),"all same",bad.filter(b=>b[1]===0).length,"some wrong",bad.filter(b=>b[1]&&b[1]<b[2]).length,"all wrong",bad.filter(b=>b[1]===b[2]).length)}
const S=C.filter(x=>x.r.filed>="20260701");for(const w of ["foot","facenew","faceq2","faceq1"]){const f=g=>S.filter(g).map(x=>x.r.s).join(" ");const o=x=>k(x.v[w],x.r.truth)==="same",t=x=>k(x.v.today,x.r.truth)==="same";console.log(w,"BETTER",f(x=>o(x)&&!t(x)),"\n   WORSE",f(x=>!o(x)&&t(x)))}
