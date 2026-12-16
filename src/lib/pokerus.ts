import { t } from "./i18n";
import type { Mon, SaveFile } from "./model";

export type PokerusState = "none" | "infected" | "cured";

export const strainOf = (b: number) => b >> 4;
export const daysOf = (b: number) => b & 15;
export const maxDays = (strain: number) => (strain & 3) + 1;
export const pokerusState = (b: number): PokerusState => (!b ? "none" : b & 15 ? "infected" : "cured");

const goldSilver = (save: SaveFile, m: Mon) => save.gen === 2 || (m.originGame >= 39 && m.originGame <= 41);

// gsc has a bug where the strain can only roll 1-8 (or a weird strain 0). gen 3 on rolls 1-15 but skips 8
export function strains(save: SaveFile, m: Mon) {
  return goldSilver(save, m) ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15];
}

export function setPokerus(save: SaveFile, m: Mon, state: PokerusState, strain = strainOf(m.pokerus), days?: number) {
  if (state === "none") {
    m.pokerus = 0;
    return;
  }
  const list = strains(save, m);
  const s = list.includes(strain) ? strain : list[Math.floor(Math.random() * list.length)];
  const d = state === "cured" ? 0 : Math.min(Math.max(days ?? maxDays(s), 1), maxDays(s));
  m.pokerus = (s << 4) | d;
}

export function pokerusIssue(save: SaveFile, m: Mon) {
  if (!save.has("pokerus") || m.bad || !m.pokerus) return null;
  const s = strainOf(m.pokerus), d = daysOf(m.pokerus);
  if (d > maxDays(s)) {
    return { text: t(maxDays(s) > 1 ? "Pokérus strain {strain} only lasts {max} days, not {days}" : "Pokérus strain {strain} only lasts {max} day, not {days}", { strain: s, max: maxDays(s), days: d }), severe: true };
  }
  // strain 0 with a day left does turn up from gen 5 on
  if (goldSilver(save, m) ? s > 8 : (s === 0 && !(save.gen >= 5 && d === 1)) || s === 8) {
    return { text: t(goldSilver(save, m) ? "Pokérus strain {strain} never shows up in Gold, Silver or Crystal" : "Pokérus strain {strain} never shows up in the games", { strain: s }), severe: true };
  }
  return null;
}

export function fixPokerus(save: SaveFile, m: Mon) {
  if (!pokerusIssue(save, m)) return;
  const s = strainOf(m.pokerus), d = daysOf(m.pokerus);
  let ns = s;
  if (goldSilver(save, m)) {
    if (s > 8) ns = ((s - 1) & 7) + 1;
  } else if (s === 0) {
    ns = 3 + Math.min(Math.max(d, 1), 4);
  } else if (s === 8) {
    ns = 7;
  }
  m.pokerus = (ns << 4) | Math.min(d, maxDays(ns));
}
