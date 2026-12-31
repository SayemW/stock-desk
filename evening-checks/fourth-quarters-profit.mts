import { DatabaseSync } from "node:sqlite"; import { readFileSync } from "node:fs";
const n=(x:string)=>x===""?null:+x,same=(a:any,b:any)=>a!==null&&b!==null&&Math.abs(a-b)<.00501;
const L=readFileSync(process.argv[2]!,"utf8").trim().split("\n").slice(1).map(l=>{const c=l.split(",");return{s:c[0]!,q:c[1]!,from:c[2]!,w:+c[3]!,g:+c[4]!,fy:n(c[5]!),y:n(c[7]!)}});
const get=new DatabaseSync(`${process.argv[3]}/companies.sqlite`,{readOnly:true}).prepare("select data from companies where symbol=?");
const pr=(p:any)=>p.common??(p.sales==null||p.margin==null?null:p.sales*p.margin/100);
let agree=0,worse=0,none=0,all=0;const bad:any[]=[],fl:any[]=[],sg:any[]=[];
for(const[,ls]of Map.groupBy(L,l=>l.s+l.q)){const o=[...ls].sort((a,b)=>+(b.from==="later")-+(a.from==="later")),t=o.find(l=>same(l.y,l.fy));if(!t)continue;
 const q=JSON.parse((get.get(t.s) as any).data).quarters,i=q.findIndex((x:any)=>x.end===t.q);if(i<0)continue;const p=pr(q[i]);
 if(p!==null&&Math.sign(p)*Math.sign(t.g)<0&&Math.abs(t.g)>=.015)sg.push(`${t.s} ${t.q} ${t.w} ${t.g} profit ${(p/1e6).toFixed(1)}m`);
 if(Math.sign(t.g)*Math.sign(t.w)<0)fl.push(`${t.s} ${t.q} ${t.w}>${t.g} profit ${p===null?"-":(p/1e6).toFixed(2)+"m"}`);
 const d=Math.abs(t.g-t.w);if(d<=.0301)continue;all++;
 let sh:number|null=null;for(const k of[q[i+1],q[i-1],q[i+2],q[i-2]]){if(!k||k.epsDerived||k.eps===null||Math.abs(k.eps)<.05)continue;const s=(pr(k)??0)/k.eps;if(s>0){sh=s;break}}
 if(p===null||!sh){none++;continue}const e=p/sh;if(Math.abs(e-t.g)<Math.abs(e-t.w))agree++;else{worse++;bad.push(`${t.s} ${t.q} ${t.w}>${t.g} profit/share ${e.toFixed(2)}`)}}
console.log({movedOver3c:all,profitNearerToGiven:agree,nearerToWorkedOut:worse,cantSay:none});console.log("NEARER TO WORKED OUT",bad.join("; "));console.log("FLIPS",fl.join("; "));console.log("SIGN AGAINST PROFIT",sg.length,sg.join("; "));
