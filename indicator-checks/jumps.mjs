// Every kind over stocks with sudden falls and jumps: each value finite and, over the prices, near them.
const r=process.cwd()+"/src/shared/";const [{moreLines},{MORE_KINDS}]=await Promise.all([import(r+"more-indicators.ts"),import(r+"more-kinds.ts")]);
let s=11;const rnd=()=>(s=(s*48271)%2147483647)/2147483647;
const stock=(by,at,start)=>{let c=start;return Array.from({length:260},(_,i)=>{const jump=at(i)?by:1,o=c*jump;c=Math.max(1e-4,o*(1+(rnd()-.5)*.04));const h=Math.max(o,c)*(1+rnd()*.01),l=Math.min(o,c)*(1-rnd()*.01);return {time:String(i),open:o,high:h,low:l,close:c,volume:Math.round(rnd()*1e6)+1}})};
const S=[];for(const by of [.01,.05,.1,.3,.4,.5,.6,.7,1.5,2,3,10,100])for(const [n,at] of [["once",i=>i===130],["thrice",i=>i>=130&&i<133],["early",i=>i===3]])S.push([`${by} ${n}`,stock(by,at,by<1?500:2)]);
S.push(["there and back",stock(.1,i=>i===130,500).map((b,i)=>i>140?{...b,open:b.open*10,high:b.high*10,low:b.low*10,close:b.close*10}:b)]);
const bad=new Map,far=new Map;for(const [n,B] of S)for(const [k,m] of Object.entries(MORE_KINDS)){const sets=[i=>i.start,i=>i.min,i=>Math.min(i.max,60)];for(const f of sets){const v=m.inputs.map(f);for(const L of moreLines(k,B,v,B.map((_,i)=>String(i/50|0)))){if(L.values.some(x=>x!==null&&!Number.isFinite(x)))(bad.get(k)??bad.set(k,[]).get(k)).push(`${n} ${v}`);
 if(!m.pane){const lo=Math.min(...B.map(b=>b.low)),hi=Math.max(...B.map(b=>b.high));if(L.values.some(x=>x!==null&&(x<lo/1.01||x>hi*1.01)))(far.get(k+"."+L.name)??far.set(k+"."+L.name,[]).get(k+"."+L.name)).push(`${n} ${v}`)}
 if(m.scale&&L.values.some(x=>x!==null&&(x<m.scale[0]-1e-6||x>m.scale[1]+1e-6)))(bad.get("scale "+k)??bad.set("scale "+k,[]).get("scale "+k)).push(`${n} ${v}`)}}}
console.log(S.length,"stocks; not a number or off its scale:",[...bad].map(([k,v])=>`${k} x${v.length} (${v[0]})`).join("; ")||"none");console.log("beyond all prices:",[...far].map(([k,v])=>`${k} x${v.length}`).join(", "));
