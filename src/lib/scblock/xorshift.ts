function advance(s: number) {
  s = (s ^ (s << 2)) >>> 0;
  s = (s ^ (s >>> 15)) >>> 0;
  s = (s ^ (s << 13)) >>> 0;
  return s;
}

function popcount(v: number) {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

export class XorShift32 {
  private state: number;
  private counter = 0;

  constructor(seed: number) {
    let s = seed >>> 0;
    for (let i = popcount(s); i > 0; i--) s = advance(s);
    this.state = s;
  }

  next(): number {
    const c = this.counter;
    const out = (this.state >>> (c << 3)) & 0xff;
    if (c === 3) {
      this.state = advance(this.state);
      this.counter = 0;
    } else {
      this.counter = c + 1;
    }
    return out;
  }

  next32(): number {
    const a = this.next();
    const b = this.next();
    const c = this.next();
    return (a | (b << 8) | (c << 16) | (this.next() << 24)) >>> 0;
  }

  crypt(src: Uint8Array, so: number, dst: Uint8Array, d0: number, len: number) {
    let i = 0;
    while (i < len && this.counter !== 0) dst[d0 + i] = src[so + i++] ^ this.next();
    let s = this.state;
    for (; i + 4 <= len; i += 4) {
      dst[d0 + i] = src[so + i] ^ (s & 0xff);
      dst[d0 + i + 1] = src[so + i + 1] ^ ((s >>> 8) & 0xff);
      dst[d0 + i + 2] = src[so + i + 2] ^ ((s >>> 16) & 0xff);
      dst[d0 + i + 3] = src[so + i + 3] ^ (s >>> 24);
      s = advance(s);
    }
    this.state = s;
    while (i < len) dst[d0 + i] = src[so + i++] ^ this.next();
  }
}
