import { Dex } from "@pkmn/dex";
import { build } from "./switch-common.mjs";

const real = (x) => x.isNonstandard !== "CAP" && x.isNonstandard !== "Custom" && x.isNonstandard !== "LGPE";

await build({
  file: "za.json",
  dex: Dex.forGen(9),
  itemGen: 9,
  maxSpecies: 1025,
  maxMove: 920,
  maxItem: 2684,
  hasSpecies: real,
  hasMove: real,
  locationGen: 0,
});
