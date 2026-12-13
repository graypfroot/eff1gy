import { Dex } from "@pkmn/dex";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "data", "learn");
await mkdir(out, { recursive: true });

function reachable(gen) {
  if (gen <= 2) return [1, 2];
  return Array.from({ length: gen - 2 }, (_, i) => i + 3);
}

const all = Dex.species.all().filter((s) => s.num >= 1);
async function collect(dex) {
  const out = new Map();
  for (const s of all) {
    const data = await dex.learnsets.get(s.id);
    const moves = new Map();
    for (const [id, how] of Object.entries(data.learnset ?? {})) {
      const num = Dex.moves.get(id).num;
      if (num >= 1) moves.set(num, new Set(how.map((h) => parseInt(h, 10))));
    }
    out.set(s.id, moves);
  }
  return out;
}
const modern = await collect(Dex);
const classic = await collect(Dex.forGen(2));

function family(num) {
  const ids = new Set();
  for (const s of all.filter((x) => x.num === num)) {
    for (let cur = s; cur?.exists; cur = cur.prevo ? Dex.species.get(cur.prevo) : null) ids.add(cur.id);
  }
  return [...ids];
}

for (let gen = 1; gen <= 9; gen++) {
  const dex = Dex.forGen(gen);
  const maxSpecies = Math.max(...dex.species.all().filter((s) => s.gen <= gen && s.num > 0).map((s) => s.num));
  const maxMove = Math.max(...dex.moves.all().filter((m) => m.gen <= gen && m.num > 0).map((m) => m.num));
  const ok = reachable(gen);
  const bytes = Math.ceil((maxMove + 1) / 8);
  const sets = {};
  for (let num = 1; num <= maxSpecies; num++) {
    const bits = new Uint8Array(bytes);
    for (const id of family(num)) {
      for (const [move, gens] of (gen <= 2 ? classic : modern).get(id) ?? []) {
        if (move > maxMove) continue;
        if (ok.some((g) => gens.has(g))) bits[move >> 3] |= 1 << (move & 7);
      }
    }
    sets[num] = Buffer.from(bits).toString("base64");
  }
  await writeFile(join(out, `gen${gen}.json`), JSON.stringify({ maxMove, sets }));
  console.log(`gen ${gen}: ${maxSpecies} species, moves to ${maxMove}`);
}
