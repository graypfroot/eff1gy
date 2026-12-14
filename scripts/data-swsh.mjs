import { Dex } from "@pkmn/dex";
import { readFileSync } from "node:fs";
import { build } from "./switch-common.mjs";

const inGame = (x) => !x.isNonstandard || x.isNonstandard === "Unobtainable";
const places = JSON.parse(readFileSync(new URL("./data/swsh-locations.json", import.meta.url), "utf8"));

await build({
  file: "swsh.json",
  dex: Dex.forGen(8),
  itemGen: 8,
  maxSpecies: 898,
  maxMove: 826,
  maxItem: 1607,
  hasSpecies: inGame,
  hasMove: inGame,
  locationGen: 8,
  extraLocations: places,
});
