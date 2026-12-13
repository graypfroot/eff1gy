const SECTOR = 0x1000;

function w32(d: Uint8Array, o: number, v: number) {
  d[o] = v & 0xff;
  d[o + 1] = (v >>> 8) & 0xff;
  d[o + 2] = (v >>> 16) & 0xff;
  d[o + 3] = (v >>> 24) & 0xff;
}

function checksum3(sector: Uint8Array) {
  let s = 0;
  for (let i = 0; i < 0xf80; i += 4) {
    s = (s + ((sector[i] | (sector[i + 1] << 8) | (sector[i + 2] << 16) | (sector[i + 3] << 24)) >>> 0)) >>> 0;
  }
  return ((s >>> 16) + (s & 0xffff)) & 0xffff;
}

export type Kind3 = "RS" | "E" | "FRLG";

export function blankGen3(kind: Kind3): Uint8Array {
  const file = new Uint8Array(0x20000);
  for (let slot = 0; slot < 2; slot++) {
    for (let i = 0; i < 14; i++) {
      const id = (i + 3 + slot * 4) % 14;
      const s = file.subarray(slot * 14 * SECTOR + i * SECTOR, slot * 14 * SECTOR + (i + 1) * SECTOR);
      if (id === 0) {
        s.set([0xbb, 0xbc, 0xbd, 0xff, 0xff, 0xff, 0xff, 0xff]);
        s[0xa] = 0x39; s[0xb] = 0x30;
        s[0xc] = 0x31; s[0xd] = 0xd4;
        if (kind === "FRLG") { w32(s, 0xac, 1); w32(s, 0xf20, 0xcafe1234); }
        if (kind === "E") { w32(s, 0xac, 0x1234abcd); s[0x900] = 7; }
      }
      if (id === 1) {
        const key = kind === "E" ? 0x1234abcd : kind === "FRLG" ? 0xcafe1234 : 0;
        const money = kind === "FRLG" ? 0x290 : 0x490;
        w32(s, money, (3000 ^ key) >>> 0);
        const bag = money + 8;
        const pockets = { RS: [0x0c8, 0x360], E: [0x0c8, 0x3b0], FRLG: [0x078, 0x360] }[kind];
        for (let o = pockets[0]; o < pockets[1]; o += 4) { s[bag + o + 2] = key & 0xff; s[bag + o + 3] = (key >> 8) & 0xff; }
      }
      s[0xff4] = id;
      w32(s, 0xff8, 0x08012025);
      w32(s, 0xffc, 10 + slot);
      const sum = checksum3(s);
      s[0xff6] = sum & 0xff;
      s[0xff7] = sum >> 8;
    }
  }
  return file;
}

export function blankGen1(jp = false): Uint8Array {
  const d = new Uint8Array(0x8000);
  const o = jp
    ? { tid: 0x25fb, items: 0x25c4, pc: 0x27dc, party: 0x2ed5, box: 0x302d, sum: 0x3594 }
    : { tid: 0x2605, items: 0x25c9, pc: 0x27e6, party: 0x2f2c, box: 0x30c0, sum: 0x3523 };
  d.set(jp ? [0x92, 0x8c, 0x93, 0x50] : [0x80, 0x81, 0x82, 0x50], 0x2598);
  d[o.tid] = 0x30; d[o.tid + 1] = 0x39;
  for (const p of [o.items, o.pc, o.party, o.box]) d[p + 1] = 0xff;
  let s = 0;
  for (let i = 0x2598; i < o.sum; i++) s = (s + d[i]) & 0xff;
  d[o.sum] = ~s & 0xff;
  return d;
}

export function blankGen2(crystal: boolean, jp = false): Uint8Array {
  const d = new Uint8Array(0x8000);
  const o = jp
    ? crystal
      ? { party: 0x281a, box: 0x2d10, items: 0x2402, key: 0x242c, balls: 0x2447, pc: 0x2461, end: 0x2ae2, s1: 0x2d0d, s2: 0x7f0d, names: 0x26e5 }
      : { party: 0x283e, box: 0x2d10, items: 0x2400, key: 0x242a, balls: 0x2445, pc: 0x245f, end: 0x2c8b, s1: 0x2d0d, s2: 0x7f0d, names: 0x2708 }
    : crystal
      ? { party: 0x2865, box: 0x2d10, items: 0x2420, key: 0x244a, balls: 0x2465, pc: 0x247f, end: 0x2b82, s1: 0x2d0d, s2: 0x1f0d, names: 0x2703 }
      : { party: 0x288a, box: 0x2d6c, items: 0x241f, key: 0x2449, balls: 0x2464, pc: 0x247e, end: 0x2d68, s1: 0x2d69, s2: 0x7e6d, names: 0x2727 };
  const [boxes, split, stride] = jp ? [9, 6, 0x54a] : [14, 7, 0x450];
  d[0x2009] = 0x30; d[0x200a] = 0x39;
  d.set(jp ? [0x92, 0x8c, 0x93, 0x50] : [0x80, 0x81, 0x82, 0x50], 0x200b);
  for (const p of [o.party, o.box, o.items, o.key, o.balls, o.pc]) d[p + 1] = 0xff;
  for (let b = 0; b < boxes; b++) {
    d[(b < split ? 0x4000 + b * stride : 0x6000 + (b - split) * stride) + 1] = 0xff;
    const digit = 0xf6 + ((b + 1) % 10);
    d.set(jp ? [0x1c, 0xac, 0x87, 0x8c, digit, 0x50] : [0x81, 0x8e, 0x97, digit, 0x50], o.names + b * 9);
  }
  let s = 0;
  for (let i = 0x2009; i <= o.end; i++) s = (s + d[i]) & 0xffff;
  for (const p of [o.s1, o.s2]) { d[p] = s & 0xff; d[p + 1] = s >> 8; }
  return d;
}
