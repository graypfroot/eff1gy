import raw from "../data/cards.json";
import { family } from "./encounters";
import type { Mon, SaveFile } from "./model";

export interface Card {
  id: number;
  sp: number;
  form: number;
  lv: number;
  met: number;
  loc: number;
  eggLoc: number;
  egg: 0 | 1;
  ball: number;
  tid: number;
  sid: number;
  ot: string[];
  otg: number;
  shiny: number;
  pid: number;
  nature: number;
  gender: number;
  ivs: number[];
  ability: number;
  relearn: number[];
  lang: number;
  game: number;
  title: string;
}

export type Field = "form" | "level" | "ball" | "trainer" | "shiny" | "nature" | "gender" | "ivs" | "ability" | "relearn" | "language" | "game";

const DEFAULTS = { id: 0, form: 0, eggLoc: 0, egg: 0, tid: -1, sid: -1, ot: [], otg: 3, shiny: 1, pid: -1, nature: -1, gender: 3, ivs: [255, 255, 255, 255, 255, 255], ability: 4, relearn: [0, 0, 0, 0], lang: 0, game: 0 };
const CARDS = raw as unknown as Record<string, Partial<Card>[]>;
const BY_SPECIES = new Map<string, Map<number, Card[]>>();
for (const [gen, list] of Object.entries(CARDS)) {
  const m = new Map<number, Card[]>();
  for (const slim of list) {
    const c = { ...DEFAULTS, ...slim } as Card;
    c.met ??= c.lv;
    m.set(c.sp, [...(m.get(c.sp) ?? []), c]);
  }
  BY_SPECIES.set(gen, m);
}

const FORM_CHANGES = new Set([25, 351, 386, 412, 421, 479, 487, 492, 493, 555, 641, 642, 645, 646, 647, 648, 649, 658, 676, 681, 718, 720, 741, 746, 773, 774, 778, 800]);

export function cardGen(game: number) {
  if (game >= 1 && game <= 5) return 3;
  if (game === 7 || game === 8 || (game >= 10 && game <= 12)) return 4;
  if (game >= 20 && game <= 23) return 5;
  if (game >= 24 && game <= 27) return 6;
  if (game >= 30 && game <= 33) return 7;
  if (game === 44 || game === 45) return 8;
  if (game === 50 || game === 51) return 9;
  return 0;
}

// home wipes relearn moves and ability patches exist from swsh on, so only trust those where the card's own games kept the data
function untouched(save: SaveFile, gen: number) {
  if (gen <= 5) return save.gen === gen;
  if (gen <= 7) return save.gen <= 7 && save.gen >= 6;
  if (gen === 8) return /Sword|Shield/.test(save.game);
  return /Scarlet|Violet/.test(save.game);
}

function sameText(a: string, b: string) {
  const n = (s: string) => s.normalize("NFKC").replace(/[\u2018\u2019\u02bc]/g, "'").replace(/\s+/g, "").toLowerCase();
  return n(a) === n(b);
}

function shinyPid(t: { tid: number; sid: number }, pid: number) {
  return ((t.tid ^ t.sid ^ (pid >>> 16) ^ (pid & 0xffff)) & 0xffff) < 16;
}

function sameMoves(a: number[], b: number[]) {
  const x = a.filter(Boolean).sort();
  const y = b.filter(Boolean).sort();
  return x.length === y.length && x.every((v, i) => v === y[i]);
}

// transporter and pal park give pokemon a new met place and level, home doesn't
function keepsMet(save: SaveFile, gen: number) {
  return gen >= 6 || untouched(save, gen);
}

const hiddenAbility = (save: SaveFile, m: Mon) => (save.gen === 5 ? !!m.x.hiddenAbility : m.abilityNum === 4);

export function misses(save: SaveFile, m: Mon, c: Card): Field[] {
  const out: Field[] = [];
  const gen = cardGen(m.originGame);
  const met = keepsMet(save, gen);
  if (c.sp === m.species && !FORM_CHANGES.has(c.sp) && m.form !== c.form) out.push("form");
  const hatched = c.egg === 1;
  if (met && !hatched && m.metLevel !== c.met && m.metLevel !== c.lv) out.push("level");
  if (!hatched && m.level < c.lv) out.push("level");
  if (m.ball !== c.ball) out.push("ball");
  if (c.tid >= 0) {
    if (!c.ot.some((ot) => sameText(m.otName, ot))) out.push("trainer");
    if (c.otg < 2 && m.otGender !== c.otg) out.push("trainer");
  }
  const shiny = save.isShiny(m);
  const want = c.shiny === 0 ? shinyPid(c.tid >= 0 ? c : m, c.pid) : c.shiny === 2 ? true : c.shiny === 3 ? false : null;
  if (want !== null && want !== shiny) out.push("shiny");
  if (c.nature >= 0 && save.nature(m) !== c.nature) out.push("nature");
  if (c.gender < 2 && save.gender(m) !== (c.gender ? "F" : "M")) out.push("gender");
  const fixed = c.ivs.filter((v) => v <= 31);
  if (fixed.length) {
    if (c.ivs.some((v, i) => v <= 31 && m.ivs[i] !== v)) out.push("ivs");
  } else if (c.ivs[0] >= 0xfc && c.ivs[0] <= 0xfe && m.ivs.filter((v) => v === 31).length < c.ivs[0] - 0xfb) out.push("ivs");
  if (untouched(save, gen)) {
    if (gen <= 7 && (c.ability === 2) !== hiddenAbility(save, m) && c.ability !== 4) out.push("ability");
    if (!sameMoves(m.relearn, c.relearn)) out.push("relearn");
  }
  if (c.lang && m.language !== c.lang) out.push("language");
  if (c.game && m.originGame !== c.game) out.push("game");
  return [...new Set(out)];
}

function candidates(m: Mon) {
  const gen = cardGen(m.originGame);
  const bySpecies = BY_SPECIES.get(String(gen));
  if (!bySpecies) return [];
  return family(m.species).flatMap((s) => bySpecies.get(s) ?? []);
}

function claims(save: SaveFile, m: Mon, c: Card) {
  if (c.tid >= 0) return m.tid === c.tid && m.sid === c.sid;
  if (!keepsMet(save, cardGen(m.originGame)) || c.loc < 0) return false;
  return c.egg ? m.eggLocation === c.eggLoc : m.metLocation === c.loc;
}

export interface CardMatch {
  card: Card;
  misses: Field[];
  fixedTrainer: boolean;
}

export function matchCard(save: SaveFile, m: Mon): CardMatch | null {
  if (m.isEgg || m.bad) return null;
  let best: CardMatch | null = null;
  for (const c of candidates(m)) {
    if (!claims(save, m, c)) continue;
    const miss = misses(save, m, c);
    const pick = { card: c, misses: miss, fixedTrainer: c.tid >= 0 };
    if (!best || miss.length < best.misses.length || (miss.length === best.misses.length && pick.fixedTrainer && !best.fixedTrainer)) best = pick;
    if (!miss.length && pick.fixedTrainer) break;
  }
  return best;
}

export function hasCards(m: Mon) {
  return cardGen(m.originGame) > 0;
}

export function cardsFor(gen: number, species: number): Card[] {
  return BY_SPECIES.get(String(gen))?.get(species) ?? [];
}
