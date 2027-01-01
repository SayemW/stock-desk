// Waits until the app has filled itself, and says how far it is: node fill.mjs SITE MINUTES
const [site,most]=process.argv.slice(2), t0=Date.now(), min=()=>((Date.now()-t0)/60000).toFixed(1); let last='', firsts={};
for(;;){
  let s=null,set=404; try{ s=await (await fetch(site+'/api/status')).json(); set=(await fetch(site+'/n/current')).status; }catch{}
  if(s){ const say=`prices ${s.loaded}/${s.expected} none ${s.noData} failed ${s.failed} | companies ${s.companies.loaded} | ${s.arriving?.what??'-'} ${s.arriving?.done??''} | ranking ${s.ranking} | ratings ${s.ratingsFrom??'own'} | set ${set}`; if(say.slice(0,14)!==last.slice(0,14)||say.slice(-8)!==last.slice(-8)){ console.log(min(),say); last=say; }
    if(s.complete&&set===200) { console.log('FULL after',min(),'minutes'); break; } }
  if((Date.now()-t0)/60000>Number(most)) { console.log('NOT FULL after',min()); break; }
  await new Promise(r=>setTimeout(r,20000));
}
