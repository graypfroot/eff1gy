import { Dex } from "@pkmn/dex";
import { readFileSync } from "node:fs";
import { build } from "./switch-common.mjs";

const places = JSON.parse(readFileSync(new URL("./data/sv-locations.json", import.meta.url), "utf8"));
const names = JSON.parse(readFileSync(new URL("./data/sv-items.json", import.meta.url), "utf8"));

const inGame = (x) => !x.isNonstandard || x.isNonstandard === "Unobtainable";

await build({
  file: "sv.json",
  dex: Dex.forGen(9),
  itemGen: 9,
  maxSpecies: 1025,
  maxMove: 919,
  maxItem: 2557,
  hasSpecies: inGame,
  hasMove: inGame,
  locationGen: 9,
  extraLocations: places,
  extraItems: { ...names, ...Object.fromEntries(Array.from({ length: 130 }, (_, i) => [2160 + i, `TM${100 + i}`])) },
});
