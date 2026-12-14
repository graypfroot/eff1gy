import { t } from "./i18n";
import type { Mon, SaveFile } from "./model";
import { originGen } from "./check";
import { eventGen } from "./events";

const POKE = 4;
const SAFARI = 5;
const SPORT = 24;
const DREAM = 25;
const BEAST = 26;
const NATIONAL_PARK = 207;
const DREAM_PLACES = [75, 30015];
const SIMPLE = [1, 2, 3, 4, 12];
export const BALL_NAMES = ["", "Master Ball", "Ultra Ball", "Great Ball", "Poké Ball", "Safari Ball", "Net Ball", "Dive Ball", "Nest Ball",
  "Repeat Ball", "Timer Ball", "Luxury Ball", "Premier Ball", "Dusk Ball", "Heal Ball", "Quick Ball", "Cherish Ball", "Fast Ball",
  "Level Ball", "Lure Ball", "Heavy Ball", "Love Ball", "Friend Ball", "Moon Ball", "Sport Ball", "Dream Ball", "Beast Ball",
  "Strange Ball", "Poké (Hisui) Ball", "Great (Hisui) Ball", "Ultra (Hisui) Ball", "Feather Ball", "Wing Ball", "Jet Ball",
  "Heavy (Hisui) Ball", "Leaden Ball", "Gigaton Ball", "Origin Ball"];
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

function inGame(game: number) {
  const og = originGen(game);
  if (og === 3) return range(1, 12);
  if (game >= 10 && game <= 12) return range(1, 16);
  if (game === 7 || game === 8) return range(1, 24);
  if (og === 5) return [...range(1, 4), ...range(6, 16), DREAM];
  if (og === 6) return range(1, 25);
  return null;
}

export interface BallIssue {
  text: string;
  severe: boolean;
  fix: number | null;
}

export function ballIssues(save: SaveFile, m: Mon): BallIssue[] {
  if (m.isEgg || m.bad || !save.has("ball")) return [];
  const out: BallIssue[] = [];
  const name = (b: number) => save.lists.balls.find(([v]) => v === b)?.[1] ?? BALL_NAMES[b] ?? `Ball #${b}`;
  const game = save.lists.games.find(([v]) => v === m.originGame)?.[1] ?? "its game";
  const place = save.lists.locations.find(([v]) => v === m.metLocation)?.[1] ?? "";
  const ball = name(m.ball);
  const og = originGen(m.originGame);
  const same = save.gen === og;
  const hatched = (save.gen === 3 && m.metLevel === 0) || m.eggLocation > 0 || m.eggDate.some(Boolean);

  const allowed = inGame(m.originGame);
  if (allowed && !allowed.includes(m.ball)) {
    out.push({ text: t("{ball} doesn't exist in {game}", { ball, game }), severe: true, fix: POKE });
    return out;
  }
  if (m.ball >= 28 && m.ball <= 37 && m.originGame !== 47) {
    out.push({ text: t("Only Legends: Arceus Pokémon can be in a {ball}", { ball }), severe: true, fix: POKE });
  }
  if ([34, 42, 43].includes(m.originGame) && !SIMPLE.includes(m.ball)) {
    out.push({ text: t("{game} can't catch Pokémon in a {ball}", { game, ball }), severe: true, fix: POKE });
  }
  if (m.ball === BEAST && [34, 42, 43, 47].includes(m.originGame)) {
    out.push({ text: t("{game} can't catch Pokémon in a {ball}", { game, ball }), severe: true, fix: POKE });
  }
  const bred = (m.eggLocation > 0 && m.eggLocation !== 0xffff) || m.eggDate.some(Boolean);
  if (eventGen(m.originGame) >= 6 && bred && !m.fateful && [1, 16, 27].includes(m.ball)) {
    out.push({ text: t("Hatched Pokémon can't be in a {ball}", { ball }), severe: true, fix: POKE });
  }
  if (og >= 3 && og <= 5 && hatched && !m.fateful && m.ball !== POKE) {
    out.push({ text: t("Eggs in {game} always hatch in a Poké Ball", { game }), severe: true, fix: POKE });
  }
  if (same && og >= 3 && og <= 4 && !hatched) {
    const safari = place === "Safari Zone" || place === "Great Marsh";
    if (m.ball === SAFARI && !safari) out.push({ text: t("Safari Balls only work in a Safari Zone or the Great Marsh"), severe: true, fix: POKE });
    if (safari && m.ball !== SAFARI && !m.fateful) out.push({ text: t("Only Safari Balls can be used in the {place}", { place }), severe: true, fix: SAFARI });
  }
  if (same && (m.originGame === 7 || m.originGame === 8) && m.ball === SPORT && m.metLocation !== NATIONAL_PARK) {
    out.push({ text: t("Sport Balls only come from the Bug-Catching Contest"), severe: true, fix: POKE });
  }
  if (same && og === 5 && m.ball === DREAM && !m.fateful && !DREAM_PLACES.includes(m.metLocation)) {
    out.push({ text: t("Dream Balls only come from the Dream World or the Dream Radar"), severe: true, fix: POKE });
  }
  return out;
}

export function fixBalls(save: SaveFile, m: Mon) {
  for (let i = 0; i < 3; i++) {
    const issue = ballIssues(save, m).find((x) => x.severe && x.fix !== null);
    if (!issue || issue.fix === m.ball) return;
    m.ball = issue.fix!;
  }
}
