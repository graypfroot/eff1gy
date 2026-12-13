import { build, PATTERNS } from "./data-n3ds.mjs";

await build({
  gen: 6,
  maxSpecies: 721,
  maxMove: 621,
  maxItem: 775,
  maxAbility: 191,
  locations: {
    30001: "Link Trade (NPC)", 30002: "Link Trade", 30009: "Unova", 30010: "Kalos", 30011: "Pokémon Link",
    60001: "Stranger", 60002: "Day-Care Couple", 60003: "Treasure Hunter", 60004: "Old Hot-Springs Visitor",
  },
  fixForms(name, forms, make) {
    if (name === "Scatterbug" || name === "Spewpa") return PATTERNS.map((p) => make(name, `${name}-${p}`));
    if (name === "Xerneas") return [make(name, "Xerneas-Neutral"), make(name, "Xerneas-Active")];
    return forms;
  },
});
