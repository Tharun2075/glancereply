type Input = string | Uint8Array | Uint32Array;
export default class AES {
  constructor(key: Input);
  encrypt(message: Input): Uint32Array;
  decrypt(message: Input): Uint32Array;
}
export class IGE {
  constructor(key: Input, iv: Input);
  encrypt(message: Input): Uint32Array;
  decrypt(message: Input): Uint32Array;
}
