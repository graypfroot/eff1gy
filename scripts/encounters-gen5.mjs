import { closeSync, openSync, readdirSync, readSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "data", "gen5-encounters.json");
const dir = process.argv[2];
if (!dir) throw new Error("usage: node scripts/encounters-gen5.mjs <folder with the .nds files>");

const GAMES = { IRBO: [21, "a/1/2/6"], IRAO: [20, "a/1/2/6"], IREO: [23, "a/1/2/7"], IRDO: [22, "a/1/2/7"] };
const SLOTS = [12, 12, 12, 5, 5, 5, 5];

function rom(file) {
  const fd = openSync(file, "r");
  const read = (off, len) => {
    const b = Buffer.alloc(len);
    readSync(fd, b, 0, len, off);
    return b;
  };
  const h = read(0, 0x200);
  const fnt = read(h.readUInt32LE(0x40), h.readUInt32LE(0x44));
  const fat = read(h.readUInt32LE(0x48), h.readUInt32LE(0x4c));
  const ids = new Map();
  const walk = (id, prefix) => {
    const e = (id & 0xfff) * 8;
    let p = fnt.readUInt32LE(e);
    let file = fnt.readUInt16LE(e + 4);
    for (let len = fnt[p++]; len; len = fnt[p++]) {
      const name = fnt.toString("latin1", p, p + (len & 0x7f));
      p += len & 0x7f;
      if (len & 0x80) {
        walk(fnt.readUInt16LE(p), `${prefix}${name}/`);
        p += 2;
      } else ids.set(prefix + name, file++);
    }
  };
  walk(0xf000, "");
  const get = (path) => {
    const i = ids.get(path);
    const start = fat.readUInt32LE(i * 8);
    return read(start, fat.readUInt32LE(i * 8 + 4) - start);
  };
  return { code: h.toString("latin1", 12, 16), get, close: () => closeSync(fd) };
}

function narc(buf) {
  let o = buf.readUInt16LE(0x0c);
  const btaf = buf.readUInt32LE(o + 4);
  const count = buf.readUInt16LE(o + 8);
  const entries = Array.from({ length: count }, (_, i) => [buf.readUInt32LE(o + 12 + i * 8), buf.readUInt32LE(o + 16 + i * 8)]);
  o += btaf;
  o += buf.readUInt32LE(o + 4);
  return entries.map(([s, e]) => buf.subarray(o + 8 + s, o + 8 + e));
}

const games = {};
for (const name of readdirSync(dir).filter((n) => /\.nds$/i.test(n))) {
  const r = rom(join(dir, name));
  const hit = GAMES[r.code];
  if (!hit) {
    r.close();
    continue;
  }
  const [game, encPath] = hit;
  const zones = narc(r.get("a/0/1/2"))[0];
  const tables = narc(r.get(encPath));
  const t = (games[game] = {});
  for (let z = 0; z < zones.length / 48; z++) {
    const id = zones.readUInt16LE(z * 48 + 20) & 0x1fff;
    if (id === 0x1fff || !tables[id]) continue;
    const at = zones.readUInt16LE(z * 48 + 26) & 0x3ff;
    const table = tables[id];
    for (let season = 0; season < table.length / 232; season++) {
      let p = season * 232 + 8;
      for (const n of SLOTS) {
        for (let k = 0; k < n; k++, p += 4) {
          const sp = table.readUInt16LE(p) & 0x7ff;
          const [lo, hi] = [table[p + 2], table[p + 3]];
          if (!sp || !lo) continue;
          const list = (t[at] ??= []);
          if (!list.some(([s, a, b]) => s === sp && a === lo && b === hi)) list.push([sp, lo, hi]);
        }
      }
    }
  }
  r.close();
  console.log(name, "->", game, Object.keys(t).length, "places");
}
writeFileSync(out, JSON.stringify(games));
