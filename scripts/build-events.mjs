import { Dex } from "@pkmn/dex";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "data", "events.json");
const ORDER = ["hp", "atk", "def", "spe", "spa", "spd"];

function pack(e, kind, sp) {
  const ev = { g: e.generation, lv: e.level ?? 0, sp: sp.num };
  if (sp.forme) ev.fn = sp.name;
  if (e.moves?.length) ev.moves = e.moves.map((m) => Dex.moves.get(m).name);
  if (e.isHidden) ev.h = 1;
  if (kind === "gift") ev.gift = 1;
  ev.shiny = e.shiny === true ? 2 : e.shiny === 1 ? 1 : 0;
  if (e.nature) ev.nature = e.nature;
  if (e.gender) ev.gender = e.gender;
  if (e.ivs) ev.ivs = ORDER.map((k) => e.ivs[k] ?? -1);
  if (e.perfectIVs) ev.perfect = e.perfectIVs;
  if (e.pokeball) ev.ball = e.pokeball;
  if (e.japan) ev.jp = 1;
  return ev;
}

const own = new Map();
for (const s of Dex.species.all()) {
  if (s.num < 1) continue;
  const data = await Dex.learnsets.get(s.id);
  const list = [...(data?.eventData ?? []).map((e) => pack(e, "event", s)), ...(data?.encounters ?? []).map((e) => pack(e, "gift", s))];
  if (!list.length) continue;
  own.set(s.num, [...(own.get(s.num) ?? []), ...list]);
}

const events = {};
for (const s of Dex.species.all()) {
  if (s.num < 1 || events[s.num]) continue;
  const nums = new Set();
  for (const f of Dex.species.all().filter((x) => x.num === s.num)) {
    for (let cur = f; cur?.exists; cur = cur.prevo ? Dex.species.get(cur.prevo) : null) nums.add(cur.num);
  }
  const list = [...nums].flatMap((n) => own.get(n) ?? []);
  const seen = new Set();
  const uniq = list.filter((e) => {
    const k = JSON.stringify(e);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (uniq.length) events[s.num] = uniq;
}

await writeFile(out, JSON.stringify(events));
console.log(`${Object.keys(events).length} species with events`);

const hidden = { unreleased: {}, maleOnly: {} };
for (const gen of [5, 6, 7]) {
  const dex = Dex.forGen(gen);
  hidden.unreleased[gen] = [];
  hidden.maleOnly[gen] = [];
  for (const s of dex.species.all()) {
    if (s.num < 1 || s.forme || !s.exists || !s.abilities.H) continue;
    if (s.unreleasedHidden) hidden.unreleased[gen].push(s.num);
    if (s.maleOnlyHidden) hidden.maleOnly[gen].push(s.num);
  }
}
await writeFile(join(dirname(out), "hidden.json"), JSON.stringify(hidden));
console.log(`hidden abilities: ${[5, 6, 7].map((g) => `gen ${g} ${hidden.unreleased[g].length} unreleased, ${hidden.maleOnly[g].length} male only`).join("; ")}`);
