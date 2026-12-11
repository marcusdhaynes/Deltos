import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { stageManifest } from './stage-android-update.mjs';
const pkg = 'com.marcusdhaynes.deltos.stable';
const pin = 'ab'.repeat(32);
const signer = 'Signer #1 certificate SHA-256 digest: ' + pin + '\n';
const apk = Buffer.from('fixture bytes');
const badge = (n, sdk = 36, id = pkg) => `package: name='${id}' versionCode='${n}' versionName='12'\ntargetSdkVersion:'${sdk}'\n`;
const stage = (opts = {}) => stageManifest(badge(opts.code ?? 1240, opts.sdk, opts.id), opts.signer ?? signer, pin, opts.apk ?? apk, opts.prior ?? 'first');

test('first baseline has a positive code independent of legacy and metadata matches wire protocol', () => {
  assert.throws(() => stage({code:0}));
  assert.equal(stage({code:1}).versionCode, 1);
  assert.deepEqual(stage(), {packageName: pkg, signerSha256: pin, versionCode: 1240, size: apk.length,
    sha256: createHash('sha256').update(apk).digest('hex'), tag:'deltos-android-1240', file:'Deltos.apk'});
});
test('successor strictly increases from a valid same-signer baseline or fails closed', () => {
  const prior = stage();
  for (const bad of [null, {}, {...prior, signerSha256:'ff'.repeat(32)}, {...prior, tag:'latest'}, {...prior, sha256:'bad'}]) {
    assert.throws(() => stageManifest(badge(1241), signer, pin, apk, bad));
  }
  assert.throws(() => stage({prior}));
  assert.equal(stage({prior, code:1241}).versionCode, 1241);
});
test('rejects wrong package, SDK, signer and malformed APK payload', () => {
  for (const opts of [{id:pkg+'.updaterqa'},{sdk:34},{signer:''},{apk:Buffer.alloc(0)}]) assert.throws(() => stage(opts));
});
