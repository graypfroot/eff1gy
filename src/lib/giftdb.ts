import { stoodOn } from "./encounters";
import raw from "../data/events.json";
import { check, type Learnsets } from "./check";
import { NATURES } from "./data";
import { eventGen } from "./events";
import type { Mon, SaveFile } from "./model";
import { applyShowdown, key, type ShowdownSet } from "./showdown";

export interface Gift {
  g: number;
  lv: number;
  sp: number;
  fn?: string;
  moves?: string[];
  h?: 1;
  gift?: 1;
  shiny: 0 | 1 | 2;
  nature?: string;
  gender?: string;
  ivs?: number[];
  perfect?: number;
  ball?: string;
  jp?: 1;
}

const ALL = raw as unknown as Record<string, Gift[]>;
const STATS = ["HP", "Atk", "Def", "Spe", "SpA", "SpD"] as const;

export function giftGen(save: SaveFile) {
  return save.gen;
}

function ownGame(save: SaveFile) {
  const mine = save.ownGame;
  if (eventGen(mine) === save.gen) return mine;
  return save.lists.games.find(([v]) => eventGen(v) === save.gen)?.[0] ?? mine;
}

export function eventPlace(save: SaveFile) {
  if (save.gen === 3) return 255;
  return save.lists.locations.find(([, n]) => /^(a )?pok[eé]mon event$/i.test(n))?.[0] ?? null;
}

export function gifts(save: SaveFile) {
  const gen = giftGen(save);
  if (!gen || eventPlace(save) === null) return [];
  const out: Gift[] = [];
  const seen = new Set<string>();
  for (const list of Object.values(ALL)) {
    for (const e of list) {
      if (e.gift || e.g !== gen || !save.data.species[e.sp]) continue;
      const k = JSON.stringify(e);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(e);
    }
  }
  return out.sort((a, b) => a.sp - b.sp || a.lv - b.lv);
}

export function workingGifts(save: SaveFile, make: () => Mon, learn: Learnsets | null) {
  return gifts(save).flatMap((e) => {
    const r = buildGift(save, e, make, learn);
    return r?.ok ? [{ gift: e, mon: r.mon }] : [];
  });
}

export function giftName(save: SaveFile, e: Gift) {
  return e.fn ?? save.data.species[e.sp]?.n ?? `#${e.sp}`;
}

export function buildGift(save: SaveFile, e: Gift, make: () => Mon, learn: Learnsets | null = null) {
  const place = eventPlace(save);
  if (place === null) return null;
  const probe = make();
  save.setSpecies(probe, e.sp);
  if (probe.species !== e.sp) return null;
  if (e.fn) {
    const form = save.data.species[e.sp]?.f?.findIndex((f) => f?.n === e.fn) ?? -1;
    if (form < 0) return null;
    probe.form = form;
  }
  const hidden = e.h ? save.abilityOptions(probe).find(([, l]) => /\(H\)$/.test(l))?.[1].replace(/\s*\(H\)$/, "") : undefined;
  const ivs: ShowdownSet["ivs"] = {};
  const sd = (i: number) => ({ HP: "HP", Atk: "Atk", Def: "Def", Spe: "Spe", SpA: "SpA", SpD: "SpD" })[STATS[i]] as keyof ShowdownSet["ivs"];
  e.ivs?.forEach((v, i) => {
    if (v >= 0) ivs[sd(i)] = save.has("gbStats") ? v * 2 : v;
  });
  const set: ShowdownSet = {
    species: giftName(save, e),
    level: e.lv || 1,
    shiny: e.shiny === 2,
    gender: e.gender === "M" || e.gender === "F" ? e.gender : undefined,
    nature: e.nature,
    ability: hidden,
    moves: e.moves ?? [],
    evs: {},
    ivs,
  };
  const r = applyShowdown(save, make(), set);
  if ("error" in r) return null;
  const m = r.mon;
  m.fateful = true;
  stoodOn(m, 0);
  if (save.has("origin")) m.originGame = ownGame(save);
  m.isNicknamed = false;
  m.nickname = save.defaultName(m.species, m.language);
  if (save.has("met")) {
    m.metLocation = place;
    m.metLevel = e.lv || m.level;
    m.eggLocation = save.monExt === "pb8" ? 0xffff : 0;
  }
  if (save.has("ball") && e.ball) m.ball = save.lists.balls.find(([, n]) => key(n) === key(e.ball!))?.[0] ?? m.ball;
  if (e.jp && save.lists.languages.some(([v]) => v === 1)) m.language = 1;
  if (e.nature && save.gen >= 3) {
    const n = NATURES.findIndex((x) => key(x) === key(e.nature!));
    if (n >= 0 && save.nature(m) !== n) save.setNature(m, n);
  }
  save.fixup(m);
  m.dirty = true;
  const issues = check(save, m, learn);
  return { mon: m, issues, ok: !m.bad && issues.length === 0 };
}
