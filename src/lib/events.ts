import { t } from "./i18n";
import raw from "../data/events.json";
import { NATURES } from "./data";
import type { Mon, SaveFile } from "./model";
import { cardGen, cardPid, hasCards, matchCard, type Card, type CardMatch, type Field } from "./cards";
import { shinyPid5 } from "./fromcard";
import { eventGirl } from "./rng";

interface Ev {
  g: number;
  lv: number;
  gift?: 1;
  shiny: 0 | 1 | 2;
  nature?: string;
  gender?: string;
  ivs?: number[];
  perfect?: number;
  ball?: string;
  jp?: 1;
}

const EVENTS = raw as unknown as Record<string, Ev[]>;
const MYTHICAL = new Set([151, 251, 385, 386, 490, 491, 492, 493, 494, 647, 648, 649, 719, 720, 721, 801, 802, 807, 893]);
const CAUGHT_IN_GAME: Record<number, number[]> = {
  491: [10, 11, 12], 493: [10, 11, 12], 494: [20, 21], 386: [26, 27], 801: [30, 31, 32, 33], 151: [44, 45], 647: [44, 45], 648: [50, 51],
};
const NO_EVENT_NEEDED = new Set([15, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 47, 48, 49, 52]);

export function eventGen(game: number) {
  if ((game >= 1 && game <= 5) || game === 15) return 3;
  if (game === 7 || game === 8 || (game >= 10 && game <= 12)) return 4;
  if (game >= 20 && game <= 23) return 5;
  if (game >= 24 && game <= 27) return 6;
  if ((game >= 30 && game <= 33) || (game >= 35 && game <= 43)) return 7;
  if (game === 34 || (game >= 44 && game <= 49)) return 8;
  if (game >= 50 && game <= 52) return 9;
  return 0;
}

// the é in poké ball gave me so much shit lol, every poke ball event just silently didnt match
const ballName = (save: SaveFile, m: Mon) =>
  (save.lists.balls.find(([v]) => v === m.ball)?.[1] ?? "").normalize("NFD").toLowerCase().replace(/[^a-z]/g, "");

function matches(save: SaveFile, m: Mon, e: Ev, og: number) {
  const hatched = m.eggLocation > 0 && m.eggLocation !== 0xffff;
  const sameLevel = og >= 5 || save.gen === og;
  if (e.lv && !hatched && (sameLevel ? m.metLevel !== e.lv : m.level < e.lv)) return false;
  const shiny = save.isShiny(m);
  if ((e.shiny === 2 && !shiny) || (e.shiny === 0 && shiny)) return false;
  const nature = save.nature(m);
  if (e.nature && nature >= 0 && NATURES[nature]?.toLowerCase() !== e.nature.toLowerCase()) return false;
  if (e.gender && save.gender(m) !== e.gender) return false;
  if (e.ivs && e.ivs.some((v, i) => v >= 0 && m.ivs[i] !== v)) return false;
  if (e.perfect && m.ivs.filter((v) => v === 31).length < e.perfect) return false;
  if (e.ball && e.ball !== "pokeball" && save.has("ball") && ballName(save, m) !== e.ball) return false;
  if (e.jp && m.language !== 1) return false;
  return true;
}

export function knownEvent(save: SaveFile, m: Mon) {
  const og = eventGen(m.originGame);
  return (EVENTS[m.species] ?? []).some((e) => e.g === og && matches(save, m, e, og));
}

export interface EventIssue {
  text: string;
  severe: boolean;
  fix: "ball" | "fateful" | "card" | null;
}

const FIELDS: Record<Field, () => string> = {
  form: () => t("Form"),
  level: () => t("Met level"),
  ball: () => t("Ball"),
  trainer: () => t("Trainer"),
  shiny: () => t("Shiny"),
  nature: () => t("Nature"),
  gender: () => t("Gender"),
  ivs: () => t("IVs"),
  ability: () => t("Ability"),
  relearn: () => t("Relearn moves"),
  language: () => t("Language"),
  game: () => t("Game"),
  pid: () => "PID",
};

export function eventCard(save: SaveFile, m: Mon): Card | null {
  if (!hasCards(m)) return null;
  const hit = matchCard(save, m);
  return hit && !hit.misses.length ? hit.card : null;
}

function cardIssues(m: Mon, hit: CardMatch): EventIssue[] {
  const event = hit.card.title;
  if (!hit.misses.length) {
    if (m.fateful || !hit.fixedTrainer || hit.card.loc === 30011 || cardGen(m.originGame) === 3) return [];
    return [{ text: t("Matches the {event} event, but isn't marked as an event Pokémon", { event }), severe: true, fix: "fateful" }];
  }
  if (!m.fateful) return [];
  const fields = hit.misses.map((f) => FIELDS[f]()).join(", ");
  return [{ text: t("Doesn't fit the {event} event: {fields}", { event, fields }), severe: hit.fixedTrainer, fix: hit.fixedTrainer ? "card" : null }];
}

export function eventIssues(save: SaveFile, m: Mon): EventIssue[] {
  if (m.isEgg || m.bad || save.gen < 3) return [];
  const og = eventGen(m.originGame);
  if (!og) return [];
  const out: EventIssue[] = [];
  const name = save.data.species[m.species]?.n ?? "This Pokémon";
  if (og >= 4 && save.has("ball") && ballName(save, m) === "cherishball" && !m.fateful) {
    out.push({ text: t("Cherish Ball only comes with event Pokémon"), severe: true, fix: "ball" });
  }
  const hatched = m.eggLocation > 0 || m.eggDate.some(Boolean);
  const inGame = CAUGHT_IN_GAME[m.species]?.includes(m.originGame);
  // the dream world handed out an arceus, and bank gives a celebi
  const handed = m.metLocation === 30011 || (og === 5 && m.metLocation === 75);
  if (og >= 4 && MYTHICAL.has(m.species) && !m.fateful && !inGame && !handed && !NO_EVENT_NEEDED.has(m.originGame) && !hatched) {
    out.push({ text: t("{name} only comes from events, but this one isn't marked as an event Pokémon", { name }), severe: true, fix: "fateful" });
  }
  const hit = hasCards(m) ? matchCard(save, m) : null;
  if (hit) {
    out.push(...cardIssues(m, hit));
    return out;
  }
  if (m.fateful && !NO_EVENT_NEEDED.has(m.originGame) && !knownEvent(save, m)) {
    out.push({ text: t("Doesn't match any {name} event Eff1gy knows about", { name }), severe: false, fix: null });
  }
  return out;
}

function fitCard(save: SaveFile, m: Mon, hit: CardMatch) {
  const c = hit.card;
  for (const f of hit.misses) {
    if (f === "level") m.metLevel = c.met || c.lv;
    if (f === "ball") m.ball = c.ball;
    if (f === "trainer") {
      m.otName = c.ot[0] ?? m.otName;
      if (c.otg < 2) m.otGender = c.otg;
      else if (cardGen(m.originGame) === 3) m.otGender = eventGirl(m) ?? m.otGender;
    }
    if (f === "shiny") save.setShiny(m, c.shiny === 0 ? !save.isShiny(m) : c.shiny === 2);
    if (f === "shiny" || f === "pid") {
      m.pid = cardPid(c, m) ?? (cardGen(m.originGame) === 5 && c.shiny === 2 ? shinyPid5(m, m.pid & 0xff, c.ability) : m.pid);
      m.ec = c.ec ?? m.ec;
    }
    if (f === "nature" && c.nature >= 0) {
      if (m.statNature === m.nature) m.statNature = c.nature;
      m.nature = c.nature;
    }
    if (f === "ivs") {
      if (c.ivs.some((v) => v <= 31)) c.ivs.forEach((v, i) => { if (v <= 31) m.ivs[i] = v; });
      else {
        const need = c.ivs[0] - 0xfb - m.ivs.filter((v) => v === 31).length;
        [...m.ivs.keys()].sort((a, b) => m.ivs[b] - m.ivs[a]).filter((i) => m.ivs[i] !== 31).slice(0, need).forEach((i) => (m.ivs[i] = 31));
      }
    }
    if (f === "relearn") m.relearn = [...c.relearn];
    const language = c.langs?.[0] ?? c.lang;
    if (f === "language" && language) {
      const plain = !m.isNicknamed || m.nickname === save.defaultName(m.species, m.language);
      m.language = language;
      if (plain) m.nickname = save.defaultName(m.species, language);
    }
    const game = c.games?.includes(save.ownGame) ? save.ownGame : c.games?.[0] ?? c.game;
    if (f === "game" && game) m.originGame = game;
  }
}

export function fixEvents(save: SaveFile, m: Mon) {
  for (const i of eventIssues(save, m)) {
    if (!i.severe) continue;
    if (i.fix === "ball") m.ball = 4;
    if (i.fix === "fateful") m.fateful = true;
    if (i.fix === "card") {
      const hit = matchCard(save, m);
      if (hit) fitCard(save, m, hit);
    }
  }
}
