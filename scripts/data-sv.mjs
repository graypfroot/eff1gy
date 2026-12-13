import { Dex } from "@pkmn/dex";
import { build } from "./switch-common.mjs";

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
  extraItems: Object.fromEntries(Array.from({ length: 130 }, (_, i) => [2160 + i, `TM${100 + i}`])),
});
