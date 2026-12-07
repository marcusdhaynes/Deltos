import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyReleaseSigner } from './verify-android-signer.mjs';

const a = '2f'.repeat(32);
const b = '50'.repeat(32);
const line = (value, signer = 1) => `Signer #${signer} certificate SHA-256 digest: ${value}\n`;

test('accepts exactly one verified digest in plain or colon-separated form', () => {
  assert.equal(verifyReleaseSigner(line(a), ('2F:'.repeat(31) + '2F')), a);
  assert.equal(verifyReleaseSigner(line(a.toUpperCase()), a), a);
});

test('rejects missing, partial, malformed and different signer fingerprints', () => {
  for (const bad of ['', a.slice(0, 62), b, a.replace('f', 'x'), `:${a}`]) {
    assert.throws(() => verifyReleaseSigner(line(a), bad));
  }
  assert.throws(() => verifyReleaseSigner('', a));
});

test('rejects multiple signers, even when one matches', () => {
  assert.throws(() => verifyReleaseSigner(line(a) + line(b, 2), a));
  assert.throws(() => verifyReleaseSigner(line(a) + line(a, 2), a));
});
