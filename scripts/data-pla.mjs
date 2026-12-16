import { Dex } from "@pkmn/dex";
import { readFileSync } from "node:fs";
import { build } from "./switch-common.mjs";

const real = (x) => x.isNonstandard !== "CAP" && x.isNonstandard !== "Custom" && x.isNonstandard !== "LGPE";
const dex = Dex.forGen(8);
const places = JSON.parse(readFileSync(new URL("./data/pla-locations.json", import.meta.url), "utf8"));
const present = JSON.parse(readFileSync(new URL("./data/pla-present.json", import.meta.url), "utf8"));
const formIndex = (x) => {
  const base = dex.species.get(x.baseSpecies);
  return (base.formeOrder ?? [base.name]).indexOf(x.name);
};
const hasForm = (x) => (present[x.num] ?? []).includes(formIndex(x));
const inGame = (x) => real(x) && !!present[x.num] && !x.isMega && !x.isPrimal && (x.name === x.baseSpecies || hasForm(x));

await build({
  file: "pla.json",
  dex,
  itemGen: 8,
  maxSpecies: 905,
  maxMove: 850,
  maxItem: 1828,
  hasSpecies: inGame,
  hasForm,
  hasMove: real,
  locationGen: 0,
  extraLocations: places,
  // arceus has its own pp for a lot of moves, and how big each one is decides two more numbers in the save
  pp: JSON.parse(readFileSync(new URL("./data/pla-pp.json", import.meta.url), "utf8")),
  body: JSON.parse(readFileSync(new URL("./data/pla-body.json", import.meta.url), "utf8")),
});
