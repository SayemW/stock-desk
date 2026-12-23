import {packager} from '@electron/packager';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import assert from 'node:assert/strict';
import {ICON, checkMac, checkWindows} from './own-icon.mjs';

const mac = process.platform === 'darwin';
const arch = process.argv[2] ?? process.arch;
const name = 'Stock Desk';
const dir = 'desktop/dist/app';
const [root] = await packager({
  name, dir, out:'packaging/dist', arch, platform:process.platform, overwrite:true,
  electronVersion:'45.8.2', asar:false, prune:false, appBundleId:'org.stockdesk.app',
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
const zip = resolve('packaging/dist', 'Stock-Desk-'+process.platform+'-'+arch+'.zip');
if (mac) {
  execFileSync('codesign',['--force','--deep','--sign','-',app]);
  execFileSync('codesign',['--verify','--deep','--strict',app]);
  execFileSync('ditto',['-c','-k','--keepParent',app,zip]);
} else if (process.platform==='win32') {
  execFileSync('7z',['a','-tzip',zip,'.'],{cwd:root});
}
if (mac || process.platform==='win32') {
  const bytes = readFileSync(zip);
  console.log(process.platform,arch,bytes.length,'bytes, SHA-256',createHash('sha256').update(bytes).digest('hex'));
}
