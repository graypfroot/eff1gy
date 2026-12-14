import { closeSync, openSync, readdirSync, readSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "data", "gen6-encounters.json");
const dir = process.argv[2];
if (!dir) throw new Error("usage: node scripts/encounters-gen6.mjs <folder with the decrypted .3ds files>");

const GAMES = { "CTR-P-EKJA": 24, "CTR-P-EK2A": 25, "CTR-P-ECLA": 26, "CTR-P-ECRA": 27 };
const SLOTS = 94;

function romfs(file) {
  const fd = openSync(file, "r");
  const read = (off, len) => {
    const b = Buffer.alloc(len);
    readSync(fd, b, 0, len, off);
    return b;
  };
  const ncch = read(0, 0x200).readUInt32LE(0x120) * 0x200;
  const head = read(ncch, 0x200);
  const code = head.toString("latin1", 0x150, 0x160).replace(/\0.*/, "");
  if (!(head[0x18f] & 4)) throw new Error(`${file} is still encrypted`);
  const base = ncch + head.readUInt32LE(0x1b0) * 0x200;
  const ivfc = read(base, 0x60);
  const block = 1 << ivfc.readUInt32LE(0x4c);
  const lv3 = base + Math.ceil((0x60 + ivfc.readUInt32LE(0x08)) / block) * block;
  const h = read(lv3, 0x28);
  const dirs = read(lv3 + h.readUInt32LE(0x0c), h.readUInt32LE(0x10));
  const files = read(lv3 + h.readUInt32LE(0x1c), h.readUInt32LE(0x20));
  const data = lv3 + h.readUInt32LE(0x24);
  const found = new Map();
  const walk = (d, prefix) => {
    const path = d === 0 ? "" : prefix + dirs.toString("utf16le", d + 0x18, d + 0x18 + dirs.readUInt32LE(d + 0x14)) + "/";
    for (let f = dirs.readUInt32LE(d + 0x0c); f !== 0xffffffff; f = files.readUInt32LE(f + 0x04)) {
      const name = files.toString("utf16le", f + 0x20, f + 0x20 + files.readUInt32LE(f + 0x1c));
      found.set(path + name, [data + Number(files.readBigUInt64LE(f + 0x08)), Number(files.readBigUInt64LE(f + 0x10))]);
    }
    for (let c = dirs.readUInt32LE(d + 0x08); c !== 0xffffffff; c = dirs.readUInt32LE(c + 0x04)) walk(c, path);
  };
  walk(0, "");
  return {
    code,
    get: (p) => read(...found.get(p)),
    close: () => closeSync(fd),
  };
}

function garc(buf) {
  const fato = buf.readUInt32LE(4);
  const dataOff = buf.readUInt32LE(0x10);
  const fatb = fato + buf.readUInt32LE(fato + 4);
  return Array.from({ length: buf.readUInt16LE(fato + 8) }, (_, i) => {
    const e = fatb + 0x0c + buf.readUInt32LE(fato + 0x0c + i * 4);
    return buf.subarray(dataOff + buf.readUInt32LE(e + 4), dataOff + buf.readUInt32LE(e + 8));
  });
}

function lz11(src) {
  if (src[0] !== 0x11) return src;
  let size = src.readUIntLE(1, 3);
  let p = 4;
  if (!size) {
    size = src.readUInt32LE(4);
    p = 8;
  }
  const res = Buffer.alloc(size);
  let o = 0;
  while (o < size) {
    const flags = src[p++];
    for (let bit = 7; bit >= 0 && o < size; bit--) {
      if (!(flags & (1 << bit))) {
        res[o++] = src[p++];
        continue;
      }
      const b0 = src[p];
      const kind = b0 >> 4;
      let len;
      let disp;
      if (kind === 0) {
        len = (((b0 & 0xf) << 4) | (src[p + 1] >> 4)) + 0x11;
        disp = (((src[p + 1] & 0xf) << 8) | src[p + 2]) + 1;
        p += 3;
      } else if (kind === 1) {
        len = (((b0 & 0xf) << 12) | (src[p + 1] << 4) | (src[p + 2] >> 4)) + 0x111;
        disp = (((src[p + 2] & 0xf) << 8) | src[p + 3]) + 1;
        p += 4;
      } else {
        len = kind + 1;
        disp = (((b0 & 0xf) << 8) | src[p + 1]) + 1;
        p += 2;
      }
      for (let k = 0; k < len && o < size; k++, o++) res[o] = res[o - disp];
    }
  }
  return res;
}

const games = {};
const put = (t, at, f, p) => {
  const sp = f.readUInt16LE(p) & 0x7ff;
  const [lo, hi] = [f[p + 2], f[p + 3]];
  if (!sp || !lo) return;
  const slots = (t[at] ??= []);
  if (!slots.some(([s, a, b]) => s === sp && a === lo && b === hi)) slots.push([sp, lo, hi]);
};

for (const name of readdirSync(dir).filter((n) => /\.(3ds|cci)$/i.test(n))) {
  const r = romfs(join(dir, name));
  const game = GAMES[r.code];
  if (!game) {
    r.close();
    continue;
  }
  const t = (games[game] = {});
  if (game >= 26) {
    // oras moved every table into one bundle at the end of the zone archive
    const zones = garc(r.get("a/0/1/3")).map(lz11);
    const en = zones[zones.length - 1];
    const off = (k) => en.readUInt32LE(4 + k * 4);
    for (let z = 0; z < en.readUInt16LE(2); z++) {
      if (off(z + 1) <= off(z)) continue;
      const head = zones[z].readUInt32LE(4);
      const at = zones[z].readUInt16LE(head + 28) & 0x1ff;
      for (let p = off(z) + 14; p + 4 <= off(z + 1); p += 4) put(t, at, en, p);
    }
    r.close();
    console.log(name, "->", game, Object.keys(t).length, "places");
    continue;
  }
  const zones = garc(r.get("a/0/1/2")).map(lz11);
  const list = zones[zones.length - 1];
  for (let z = 0; z < zones.length - 1; z++) {
    const f = zones[z];
    if (f.toString("latin1", 0, 2) !== "ZO") continue;
    const start = f.readUInt32LE(16);
    if (f.readUInt32LE(20) - start < 16 + SLOTS * 4) continue;
    const at = list.readUInt16LE(z * 56 + 28) & 0x1ff;
    for (let k = 0, p = start + 16; k < SLOTS; k++, p += 4) put(t, at, f, p);
  }
  r.close();
  console.log(name, "->", game, Object.keys(t).length, "places");
}
writeFileSync(out, JSON.stringify(games));
