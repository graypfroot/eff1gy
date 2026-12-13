import { build, PATTERNS } from "./data-n3ds.mjs";

await build({
  gen: 7,
  maxSpecies: 807,
  maxMove: 728,
  maxItem: 959,
  maxAbility: 233,
  locations: {
    30001: "Link Trade (NPC)", 30002: "Link Trade", 30009: "Unova", 30010: "Kalos", 30011: "Pokémon Link",
    30012: "Pokémon GO", 30013: "Kanto (Virtual Console)", 30015: "Alola", 30016: "Poké Pelago",
    30017: "Johto (Virtual Console)",
    60001: "Stranger", 60002: "Nursery Helpers", 60003: "Treasure Hunter", 60004: "Old Hot-Springs Visitor",
  },
  fixForms(name, forms, make) {
    if (name === "Scatterbug" || name === "Spewpa") return PATTERNS.map((p) => make(name, `${name}-${p}`));
    if (name === "Xerneas") return [make(name, "Xerneas-Neutral"), make(name, "Xerneas-Active")];
    if (name === "Zygarde" && forms.length === 5) {
      const power = (label) => {
        const f = make(label.startsWith("Zygarde-10%") ? "Zygarde-10%" : "Zygarde", label);
        const id = forms[4].ai[0];
        return { ...f, a: f.a.map(() => forms[4].a[0]), ai: f.ai.map(() => id) };
      };
      forms[2] = power("Zygarde-10%-C");
      forms[3] = power("Zygarde-50%-C");
    }
    return forms;
  },
});
