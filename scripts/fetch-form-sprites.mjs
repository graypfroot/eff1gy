import sharp from "sharp";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "public", "sprites", "f");
const cache = join(here, ".cache");
const CSV = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv";
const BASE = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon";

async function csv(name) {
  await mkdir(cache, { recursive: true });
  const file = join(cache, `${name}.csv`);
  if (!existsSync(file)) await writeFile(file, await (await fetch(`${CSV}/${name}.csv`)).text());
  const [head, ...rows] = (await readFile(file, "utf8")).trim().split(/\r?\n/).map((l) => l.split(","));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const [pokemon, forms] = await Promise.all([csv("pokemon"), csv("pokemon_forms")]);
const jobs = [];
for (const p of pokemon) {
  if (+p.id > 10000) jobs.push({ slug: p.identifier, file: p.id });
}
for (const f of forms) {
  if (+f.pokemon_id < 10000 && f.form_identifier && f.is_default === "0") {
    jobs.push({ slug: f.identifier, file: `${f.pokemon_id}-${f.form_identifier}` });
  }
}

await mkdir(join(root, "s"), { recursive: true });
const have = new Set();
const queue = jobs.flatMap((j) => [{ ...j, shiny: false }, { ...j, shiny: true }]);
async function worker() {
  for (;;) {
    const job = queue.pop();
    if (!job) return;
    const out = join(root, job.shiny ? "s" : "", `${job.slug}.png`);
    if (!existsSync(out)) {
      try {
        const res = await fetch(`${BASE}/${job.shiny ? "shiny/" : ""}${job.file}.png`);
        if (!res.ok) continue;
        await writeFile(out, await sharp(Buffer.from(await res.arrayBuffer())).trim().png({ compressionLevel: 9, palette: true }).toBuffer());
      } catch {
        continue;
      }
    }
    if (!job.shiny) have.add(job.slug);
  }
}
await Promise.all(Array.from({ length: 24 }, worker));
const list = [...have].sort();
await writeFile(join(here, "..", "src", "data", "form-sprites.json"), JSON.stringify(list));
console.log(`${list.length} form sprites`);
