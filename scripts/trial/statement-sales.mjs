import {readFileSync,writeFileSync} from "node:fs";import {DatabaseSync} from "node:sqlite";
const {DuckDBConnection}=await import("/home/agent/openherd/kind-carrot-53/h287/node_modules/@duckdb/node-api/lib/index.js");
const c=await DuckDBConnection.create();const rows=async q=>(await c.runAndReadAll(q)).getRowObjectsJson();
const T=JSON.parse(readFileSync("../lines1/tickers.json"));const db=new DatabaseSync("../rel24/companies.sqlite",{readOnly:true});
const ours=new Map;for(const {symbol} of db.prepare("select symbol from companies where outcome='ok'").all()){const k=T[symbol.replace(".","-")];if(k&&!ours.has(String(k)))ours.set(String(k),symbol)}
const L=await rows("select * from '../lines1/lines.parquet' order by adsh,report,line"),S=await rows("select * from '../lines1/sales.parquet'");
const byA=Map.groupBy(L.filter(l=>ours.has(l.cik)),l=>l.adsh),sA=Map.groupBy(S,s=>s.adsh);
const LIST=["Revenues","GrossInvestmentIncomeOperating","RevenuesNetOfInterestExpense","RegulatedAndUnregulatedOperatingRevenue","RegulatedOperatingRevenue","SalesRevenueNet","RevenueFromContractWithCustomerExcludingAssessedTax","RevenueFromContractWithCustomerIncludingAssessedTax","SalesRevenueGoodsNet","Revenue","RevenueFromContractsWithCustomers","RevenueAndOperatingIncome","OperatingLeaseLeaseIncome"];
const BANK=["Revenues","RevenuesNetOfInterestExpense"];
const revenue=/\b(revenues?|net sales|sales|turnover)\b/i,notIt=/\bcosts?\b|expense(?!s?\))|other (income|revenue)|before|tax(?!es\)|\))|marketing|gain|loss|proceeds|deferred|percent|per share|related part/i;
const cost=/\bcosts?\b|expenses?\b|depreciation|salar|compensation|provision|research/i;
export function truth(lines,kindOf){
  lines=lines.map(l=>({...l,plabel:l.plabel??""}));const money=lines.filter(l=>l.value!==null&&/^[A-Z]{3}$/.test(l.uom??""));
  // The label without what stands in brackets or after a comma says "total revenue", "net sales" and the like, and nothing else.
  const bare=l=>l.plabel.replace(/\([^)]*\)?/g," ").replace(/\b(net of|less|after|excluding|including)\b.*$/i," ").replace(/[^a-z ]/gi," ").replace(/\s+/g," ").trim().toLowerCase();
  const word="(revenues?|net revenues?|sales|net sales|turnover)",T1=new RegExp(`^(consolidated )?(total|net)( (net|operating|consolidated|company|gross))* ${word}( net)?( and other( income| revenues?)?| and (other|investment|equity|interest) (operating )?(income|gains)?.*)?$|^${word} total( net)?$|^total revenues? .*(and|other) .*income.*$`),T2=/^total (net )?(investment|operating|interest and dividend) income$/,T3=/^net (sales|revenues?)$/;
  const at=(re,l=money)=>l.filter(x=>re.test(bare(x)));
  const end=money.findIndex(l=>/^total (operating |costs and |other )*(costs?|expenses?)/.test(bare(l))),above=end<0?money:money.slice(0,end);
  const strict=at(T1,above).at(-1)??at(T1)[0]??at(T3,above).at(-1);if(strict)return{how:"total",l:strict};
  const fund=(kindOf==="other"||kindOf==="brokers & funds")?at(T2,above)[0]:null;if(fund&&/invest|dividend/.test(bare(fund)))return{how:"total",l:fund};
  const first=money.findIndex(l=>(cost.test(l.plabel)||/marketing/i.test(l.plabel))&&!(revenue.test(l.plabel)&&!/cost|marketing/i.test(l.plabel))),top=money.slice(0,first<0?money.length:first);
  const named=top.filter(l=>revenue.test(l.plabel)&&!/\bcosts?\b|before|per share|marketing|gain|loss|disposal/i.test(l.plabel));
  if(named.length===1)return{how:"only line",l:named[0]};
  if(named.length>1)return{how:"several lines",l:named[0],named};
  return{how:"none",l:null};
}
const kind=s=>{s=Number(s);return s>=6020&&s<=6199?"banks & lenders":s>=6200&&s<=6299?"brokers & funds":s>=6300&&s<=6411?"insurers":s===6798||(s>=6500&&s<=6552)?"property":s>=4900&&s<=4991?"utilities":s===6770?"blank checks":"other"};
LIST.push("RevenueFromSaleOfGoods");
const rep=[];
for(const [adsh,all] of byA){const h=all[0];if(h.form.startsWith("6-K"))continue;
  const reps=[...Map.groupBy(all,l=>l.report).values()];const is=reps.find(r=>r.some(l=>l.stmt==="IS"&&l.value!==null&&/^(NetIncomeLoss|ProfitLoss|EarningsPerShare)/.test(l.tag)))??reps.find(r=>r.some(l=>l.value!==null));if(!is)continue;
  const u=Map.groupBy(is.filter(l=>/^[A-Z]{3}$/.test(l.uom??"")),l=>l.uom),cur=[...u].sort((a,b)=>b[1].length-a[1].length)[0]?.[0];if(!cur)continue;
  const q=is.find(l=>l.uom===cur)?.qtrs;const lines=is.filter(l=>l.value===null||(l.uom===cur&&l.qtrs===q)||!/^[A-Z]{3}$/.test(l.uom??""));
  const t=truth(lines,kind(h.sic)),on=new Set(lines.filter(l=>l.uom===cur&&l.value).map(l=>l.tag)),any=new Set([...on,...(sA.get(adsh)??[]).filter(s=>s.uom===cur&&s.qtrs===q&&s.value).map(s=>s.tag)]);
  const bank=any.has("NoninterestIncome")&&(any.has("InterestIncomeExpenseNet")||any.has("InterestRevenueExpenseNet")),l=bank?BANK:LIST,tag=l.find(t=>on.has(t))??l.find(t=>any.has(t))??null;
  rep.push({cik:h.cik,s:ours.get(h.cik),end:h.period,q,cur,filed:h.filed,form:h.form,kind:h.form==="20-F"||h.form==="40-F"?"abroad":kind(h.sic),bank,tag,truth:t.l?.value??null,tt:t.l?.tag??null})}
rep.sort((a,b)=>a.filed.localeCompare(b.filed)||a.end.localeCompare(b.end));writeFileSync("../r128/reports.json",JSON.stringify(rep));
const ns=t=>(/^Revenue(FromContractsWithCustomers|AndOperatingIncome|FromSaleOfGoods)?$/.test(t)?"ifrs-full:":"us-gaap:")+t;
const map=(f,file)=>{const m={};for(const r of rep)if(f(r)){if(r.tag)m[r.cik]=ns(r.tag);else delete m[r.cik]}writeFileSync(file,JSON.stringify(m));console.log(file,Object.keys(m).length)};
map(()=>1,"../r128/face-new.json");map(r=>r.filed<"20260701","../r128/face-q2.json");map(r=>r.filed<"20260401","../r128/face-q1.json");
const Q=r=>r.filed<"20260101"?0:r.filed<"20260401"?1:r.filed<"20260701"?2:3;
const last=[0,1,2,3].map(k=>{const m=new Map;for(const r of rep)if(Q(r)===k)m.set(r.cik,r);return m});
for(let k=1;k<4;k++){let n=0,ch=0,gone=0,came=0;const e=[];for(const [c,r] of last[k]){const o=last[k-1].get(c);if(!o)continue;n++;if(o.tag&&r.tag&&o.tag!==r.tag){ch++;e.push(r.s)}else if(o.tag&&!r.tag)gone++;else if(!o.tag&&r.tag)came++}console.log(["2025q4>2026q1","2026q1>q2","2026q2>q3"][k-1],"both",n,"changed",ch,"label gone",gone,"label new",came,e.slice(0,60).join(" "))}
