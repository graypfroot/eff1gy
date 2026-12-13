const SBOX = new Uint8Array(256);
const INV = new Uint8Array(256);
{
  const exp = new Uint8Array(256);
  const log = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x ^= ((x << 1) ^ (x & 0x80 ? 0x11b : 0)) & 0xff;
  }
  for (let i = 0; i < 256; i++) {
    const inv = i === 0 ? 0 : exp[(255 - log[i]) % 255];
    let s = inv;
    for (let k = 1; k < 5; k++) s ^= ((inv << k) | (inv >> (8 - k))) & 0xff;
    s ^= 0x63;
    SBOX[i] = s;
    INV[s] = i;
  }
}

const xtime = (b: number) => ((b << 1) ^ (b & 0x80 ? 0x1b : 0)) & 0xff;

function mul(a: number, b: number) {
  let r = 0;
  for (; b; b >>= 1, a = xtime(a)) if (b & 1) r ^= a;
  return r;
}

export class Aes128 {
  private rk = new Uint8Array(176);

  constructor(key: Uint8Array) {
    if (key.length !== 16) throw new Error("AES-128 needs a 16-byte key");
    const rk = this.rk;
    rk.set(key);
    for (let i = 16, rcon = 1; i < 176; i += 4) {
      let t = [rk[i - 4], rk[i - 3], rk[i - 2], rk[i - 1]];
      if (i % 16 === 0) {
        t = [SBOX[t[1]] ^ rcon, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]];
        rcon = xtime(rcon);
      }
      for (let k = 0; k < 4; k++) rk[i + k] = rk[i - 16 + k] ^ t[k];
    }
  }

  private addKey(s: Uint8Array, round: number) {
    for (let i = 0; i < 16; i++) s[i] ^= this.rk[round * 16 + i];
  }

  encrypt(block: Uint8Array): Uint8Array {
    let s = block.slice(0, 16);
    this.addKey(s, 0);
    for (let round = 1; round <= 10; round++) {
      const t = new Uint8Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) t[c * 4 + r] = SBOX[s[((c + r) & 3) * 4 + r]];
      if (round < 10) {
        for (let c = 0; c < 16; c += 4) {
          const [a, b, d, e] = [t[c], t[c + 1], t[c + 2], t[c + 3]];
          const all = a ^ b ^ d ^ e;
          t[c] = a ^ all ^ xtime(a ^ b);
          t[c + 1] = b ^ all ^ xtime(b ^ d);
          t[c + 2] = d ^ all ^ xtime(d ^ e);
          t[c + 3] = e ^ all ^ xtime(e ^ a);
        }
      }
      s = t;
      this.addKey(s, round);
    }
    return s;
  }

  decrypt(block: Uint8Array): Uint8Array {
    let s = block.slice(0, 16);
    this.addKey(s, 10);
    for (let round = 9; round >= 0; round--) {
      const t = new Uint8Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) t[((c + r) & 3) * 4 + r] = INV[s[c * 4 + r]];
      s = t;
      this.addKey(s, round);
      if (round > 0) {
        for (let c = 0; c < 16; c += 4) {
          const [a, b, d, e] = [s[c], s[c + 1], s[c + 2], s[c + 3]];
          s[c] = mul(a, 14) ^ mul(b, 11) ^ mul(d, 13) ^ mul(e, 9);
          s[c + 1] = mul(a, 9) ^ mul(b, 14) ^ mul(d, 11) ^ mul(e, 13);
          s[c + 2] = mul(a, 13) ^ mul(b, 9) ^ mul(d, 14) ^ mul(e, 11);
          s[c + 3] = mul(a, 11) ^ mul(b, 13) ^ mul(d, 9) ^ mul(e, 14);
        }
      }
    }
    return s;
  }
}
