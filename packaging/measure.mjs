// Test the finished binary with a disposable profile, after archiving it. Emit timings only.
import { _electron } from 'playwright-core';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const executablePath = readFileSync('packaging/dist/executable.txt','utf8');
const profile = mkdtempSync(join(tmpdir(),'desk-check-'));
const args = ['--user-data-dir='+profile];
const start = Date.now();
const app = await _electron.launch({executablePath,args,timeout:45000});
try {
  const page = await app.firstWindow({timeout:30000});
  await page.locator('#tree').waitFor({state:'attached',timeout:30000});
  assert.equal(await page.evaluate(()=>typeof window.require),'undefined');
  assert.equal(new URL(page.url()).hostname,'127.0.0.1');
  console.log('Window with shared page ready, ms',Date.now()-start);
  if (process.argv.includes('--window-only')) {
    console.log('Window smoke test complete');
  } else {
    await page.waitForFunction(()=>document.querySelector('#chartside:not(.waiting) #legend span') &&
      document.querySelector('#years tbody td'),null,{timeout:120000});
    console.log('First chart and figures, ms',Date.now()-start);
    await page.waitForTimeout(10000);
    const measure = async phase => {
      const rows = await page.evaluate(async ()=>{
        performance.clearResourceTimings();
        const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms));
        const frame = ()=>new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
        const result=[];
        performance.setResourceTimingBufferSize(4000);
        for(let i=0;i<50;i++) {
          const before=location.hash;
          const key=Math.floor(i/10)%2===0?'ArrowDown':'ArrowUp';
          const start=performance.now();
          document.body.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
          const dispatch=performance.now()-start;
          let chart=null, figures=null;
          do {
            await frame();
            if(location.hash===before) continue;
            if(document.querySelector('#chartside:not(.waiting) #legend span')) chart??=performance.now()-start;
            if(document.querySelector('#years tbody td') && /RS Rating\s*\d/.test(document.querySelector('#ratings')?.textContent??'')) figures??=performance.now()-start;
          } while ((chart===null || figures===null) && performance.now()-start<2000);
          const requests=performance.getEntriesByType('resource').filter(r=>r.startTime>=start && new URL(r.name).origin===location.origin);
          const history=requests.flatMap(r=>r.serverTiming).filter(t=>['hit','download','shared'].includes(t.name));
          const network=history.filter(t=>t.name!=='hit');
          const from=part=>requests.filter(r=>new URL(r.name).pathname.startsWith(part)).length;
          result.push({dispatch,chart,figures,requests:requests.length,api:from('/api/'),files:from('/n/'),
            path:network.length?'history-wait':history.length?'history-hit':'no-history-observed',
            historyWait:Math.max(0,...network.map(t=>t.duration)),
            route:requests.sort((a,b)=>b.responseEnd-a.responseEnd)[0]?.name.split('/').slice(3,5).map((s,i)=>i===0?s:(s==='history'||s==='row'||s==='financials'||s==='status'||s==='stock'?s:'other')).join('/'),
            lastResponse:Math.max(0,...requests.map(r=>r.responseEnd-start))});
          await wait(Math.max(0,200-(performance.now()-start)));
        }
        return result;
      });
      const shown=rows.filter(r=>r.chart!==null && r.figures!==null);
      const elapsed=r=>Math.max(r.chart,r.figures);
      shown.sort((a,b)=>elapsed(a)-elapsed(b));
      const at=p=>shown[Math.ceil(rows.length*p)-1];
      const groups={};
      for(const name of ['history-wait','history-hit','no-history-observed']) {
        const subset=shown.filter(r=>r.path===name);
        const pct=p=>subset.length?elapsed(subset[Math.ceil(subset.length*p)-1]):null;
        groups[name]={count:subset.length,median:pct(.5),p95:pct(.95)};
      }
      const sum=name=>rows.reduce((all,r)=>all+r[name],0);
      console.log(JSON.stringify({phase,set:await readySet(),askedServer:sum('api'),askedFiles:sum('files'),groups,steps:rows.length,missing:rows.length-shown.length,
        within50:shown.filter(r=>elapsed(r)<=50).length,median:at(.5),p95:at(.95),slowest:shown.slice(-5)}));
      assert.ok(shown.length,'No complete switches');
    };
    // Whether the server gives out a whole ready-made set, by the day it's of; null while there's none.
    async function readySet() {
      const response=await page.request.get(new URL('/n/current',page.url()).href);
      return response.ok()?(await response.text()).match(/\d{4}-\d{2}-\d{2}/)?.[0]??'unknown day':null;
    }
    async function status() {
      const response=await page.request.get(new URL('/api/status',page.url()).href);
      assert.ok(response.ok(),'No status response');
      const {expected,loaded,noData,failed,running,complete,ranking,looking}=await response.json();
      const state={expected,loaded,noData,failed,running,complete,ranking,looking};
      console.log('Download after seconds',Math.round((Date.now()-start)/1000),state);
      return state;
    }
    const initial=await status();
    await measure(initial.complete?'already complete':'starting');
    const deadline=start+115*60000;
    let seenRunning=initial.running;
    for (;;) {
      const state=await status();
      seenRunning ||= state.running;
      if(state.complete && !state.ranking && !state.looking) break;
      if(seenRunning && !state.running && !state.complete) throw Error('Incomplete coverage after price pass');
      if(Date.now()>deadline) throw Error('Price pass did not finish in 115 minutes');
      await page.waitForTimeout(30000);
    }
    await page.reload();
    await page.waitForFunction(()=>document.querySelector('#chartside:not(.waiting) #legend span') &&
      document.querySelector('#years tbody td'),null,{timeout:120000});
    await page.waitForTimeout(10000);
    await measure('after download');
    await measure('after download repeated');
  }
} finally {
  await app.close();
}
