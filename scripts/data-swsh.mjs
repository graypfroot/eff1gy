import { Dex } from "@pkmn/dex";
import { build } from "./switch-common.mjs";

const inGame = (x) => !x.isNonstandard || x.isNonstandard === "Unobtainable";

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
});
