import {build} from 'esbuild';
import {readFile, rm, cp, copyFile, mkdir} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';

await rm('dist',{recursive:true,force:true});
await rm('trial/dist',{recursive:true,force:true});
execFileSync(process.execPath, ['scripts/build.ts'], {stdio:'inherit'});
await mkdir('trial/dist/app/src/server', {recursive:true});
await cp('dist', 'trial/dist/app/dist', {recursive:true, filter: path => !path.endsWith('.map')});
await copyFile(process.execPath, 'trial/dist/app/node' + (process.platform === 'win32' ? '.exe' : ''));
await build({
  entryPoints:['trial/serve.mjs'], bundle:true, platform:'node', format:'esm',
  outfile: 'trial/dist/app/src/server/serve.mjs',
  banner:{js:'import {createRequire} from "node:module";const require = createRequire(import.meta.url);'},
  plugins:[{name:'prebuilt-page', setup(b) {
    b.onLoad({filter:/[/\\]page[/\\]desk\.ts$/}, async ({path}) => {
      const source = await readFile(path,'utf8');
      const code = source.replace(/^  execFileSync\(process.execPath, .*scripts\/build\.ts.*$/m,'');
      if (code === source) throw Error('Fixture build changed');
      return {contents:code, loader:'ts'};
    });
  }}]
});
