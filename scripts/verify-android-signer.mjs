import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function normalize(text) {
  const trimmed = text.trim();
  if (!/^(?:[a-f0-9]{64}|(?:[a-f0-9]{2}:){31}[a-f0-9]{2})$/i.test(trimmed)) {
    throw new Error('Expected exactly one full SHA-256 certificate fingerprint');
  }
  return trimmed.replaceAll(':', '').toLowerCase();
}

export function verifyReleaseSigner(output, expected) {
  const pin = normalize(expected);
  const matches = [...output.matchAll(/^Signer #\d+ certificate SHA-256 digest:[ \t]*([^\r\n]+)\r?$/gm)];
  if (matches.length !== 1 || normalize(matches[0][1]) !== pin) {
    throw new Error('APK signer does not match the single registered Deltos release certificate');
  }
  return pin;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const verified = verifyReleaseSigner(readFileSync(process.argv[2], 'utf8'), process.env.DELTOS_ANDROID_CERT_SHA256 ?? '');
    console.log(`Verified Deltos release certificate SHA-256: ${verified}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
