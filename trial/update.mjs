// Exercise a signed page-code replacement in the disposable extracted copy only.
import {generateKeyPairSync, sign, verify} from 'node:crypto';
import {readFileSync, writeFileSync, renameSync} from 'node:fs';
import assert from 'node:assert/strict';

export function update(file, sink) {
  const original = readFileSync(file);
  const probe = readFileSync('trial/probe.js','utf8');
  const candidate = Buffer.concat([original, Buffer.from('\n;window.trialSink='+JSON.stringify(sink)+';\n'+probe)]);
  const {privateKey,publicKey} = generateKeyPairSync('ed25519');
  const signature = sign(null,candidate,privateKey);
  function install(code) {
    if (!verify(null,code,publicKey,signature)) return false;
    writeFileSync(file+'.next',code,{flag:'wx'});
    renameSync(file+'.next',file);
    return true;
  }
  assert.equal(install(Buffer.concat([candidate,Buffer.from('invalid')])),false);
  assert.deepEqual(readFileSync(file),original);
  assert.equal(install(candidate),true);
  assert.deepEqual(readFileSync(file),candidate);
}
