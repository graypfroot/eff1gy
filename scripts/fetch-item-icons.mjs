import sharp from "sharp";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "public", "items");
const dataDir = join(here, "..", "src", "data");
const BASE = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items";

export const slug = (name) =>
  name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’.]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const names = new Set();
for (const f of readdirSync(dataDir).filter((f) => f.endsWith(".json"))) {
  const items = JSON.parse(readFileSync(join(dataDir, f), "utf8")).items;
  if (items) for (const n of Object.values(items)) if (typeof n === "string" && n && !/^\?+$|^#/.test(n)) names.add(slug(n));
}
names.delete("");
names.delete("none");

await mkdir(out, { recursive: true });
const jobs = [...names];
const have = [];
async function worker() {
  for (;;) {
    const s = jobs.pop();
    if (!s) return;
    const file = join(out, `${s}.png`);
    if (existsSync(file)) {
      have.push(s);
      continue;
    }
    const res = await fetch(`${BASE}/${s}.png`).catch(() => null);
    if (!res?.ok) continue;
    const png = await sharp(Buffer.from(await res.arrayBuffer())).trim().resize(40, 40, { fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 9, palette: true }).toBuffer();
    await writeFile(file, png);
    have.push(s);
  }
}
await Promise.all(Array.from({ length: 24 }, worker));
await writeFile(join(dataDir, "item-icons.json"), JSON.stringify(have.sort()) + "\n");
console.log(`${have.length} of ${names.size} items have icons`);
