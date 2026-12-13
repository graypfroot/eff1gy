import type { GenData } from "../data";

export interface Limits {
  maxSpecies: number;
  maxMove: number;
  maxItem: number;
  maxAbility: number;
  laterForm: (name: string) => boolean;
}

export function restrict(d: GenData, limits: Limits): GenData {
  const species = d.species.slice(0, limits.maxSpecies + 1).map((s) => {
    if (!s?.f) return s;
    const cut = s.f.findIndex((f) => limits.laterForm(f.n));
    if (cut < 0) return s;
    const { f, ...rest } = s;
    return cut > 1 ? { ...rest, f: f.slice(0, cut) } : rest;
  });
  return {
    ...d,
    maxSpecies: limits.maxSpecies,
    maxMove: limits.maxMove,
    species,
    moves: d.moves.slice(0, limits.maxMove + 1),
    items: new Map([...d.items].filter(([id]) => id <= limits.maxItem)),
    abilities: d.abilities?.slice(0, limits.maxAbility + 1),
  };
}
