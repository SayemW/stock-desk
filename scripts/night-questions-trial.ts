// Trial: which questions would have caught the known faults, and how many alarms each gives. node guard.ts OLD NEW
import { DatabaseSync } from "node:sqlite";
const [a,b]=process.argv.slice(2) as [string,string];
const load=(f:string)=>new Map((new DatabaseSync(f+"/companies.sqlite",{readOnly:true}).prepare("SELECT symbol,filed,data FROM companies WHERE data IS NOT NULL").all() as any[]).map(r=>[r.symbol as string,{mark:String(r.filed).split(" ").slice(1,3).join(" "),splits:String(r.filed).split(" ").slice(3).join(" "),c:JSON.parse(r.data)}]));
const O=load(a),N=load(b),KNOWN="LICN PFSI BETR TYGO CHYM HUDI SSII JLHL MPT MAIN FLY IE".split(" ");
const A:Record<string,Set<string>>={}; const hit=(k:string,s:string)=>(A[k]??=new Set()).add(s);
for(const [s,{c,mark,splits}] of N){ const o=O.get(s), sure=!!o&&!!o.mark.split(" ")[0]&&!!mark.split(" ")[0], news=!o||!sure?"can't tell":o.mark===mark?"NO new report":"new report", sameSplits=o&&o.splits===splits;
  const ys=c.years.filter((y:any)=>y.sales!=null);
  for(let i=0;i<ys.length;i++){const v=ys[i].sales,l=ys[i-1]?.sales,r=ys[i+1]?.sales; if(l>1e6&&r>1e6&&v>0){ if(Math.max(l,r)<3*Math.min(l,r)&&(v<Math.min(l,r)/10||v>10*Math.max(l,r)))hit("year 10x off both neighbours",s);} }
  const last=ys.at(-1),prev=ys.at(-2); if(last&&prev&&prev.sales>5e6&&last.sales>=0&&last.sales<prev.sales/10)hit("newest year under a tenth of the last",s);
  for(const [kind,list] of [["q",c.quarters],["y",c.years]] as const) for(const p of list){ const m=p.margin; if(p.eps!=null&&p.eps>0&&m!=null&&m<0&&(p.sales??0)>0)hit(`plus beside a loss (${p.epsDerived?"worked out":"filed"} ${kind==="q"?"quarter":"year"})`,s);
    if(p.sales>5e6&&m>150)hit("profit over 1.5 times sales",s); }
  const gains=c.years.filter((p:any)=>p.sales>1e6&&p.margin>150).length; if(gains>=2)hit("profit over 1.5 times sales in two years or more",s);
  if(!o)continue;
  for(const kind of ["quarters","years"] as const){ const by=new Map(o.c[kind].map((p:any)=>[p.end,p])); for(const p of c[kind]){const q:any=by.get(p.end); if(!q)continue;
    if(q.sales>1e6&&p.sales!=null){const x=p.sales/q.sales; if(x>1.1||x<0.9)hit(`past sales changed over 10%, ${news}`,s); if(x>5||x<0.2)hit(`past sales changed over 5 times, ${news}`,s);}
    if(q.sales!=null&&p.sales==null)hit(`past sales gone, ${news}`,s);
    if(sameSplits&&q.eps!=null&&p.eps!=null&&Math.abs(p.eps-q.eps)>Math.max(0.011,0.1*Math.abs(q.eps)))hit(`past EPS changed over 10%, same splits, ${news}`,s);
    if(q.eps!=null&&p.eps==null)hit(`past EPS gone, ${news}`,s);}}
  const q=o.c.quarters.at(-1); if(q&&!c.quarters.some((p:any)=>p.end===q.end&&(q.eps==null||p.eps!=null)&&(q.sales==null||p.sales!=null)))hit("newest quarter has lost a figure",s);
}
console.log(`== ${a} -> ${b}: ${N.size} companies`); for(const [k,v] of Object.entries(A).sort())console.log(String(v.size).padStart(5),k,"| known:",KNOWN.filter(s=>v.has(s)).join(" ")||"-");
