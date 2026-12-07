import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { verifyReleaseSigner } from './verify-android-signer.mjs';

const PACKAGE = 'com.marcusdhaynes.deltos';
const LEGACY_LAST = 1239;
const MAX_APK = 160 * 1024 * 1024;
const code = (value) => Number.isInteger(value) && value > 0 && value <= 2_100_000_000;
const priorValid = (p, pin) => p && p.packageName === PACKAGE && p.signerSha256 === pin &&
  code(p.versionCode) && p.tag === 'deltos-android-' + p.versionCode && p.file === 'Deltos.apk' &&
  Number.isSafeInteger(p.size) && p.size > 0 && p.size <= MAX_APK && /^[a-f0-9]{64}$/.test(p.sha256);

export function stageManifest(badging, signerOutput, cert, apk, baseline) {
  const pin = verifyReleaseSigner(signerOutput, cert);
  const packages = [...badging.matchAll(/^package: name='([^']+)' versionCode='([0-9]+)'/gm)];
  const target = [...badging.matchAll(/^targetSdkVersion:'([0-9]+)'\r?$/gm)];
  if (packages.length !== 1 || packages[0][1] !== PACKAGE || target.length !== 1 || Number(target[0][1]) < 35) {
    throw new Error('APK package identity or target Android SDK does not qualify');
  }
  const versionCode = Number(packages[0][2]);
  const previous = baseline === 'first' ? LEGACY_LAST : (priorValid(baseline, pin) ? baseline.versionCode : NaN);
  if (!code(versionCode) || !(versionCode > previous)) throw new Error('Missing valid same-signer baseline or nonincreasing version');
  if (!Buffer.isBuffer(apk) || apk.length === 0 || apk.length > MAX_APK) throw new Error('APK has invalid length');
  return {
    packageName: PACKAGE,
    signerSha256: pin,
    versionCode,
    size: apk.length,
    sha256: createHash('sha256').update(apk).digest('hex'),
    tag: 'deltos-android-' + versionCode,
    file: 'Deltos.apk',
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [badging, signer, apk, mode, baseline] = process.argv.slice(2);
    if (mode !== 'first-baseline' && mode !== 'successor') throw new Error('Specify a staging mode explicitly');
    if (statSync(apk).size > MAX_APK) throw new Error('APK exceeds update protocol size');
    const result = stageManifest(readFileSync(badging, 'utf8'), readFileSync(signer, 'utf8'),
      process.env.ANDROID_SIGNER_SHA256 ?? '', readFileSync(apk),
      mode === 'first-baseline' ? 'first' : JSON.parse(readFileSync(baseline, 'utf8')));
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
