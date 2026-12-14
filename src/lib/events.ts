import { t } from "./i18n";
import raw from "../data/events.json";
import { NATURES } from "./data";
import type { Mon, SaveFile } from "./model";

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
  fix: "ball" | "fateful" | null;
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
  if (og >= 4 && MYTHICAL.has(m.species) && !m.fateful && !inGame && !NO_EVENT_NEEDED.has(m.originGame) && !hatched) {
    out.push({ text: t("{name} only comes from events, but this one isn't marked as an event Pokémon", { name }), severe: true, fix: "fateful" });
  }
  if (m.fateful && !NO_EVENT_NEEDED.has(m.originGame) && !knownEvent(save, m)) {
    out.push({ text: t("Doesn't match any {name} event Eff1gy knows about", { name }), severe: false, fix: null });
  }
  return out;
}

export function fixEvents(save: SaveFile, m: Mon) {
  for (const i of eventIssues(save, m)) {
    if (!i.severe) continue;
    if (i.fix === "ball") m.ball = 4;
    if (i.fix === "fateful") m.fateful = true;
  }
}
