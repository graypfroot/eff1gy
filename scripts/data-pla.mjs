import { Dex } from "@pkmn/dex";
import { build } from "./switch-common.mjs";

const real = (x) => x.isNonstandard !== "CAP" && x.isNonstandard !== "Custom" && x.isNonstandard !== "LGPE";

await build({
  file: "pla.json",
  dex: Dex.forGen(8),
  itemGen: 8,
  maxSpecies: 905,
  maxMove: 850,
  maxItem: 1828,
  hasSpecies: (s) => real(s) && !s.isMega && !s.isPrimal,
  hasMove: real,
  locationGen: 0,
});
