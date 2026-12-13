import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pages = join(here, "pages");
const data = join(here, "..", "src", "data");

const clean = (html) =>
  html
    .replace(/<sup[\s\S]*?<\/sup>/g, "")
    .replace(/<br\s*\/?>/gi, " / ")
    .replace(/<[^>]*>/g, "")
    .replace(/&#160;|&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\u2014/g, "-")
    .replace(/\s+/g, " ")
    .trim();

function table(file) {
  const html = readFileSync(file, "utf8");
  const out = {};
  for (const t of html.matchAll(/<table[\s\S]*?<\/table>/g)) {
    for (const row of t[0].matchAll(/<tr[\s\S]*?<\/tr>/g)) {
      const cells = [...row[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => clean(c[1]));
      if (cells.length < 3 || !/^\d+$/.test(cells[0])) continue;
      const name = cells[cells.length - 1];
      if (!name || /^-+$/.test(name)) continue;
      out[+cells[0]] = name;
    }
  }
  return out;
}

if (!existsSync(pages)) {
  console.log("no scripts/pages folder, nothing to do");
  process.exit(0);
}

const SHARED = {
  gen8: [
    ["swsh", (id) => id <= 1607],
    ["bdsp", (id) => id <= 1607 || (id >= 1808 && id <= 1822)],
    ["pla", (id) => id <= 1828],
  ],
};

for (const file of readdirSync(pages)) {
  const m = /^(locations|items)-(.+)\.html$/.exec(file);
  if (!m) continue;
  const [, kind, key] = m;
  const names = table(join(pages, file));
  for (const [game, has] of SHARED[key] ?? [[key, () => true]]) {
    const target = join(data, `${game}.json`);
    if (!existsSync(target)) {
      console.log(`skip ${file}, no ${game}.json`);
      continue;
    }
    const json = JSON.parse(readFileSync(target, "utf8"));
    json[kind] ??= {};
    let added = 0;
    let changed = 0;
    for (const [id, name] of Object.entries(names)) {
      if (+id === 0 || !has(+id) || /^\?+$/.test(name) || /unused/i.test(name)) continue;
      if (!(id in json[kind])) added++;
      else if (kind === "items" || json[kind][id] === name) continue;
      else changed++;
      json[kind][id] = name;
    }
    writeFileSync(target, JSON.stringify(json));
    console.log(`${game} ${kind}: ${added} new, ${changed} replaced`);
  }
}
