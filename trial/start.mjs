// Manual smoke test. The same two processes are timed separately by measure.mjs.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {resolve} from 'node:path';

process.chdir(import.meta.dirname);
const server = spawn(process.execPath,['src/server/serve.mjs'],{stdio:['pipe','pipe','inherit']});
try {
  const [url] = await once(createInterface({input:server.stdout}),'line');
  const app = spawn(resolve(process.argv[2]),[],{env:{...process.env,DESK_URL:url},stdio:'inherit'});
  const [code] = await once(app,'exit');
  process.exitCode = code ?? 1;
} finally {
  server.stdin.end();
}
