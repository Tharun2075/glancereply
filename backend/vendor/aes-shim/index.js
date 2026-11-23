'use strict';
// MIT drop-in replacement for @cryptography/aes (GPL-3.0) used by GramJS.
// Same API: default export AES (single block, 32-bit big-endian words), IGE(key, iv).
// The AES rounds come from node:crypto (aes-*-ecb, no padding).
const crypto = require('node:crypto');

function getWords(key) {
  if (key instanceof Uint32Array) return key;
  if (typeof key === 'string') key = Buffer.from(key, 'latin1');
  if (key instanceof Uint8Array) {
    const out = new Uint32Array(key.length >>> 2);
    for (let i = 0; i < out.length; i++) {
      const j = i * 4;
      out[i] = ((key[j] << 24) | (key[j + 1] << 16) | (key[j + 2] << 8) | key[j + 3]) >>> 0;
    }
    return out;
  }
  throw new Error('Unable to create 32-bit words');
}

function wordsToBytes(words) {
  const out = Buffer.alloc(words.length * 4);
  for (let i = 0; i < words.length; i++) out.writeUInt32BE(words[i] >>> 0, i * 4);
  return out;
}

function toBytes(v) {
  if (v instanceof Uint32Array) return wordsToBytes(v);
  if (typeof v === 'string') return Buffer.from(v, 'latin1');
  if (v instanceof Uint8Array) return Buffer.from(v.buffer, v.byteOffset, v.byteLength);
  throw new Error('Unable to create 32-bit words');
}

function ecb(keyBytes, decrypt) {
  const name = `aes-${keyBytes.length * 8}-ecb`;
  if (![16, 24, 32].includes(keyBytes.length)) throw new Error('Invalid key size');
  const c = decrypt
    ? crypto.createDecipheriv(name, keyBytes, null)
    : crypto.createCipheriv(name, keyBytes, null);
  c.setAutoPadding(false);
  return c;
}

class AES {
  constructor(key) {
    const k = toBytes(key);
    this._enc = ecb(k, false);
    this._dec = ecb(k, true);
  }
  encrypt(message) {
    return getWords(this._enc.update(toBytes(message).subarray(0, 16)));
  }
  decrypt(message) {
    return getWords(this._dec.update(toBytes(message).subarray(0, 16)));
  }
}

function xor16(a, b) {
  const out = Buffer.alloc(16);
  for (let i = 0; i < 16; i++) out[i] = a[i] ^ b[i];
  return out;
}

class IGE {
  constructor(key, iv) {
    const k = toBytes(key);
    this._iv = Buffer.from(toBytes(iv));
    if (this._iv.length !== 32) throw new Error('IGE needs a 32-byte iv');
    this._enc = ecb(k, false);
    this._dec = ecb(k, true);
  }
  // returns Uint32Array of big-endian words, like the original
  encrypt(message) {
    const text = toBytes(message);
    if (text.length % 16) throw new Error('IGE input must be a multiple of 16 bytes');
    const out = Buffer.alloc(text.length);
    let prevY = this._iv.subarray(0, 16);
    let prevX = this._iv.subarray(16, 32);
    for (let i = 0; i < text.length; i += 16) {
      const x = text.subarray(i, i + 16);
      const y = xor16(this._enc.update(xor16(x, prevY)), prevX);
      y.copy(out, i);
      prevX = x;
      prevY = y;
    }
    return getWords(out);
  }
  decrypt(message) {
    const data = toBytes(message);
    if (data.length % 16) throw new Error('IGE input must be a multiple of 16 bytes');
    const out = Buffer.alloc(data.length);
    let prevY = this._iv.subarray(16, 32);
    let prevX = this._iv.subarray(0, 16);
    for (let i = 0; i < data.length; i += 16) {
      const x = data.subarray(i, i + 16);
      const y = xor16(this._dec.update(xor16(x, prevY)), prevX);
      y.copy(out, i);
      prevX = x;
      prevY = y;
    }
    return getWords(out);
  }
}

module.exports = AES;
module.exports.default = AES;
module.exports.IGE = IGE;
module.exports.__esModule = true;
