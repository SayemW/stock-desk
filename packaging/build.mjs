import {packager} from '@electron/packager';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {appendFileSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import assert from 'node:assert/strict';
import {ICON, checkMac, checkWindows} from './own-icon.mjs';

const mac = process.platform === 'darwin';
const arch = process.argv[2] ?? process.arch;
const name = 'Stock Desk';
const dir = 'desktop/dist/app';
// Electron's own archives, from the SHASUMS256.txt of its release. Another is refused, wherever it came from.
const electron = '45.8.2', checksums = Object.fromEntries(Object.entries({
  'darwin-arm64':'4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e',
  'darwin-x64':'5f24b6b10fdc4c40ca1ff4927cc4f7f29a3743f63230a4970d10c282f5b8ab2f',
  'win32-x64':'995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3',
  'linux-arm64':'95495383472fad0dd0ad369db46ec53b59ec74b47ce44efc3f67011b8b31eecc',
  'linux-x64':'fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3',
}).map(([system,sum])=>[`electron-v${electron}-${system}.zip`,sum]));
const [root] = await packager({
  name, dir, out:'packaging/dist', arch, platform:process.platform, overwrite:true,
  electronVersion:electron, download:{checksums}, asar:false, prune:false, appBundleId:'org.stockdesk.app',
  icon:ICON, osxSign:false, osxNotarize:false,
});
const app = join(root,name+'.app');
const resources = mac ? join(app,'Contents/Resources') : join(root,'resources');
const files = folder => readdirSync(folder,{recursive:true,encoding:'utf8'}).sort();
assert.deepEqual(files(join(resources,'app')),files(dir));
assert.equal(files(root).some(path=>/(^|[\\/])(node(\.exe)?|data|.*\.(sqlite|db|log))$/i.test(path)),false);
if (mac) checkMac(app);
const exe = mac ? join(app,'Contents/MacOS',name) : join(root,name+(process.platform==='win32'?'.exe':''));
if (process.platform==='win32') checkWindows(exe);
writeFileSync('packaging/dist/executable.txt',resolve(exe));
// The one for both chips only goes into the first download: later versions come as the smaller packages.
const isUniversal = arch === 'universal';
const zip = resolve('packaging/dist', 'Stock-Desk-'+process.platform+'-'+arch+'.zip');
if (mac) {
  execFileSync('codesign',['--force','--deep','--sign','-',app]);
  execFileSync('codesign',['--verify','--deep','--strict',app]);
  if (!isUniversal) execFileSync('ditto',['-c','-k','--keepParent',app,zip]);
} else if (process.platform==='win32') {
  execFileSync('7z',['a','-tzip',zip,'.'],{cwd:root});
}
if (!isUniversal && (mac || process.platform==='win32')) {
  const bytes = readFileSync(zip), sum = createHash('sha256').update(bytes).digest('hex');
  console.log(process.platform,arch,bytes.length,'bytes, SHA-256',sum);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT,`${process.platform}-${arch}=${sum}\n`);
}
