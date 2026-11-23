import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// Load the shim directly AND via the package name (resolved through npm overrides).
const shim = require('../vendor/aes-shim');
// GramJS resolves it from its own folder, so resolve from there too.
const viaName = createRequire(require.resolve('telegram'))('@cryptography/aes');

const key = Buffer.alloc(32).map((_, i) => i * 7 + 1);
const iv = Buffer.alloc(32).map((_, i) => 255 - i * 3);
const msg = Buffer.alloc(64).map((_, i) => i * 11 + 5);
const be = (w: Uint32Array) => {
  const b = Buffer.alloc(w.length * 4);
  w.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4));
  return b.toString('hex');
};

// Vectors captured from the original @cryptography/aes@0.1.1 on 2026-11-23.
const IGE_ENC = '8ce8ba40f80b4281e73fbdf5e146b229069a2adc0307a59f99e7ff86e7d274a236b853f74b9a10d5be33a3734edb28697d1418d4a541da9bd2a0da48f490e6fb';
const IGE_DEC = 'bee35cb7cba466155c73605d845034ec2b7d21dbb7cb1153a0b0749be3a21b92b9bfe215177093b72c73ae1f059cdd67249cee2d318206f42fee4a3c72c12ebd';
const BLOCK = '660ddf02875d0836044d988006605656';

describe('aes-shim (MIT replacement for @cryptography/aes)', () => {
  it('package name resolves to the shim', () => {
    expect(viaName.IGE).toBe(shim.IGE);
  });
  it('IGE encrypt matches the original library', () => {
    expect(be(new shim.IGE(key, iv).encrypt(msg))).toBe(IGE_ENC);
  });
  it('IGE decrypt matches the original library', () => {
    expect(be(new shim.IGE(key, iv).decrypt(msg))).toBe(IGE_DEC);
  });
  it('IGE round-trips', () => {
    const enc = Buffer.from(be(new shim.IGE(key, iv).encrypt(msg)), 'hex');
    expect(be(new shim.IGE(key, iv).decrypt(enc))).toBe(Buffer.from(msg).toString('hex'));
  });
  it('AES block (default export, word input) matches the original', () => {
    const out = new shim.default(new Uint32Array([1, 2, 3, 4, 5, 6, 7, 8])).encrypt(new Uint32Array([9, 10, 11, 12]));
    expect(out).toBeInstanceOf(Uint32Array);
    expect(be(out)).toBe(BLOCK);
  });
});
