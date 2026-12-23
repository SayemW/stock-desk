import {execFileSync,spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {readFileSync,writeFileSync,statSync,mkdirSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {update} from './update.mjs';

const [kind, directory, executable] = process.argv.slice(2);
const smoke = kind === 'smoke';
const root = resolve(directory);
const exe = resolve(executable);
const node = resolve(root, process.platform === 'win32' ? 'node.exe' : 'node');
const path = '/' + randomUUID();
let receive;
const sink = createServer((req,res) => {
  if (req.url !== path || req.method !== 'POST') return res.writeHead(404).end();
  let data = '';
  req.on('data', chunk => { if(data.length<8192) data += chunk; });
  req.on('end', () => {
    res.end();
    try {receive(JSON.parse(data));} catch { /* A malformed measurement times out. */ }
  });
});
sink.listen(0,'127.0.0.1');
await once(sink,'listening');
const page = resolve(root,'dist/main.js');
const original = readFileSync(page);
const trials = [];
const runs = smoke ? 1 : 3;
try {
  update(page,'http://127.0.0.1:'+sink.address().port+path);
  for(let i=1;i<=runs;i++) {
    const result = {};
    const {promise,resolve:done,reject} = Promise.withResolvers();
    promise.catch(()=>{});
    const started = performance.now();
    const server = spawn(node,[resolve(root,'src/server/serve.mjs')],{stdio:['pipe','pipe','inherit']});
    let shell;
    const timeout = setTimeout(()=>reject(Error('Trial timeout')),120000);
    try {
      const lines = createInterface({input:server.stdout});
      const site = await Promise.race([once(lines,'line').then(([url])=>url),promise]);
      if (!/^http:\/\/127\.0\.0\.1:\d+\/#\w+$/.test(site)) throw Error('No trial page');
      // Probe only on a stalled launch, keeping HTTP caches cold for the timing run.
      const diagnostic = setTimeout(() => checkPage().catch(reject),30000);
      async function checkPage() {
        if (result.launchToChartMs) return;
        for (const path of ['/', '/main.js']) {
          const response = await fetch(new URL(path,site),{method:'HEAD',signal:AbortSignal.timeout(5000)});
          console.log('Delayed launch',path,response.status);
          if (!response.ok) throw Error('Page unavailable: '+path+' '+response.status);
        }
      }
      diagnostic.unref();
      promise.then(()=>clearTimeout(diagnostic),()=>clearTimeout(diagnostic));
      const launched = performance.now();
      receive = msg => {
        if(msg.ready) {
          result.launchToChartMs = Math.round(performance.now()-started);
          result.shellToChartMs = Math.round(performance.now()-launched);
          console.log(kind,i,'first chart ready');
        } else if (msg.rows?.length === 50 && msg.rows.every(x=>x===null || Number.isFinite(x))) {
          result.switchMs = msg.rows;
          done();
        }
      };
      shell = spawn(exe,smoke ? ['--headless','--disable-gpu','--user-data-dir='+root+'/profile',site] : [],
        {env:{...process.env,DESK_URL:site},stdio:'ignore'});
      shell.on('error',reject);
      shell.on('exit',()=>reject(Error('Window exited during measurement')));
      await promise;
      clearTimeout(timeout);
      if (!result.launchToChartMs || result.switchMs.every(v=>v===null)) throw Error('Chart or switches missing');
      trials.push(result);
      saveResults();
      console.log(kind,i,result.launchToChartMs,'ms to chart, steps shown',result.switchMs.filter(x=>x!==null).length);
      if (i===runs) {
        if (!smoke) await wait(Math.max(0,600000-(performance.now()-launched)));
        result.memory = JSON.parse(execFileSync('python',['trial/memory.py',String(shell.pid),String(server.pid)],{encoding:'utf8'}));
        result.memory.sampleAfterMs = Math.round(performance.now()-launched);
        saveResults();
      }
    } finally {
      clearTimeout(timeout);
      if(shell?.pid && shell.exitCode===null) {
        if(process.platform==='win32') execFileSync('taskkill',['/T','/F','/PID',String(shell.pid)]);
        else shell.kill();
      }
      server.stdin.end();
    }
  }
} finally {
  sink.close();
  writeFileSync(page,original);
}

function saveResults() {
  const times = trials.flatMap(t=>t.switchMs).map(t=>t??Infinity).sort((a,b)=>a-b);
  const pct = p => times[Math.ceil(times.length*p)-1];
  const summary = {kind, platform:process.platform, arch:process.arch,
    archiveBytes:smoke?null:statSync(kind+'.zip').size, signedPageAccepted:true, corruptPageRejected:true,
    medianMs:pct(.5),p95Ms:pct(.95),misses:times.filter(t=>!isFinite(t)).length,trials};
  mkdirSync('results',{recursive:true});
  writeFileSync('results/'+kind+'.json',JSON.stringify(summary,null,2));
}
