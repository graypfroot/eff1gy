import { Dex } from "@pkmn/dex";
import { readFileSync } from "node:fs";
import { build } from "./switch-common.mjs";

const real = (x) => x.isNonstandard !== "CAP" && x.isNonstandard !== "Custom" && x.isNonstandard !== "LGPE";
const dex = Dex.forGen(9);
const places = JSON.parse(readFileSync(new URL("./data/za-locations.json", import.meta.url), "utf8"));
const names = JSON.parse(readFileSync(new URL("./data/za-items.json", import.meta.url), "utf8"));
const present = JSON.parse(readFileSync(new URL("./data/za-present.json", import.meta.url), "utf8"));
const formIndex = (x) => {
  const base = dex.species.get(x.baseSpecies);
  return (base.formeOrder ?? [base.name]).indexOf(x.name);
};
const hasForm = (x) => (present[x.num] ?? []).includes(formIndex(x));
const inGame = (x) => real(x) && !!present[x.num] && (x.name === x.baseSpecies || hasForm(x));

await build({
  file: "za.json",
  dex,
  itemGen: 9,
  maxSpecies: 1025,
  maxMove: 920,
  maxItem: 2684,
  hasSpecies: inGame,
  hasForm,
  hasMove: real,
  locationGen: 0,
  extraLocations: places,
  extraItems: names,
});
