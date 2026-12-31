// Before and after over all companies, through the app's own code, with what run 52882048096 read of the releases.
import { DatabaseSync } from "node:sqlite"; import { readFileSync, writeFileSync } from "node:fs";
import { withGiven } from "../h287/src/server/given-quarters.ts"; import { takeAdjusted } from "../h287/src/server/adjusted-release.ts";
import { companyFrom } from "../h287/src/shared/past-company.ts"; import { companyGrades } from "../h287/src/server/company-grades.ts"; import { companyNumbers } from "../h287/src/shared/company-numbers.ts";
import { olderFigures } from "../h287/src/server/companies.ts";
const n=(x:string)=>x===""?null:+x; const HALF=process.argv[2]==="half";
const by=Map.groupBy(readFileSync("../rq642/release-quarters/fourth-quarters.csv","utf8").trim().split("\n").slice(1).map(l=>{const c=l.split(",");return{s:c[0]!,end:c[1]!,from:c[2]!,w:+c[3]!,eps:+c[4]!,year:n(c[7]!)}}).sort((a,b)=>+(b.from==="later")-+(a.from==="later")),l=>l.s);
const R=JSON.parse(readFileSync("../rel30/ratings.json","utf8"));takeAdjusted(R.adjusted);
const rows=new DatabaseSync("../rel30/companies.sqlite",{readOnly:true}).prepare("select data,older from companies where data is not null").all() as any[];
const moved:any[]=[],sums:any[]=[],gr:any[]=[];let taken=0,older=0,same=0;const cos=new Set<string>(),sizes:any={};
const pairs=rows.map(r=>{const c=JSON.parse(r.data),o=r.older?JSON.parse(r.older):null;const f=withGiven(c,o,()=>(by.get(c.symbol)??[]).filter(g=>!HALF||Math.abs(g.eps-g.w)>=.005));if(!f)return[c,c];
 taken+=f.taken.length;for(const t of f.taken){if(!c.quarters.some((q:any)=>q.end===t.end))older++;const d=Math.abs(t.was-t.is);if(d<.005){same++;continue}cos.add(c.symbol);const k=d<=.0101?"1c":d<=.0301?"2-3c":d<=.1?"4-10c":"more";sizes[k]=(sizes[k]??0)+1;moved.push([c.symbol,t.end,t.was,t.is])}
 f.company.quarters.forEach((q:any,i:number)=>{const w=c.quarters[i];if(q.epsChange!==null&&w.epsChange!==null&&Math.abs(q.epsChange-w.epsChange)>=5)gr.push([c.symbol,q.end,w.epsChange.toFixed(1),q.epsChange.toFixed(1)]);if((q.epsChange===null)!==(w.epsChange===null))gr.push([c.symbol,q.end,w.epsChange,q.epsChange])});
 if(o&&JSON.stringify(o)!==JSON.stringify(f.older)&&!f.taken.some((t:any)=>!c.quarters.some((q:any)=>q.end===t.end)))console.log("OLDER CHANGED WITHOUT CAUSE",c.symbol);
 return[c,f.company]});
const E=(c:any)=>companyFrom(c,null);const was=pairs.map(p=>E(p[0])),is=pairs.map(p=>E(p[1]));
const blank=new Set<string>(Object.entries(R.grades.unrated).filter(([,w])=>String(w).includes("blank-check")).map(([s])=>s));
const a=companyGrades(was,"2026-12-30",undefined,blank).ranks as any,b=companyGrades(is,"2026-12-30",undefined,blank).ranks as any;let up=0,down=0,one=0,letters=0;const rat:any[]=[];
for(const s of Object.keys({...a,...b})){const x=a[s]?.earnings??null,y=b[s]?.earnings??null;if(a[s]?.business!==b[s]?.business)letters++;if(x===y)continue;rat.push([s,x,y]);if(x===null||y===null)continue;y>x?up++:down++;if(Math.abs(x-y)===1)one++}
let pe=0;const pes:any[]=[];was.forEach((w,i)=>{const p=(c:any)=>companyNumbers(c,{bars:[{time:"2026-12-29",open:100,high:100,low:100,close:100,volume:1}],splits:[]} as any,[],false,Date.parse("2026-12-30")) as any;if(pairs[i]![0]===pairs[i]![1])return;const x=p(w).priceEarnings,y=p(is[i]).priceEarnings;if(x!==y){pe++;const u=x?100/x:null,v=y?100/y:null;if(u===null||v===null||Math.abs(u-v)>.05*Math.abs(u))pes.push([w.symbol,u?.toFixed(3),v?.toFixed(3),is[i]!.quarters.at(-1)!.epsGiven??false])}
 const q=w.trailing?.eps,z=is[i]!.trailing?.eps;if(q&&z&&(Math.abs(q.now-z.now)>.0051||q.then!==z.then))sums.push([w.symbol,q.now.toFixed(2),z.now.toFixed(2),q.then===z.then?"":"then "+q.then+">"+z.then])});
console.log({HALF,taken,older,same,moved:moved.length,companies:cos.size,sizes,growth5:gr.length,sums:sums.length,pe,ratings:{all:rat.length,up,down,one,letters}});
console.log("RATINGS",rat.filter(r=>Math.abs((r[1]??99)-(r[2]??0))>1).sort((x,y)=>Math.abs(y[1]-y[2])-Math.abs(x[1]-x[2])).map(r=>`${r[0]} ${r[1]}>${r[2]}`).join(", "));
console.log("PE by >5%",pes.length,pes.slice(0,40).map(p=>p.join(" ")).join("; "));console.log("THEN",sums.filter(s=>s[3]).map(s=>s.join(" ")).slice(0,20).join("; "));
console.log("BIG",moved.sort((x,y)=>Math.abs(y[2]-y[3])-Math.abs(x[2]-x[3])).slice(0,20).map(m=>m.join(" ")).join("; "));
if(!HALF)writeFileSync("../r128/fqapp.json",JSON.stringify({moved,rat}));
