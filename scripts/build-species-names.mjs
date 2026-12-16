// what every pokemon is called in the other languages the games come in, out of pokeapi. only the ones that differ from english
import { readFileSync, writeFileSync } from "node:fs";
const csv = readFileSync(new URL("./.cache/pokemon_species_names.csv", import.meta.url), "utf8").trim().split(/\r?\n/).slice(1);
const CODE = { 1: 1, 5: 3, 8: 4, 6: 5, 7: 7, 3: 8, 12: 9, 4: 10 };
const names = {}, english = {};
for (const line of csv) {
  const [sp, lang, ...rest] = line.split(",");
  const name = rest[0].replace(/^"|"$/g, "").trim();
  if (lang === "9") english[sp] = name;
  else if (CODE[lang]) (names[CODE[lang]] ??= {})[sp] = name;
}
const out = {};
for (const [code, t] of Object.entries(names)) out[code] = Object.fromEntries(Object.entries(t).filter(([sp, n]) => n && n !== english[sp]));
writeFileSync(new URL("../src/data/species-names.json", import.meta.url), JSON.stringify(out));
console.log(Object.entries(out).map(([k, v]) => `${k}:${Object.keys(v).length}`).join(" "));
