import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "sprites");
const BASE = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon";
const MAX = 1025;

await mkdir(join(root, "s"), { recursive: true });
const jobs = [];
for (let id = 1; id <= MAX; id++) {
  jobs.push({ url: `${BASE}/${id}.png`, out: join(root, `${id}.png`) });
  jobs.push({ url: `${BASE}/shiny/${id}.png`, out: join(root, "s", `${id}.png`) });
}

let done = 0;
const missing = [];
async function worker() {
  for (;;) {
    const job = jobs.pop();
    if (!job) return;
    if (!existsSync(job.out)) {
      try {
        const res = await fetch(job.url);
        if (!res.ok) throw new Error(String(res.status));
        const png = await sharp(Buffer.from(await res.arrayBuffer())).trim().png({ compressionLevel: 9, palette: true }).toBuffer();
        await writeFile(job.out, png);
      } catch (e) {
        missing.push(`${job.url} (${e.message})`);
      }
    }
    if (++done % 400 === 0) console.log(`${done} / ${MAX * 2}`);
  }
}
await Promise.all(Array.from({ length: 24 }, worker));
console.log(`done, ${missing.length} missing`);
if (missing.length) console.log(missing.slice(0, 20).join("\n"));
