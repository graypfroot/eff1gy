import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dumps = process.argv.slice(2);
if (dumps.length !== 2) {
  console.log("usage: node scripts/encounters-lgpe.mjs <pikachu romfs folder> <eevee romfs folder>");
  process.exit(1);
}

const lgpe = JSON.parse(readFileSync("src/data/lgpe.json", "utf8"));
const PLACES = Object.entries(lgpe.locations).map(([id, name]) => [Number(id), name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()]);

function flat(buf) {
  const u32 = (o) => buf.readUInt32LE(o);
  const table = (p) => {
    const vt = p - buf.readInt32LE(p);
    const n = (buf.readUInt16LE(vt) - 4) / 2;
    const at = (i) => (i < n ? buf.readUInt16LE(vt + 4 + i * 2) : 0);
    return {
      u32: (i) => (at(i) ? u32(p + at(i)) : 0),
      u64: (i) => (at(i) ? buf.readBigUInt64LE(p + at(i)).toString(16).padStart(16, "0") : null),
      ref: (i) => (at(i) ? p + at(i) + u32(p + at(i)) : null),
    };
  };
  const list = (t, i) => {
    const r = t.ref(i);
    return r === null ? [] : Array.from({ length: u32(r) }, (_, k) => table(r + 4 + k * 4 + u32(r + 4 + k * 4)));
  };
  const str = (t, i) => {
    const r = t.ref(i);
    return r === null ? "" : buf.toString("utf8", r + 4, r + 4 + u32(r));
  };
  return { root: table(u32(0)), list, str };
}

// catch combo rare spawns. they show up in any zone at that zone's levels, the game picks them in code so they're not in the tables
const RARE = [1, 4, 7, 106, 107, 113, 131, 137, 143, 144, 145, 146, 147];
const STATIC_AT = { 143: ["Route 12", "Route 16"], 144: ["Seafoam Islands"], 145: ["Power Plant"], 146: ["Victory Road"], 150: ["Cerulean Cave"], 100: ["Power Plant"], 101: ["Power Plant"] };
const GIFT_AT = { 129: ["Route 4", "Mt. Moon"], 4: ["Route 24"] };
const placeNamed = (name) => PLACES.find(([, p]) => p === name.toLowerCase())[0];

function placeOf(label) {
  const name = label.split("/").pop().toLowerCase().replace(/\s*\(.*\)$/, "").replace(/ after$/, "").replace("isl", "islands").replace(/\s+$/, "");
  const hit = PLACES.find(([, p]) => p === name) ?? PLACES.find(([, p]) => p.startsWith(name) || name.startsWith(p));
  if (!hit) throw new Error(`no location for ${label}`);
  return hit[0];
}

const out = {};
for (const [i, dir] of dumps.entries()) {
  const game = [[42, "p"], [43, "e"]][i];
  const read = (path) => readFileSync(join(dir, path));
  const names = new Map();
  const zt = flat(read("bin/field/param/debug/area_zone_name_table.bin"));
  for (const area of zt.list(zt.root, 0)) for (const z of zt.list(area, 1)) names.set(z.u64(0), zt.str(z, 1));
  const enc = flat(read(`bin/field/param/encount/encount_data_${game[1]}.bin`));
  const table = {};
  const put = (place, row) => {
    const at = (table[place] ??= []);
    if (!at.some((r) => r.join() === row.join())) at.push(row);
  };
  for (const zone of enc.list(enc.root, 0)) {
    const label = names.get(zone.u64(0));
    if (!label) throw new Error(`zone ${zone.u64(0)} has no name`);
    const ranges = [];
    for (const [lo, hi, slots] of [[7, 8, 10], [15, 16, 18], [38, 39, 41]]) {
      const list = enc.list(zone, slots).filter((s) => s.u32(1));
      if (!list.length) continue;
      ranges.push([zone.u32(lo), zone.u32(hi)]);
      for (const s of list) put(placeOf(label), [s.u32(1), zone.u32(lo), zone.u32(hi)]);
    }
    if (!ranges.length) continue;
    const lo = Math.min(...ranges.map((r) => r[0]));
    const hi = Math.max(...ranges.map((r) => r[1]));
    for (const sp of RARE) put(placeOf(label), [sp, lo, hi]);
  }
  const ev = read("bin/script_event_data/event_encount.bin");
  for (let o = 0; o < ev.length; o += 64) {
    const row = [ev.readUInt16LE(o + 8), ev[o + 11], ev[o + 11]];
    for (const name of STATIC_AT[row[0]] ?? []) put(placeNamed(name), row);
  }
  const gifts = read("bin/script_event_data/add_poke.bin");
  for (let o = 0; o < gifts.length; o += 32) {
    const row = [gifts.readUInt16LE(o + 8), gifts[o + 11], gifts[o + 11]];
    put("*", row);
    for (const name of GIFT_AT[row[0]] ?? []) put(placeNamed(name), row);
  }
  const trades = read("bin/script_event_data/field_trade_data.bin");
  for (let o = 0; o < trades.length; o += 88) put("*", [trades.readUInt16LE(o + 8), trades.readUInt16LE(o + 12), trades.readUInt16LE(o + 12)]);
  out[game[0]] = table;
  console.log(`${game[0] === 42 ? "pikachu" : "eevee"}: ${Object.keys(table).length} places, ${Object.values(table).flat().length} slots`);
}
writeFileSync("scripts/data/lgpe-encounters.json", JSON.stringify(out) + "\n");
