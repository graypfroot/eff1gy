import type { Learnsets } from "./check";
import { rand32 } from "./bytes";
import flags from "../data/move-flags.json";
import friendship from "../data/friendship.json";
import { caughtEvolved, family, formBefore, oneOff } from "./encounters";
import { movesAt } from "./levels";
import type { Mon, SaveFile } from "./model";
import { TERA_NONE, TYPE_NAMES } from "./scblock/pkm";
import { AV_KEYS as AV } from "./lgpe/pb7";

const FRIENDSHIP = friendship as Record<string, number[]>;
// which bit is which move
const FLAGS = flags as { za: number[]; za2: number[]; pla: number[] };

// a pokemon the game made has more filled in than what you see: what it remembers, who had it, what it hatched with.
// this does that for the ones made from scratch. all of it comes from looking at lots of real ones

const genOf = (game: number) =>
  game >= 1 && game <= 5 || game === 15 ? 3 : game >= 7 && game <= 12 ? 4 : game >= 20 && game <= 23 ? 5 : game >= 24 && game <= 27 ? 6 : game >= 30 && game <= 33 ? 7 : game >= 44 && game <= 49 ? 8 : game >= 50 ? 9 : 0;

// "it was caught at..." only knows kinds of places, so every met location has the kind it counts as
const kinds = (s: string) => new Map(s.split(" ").map((x) => x.split(":").map(Number) as [number, number]));
const MET_XY = kinds("12:43 14:41 16:44 20:45 28:47 34:42 36:39 38:43 40:33 42:49 44:18 46:47 50:48 54:47 56:40 58:33 62:49 66:51 68:50 70:35 74:52 78:52 82:56 84:53 88:47 92:47 96:41 98:41 100:43 102:44 104:55 112:60 132:40 134:40 138:25 140:40 142:59 146:40 148:61 168:40");
const MET_ORAS = kinds("174:8 184:19 194:33 196:23 198:35 200:19 204:44 206:44 208:43 210:49 214:60 218:60 220:60 222:43 224:51 226:47 228:67 230:47 232:49 234:44 236:45 238:43 240:43 242:50 244:49 246:60 248:44 250:60 252:60 254:64 256:60 258:60 260:64 262:60 266:60 270:60 272:40 274:40 278:69 280:40 282:41 286:47 288:40 290:47 294:40 296:69 298:55 300:40 302:59 304:59 306:69 308:69 312:40 314:25 316:34 318:29 320:68 324:61 326:65 328:65 330:65 332:62 334:41 336:68 338:40 340:40 342:40 344:68 348:70");
const FEELINGS = [2, 3, 4, 5, 6, 7, 8, 9, 11, 14];
const MET = 1;
const HATCHED = 2;
const BANKED = 4;

// these only evolve by being traded, so someone else always had them for a moment
const TRADED = new Set([65, 68, 76, 94, 186, 199, 208, 212, 230, 233, 367, 368, 464, 466, 467, 474, 475, 477, 526, 534, 589, 617, 683, 685, 709, 711]);
// before gen 5 feebas wants to be pretty, after that it wants a trade
const MILOTIC = 350;
const FRIEND = "Eff1gy";
const EVO_COUNT: Record<number, number> = { 867: 49, 899: 20, 902: 294, 904: 20, 979: 20, 983: 3, 1000: 999 };

// how much it likes you before you've done anything. nearly all of them start the same
export function firstFriendship(save: SaveFile, species: number) {
  for (const [v, list] of Object.entries(FRIENDSHIP)) if (list.includes(species)) return Number(v);
  return save.gen >= 8 ? 50 : 70;
}

export function gameKey(save: SaveFile, m: Mon): number | string {
  if (save.gen === 1) return /Yellow/.test(save.game) ? "y" : "rb";
  if (save.gen === 2) return /Crystal/.test(save.game) ? "c" : "gs";
  return genOf(m.originGame) === save.gen ? m.originGame : save.ownGame;
}

// these only evolve when they know a certain move
const EVO_MOVE: Record<number, number> = { 899: 828, 904: 839, 1019: 913 };

// the moves it would have at its level
export function naturalMoves(save: SaveFile, m: Mon, learn: Learnsets | null) {
  if (!learn?.levels) return;
  // these never showed up in johto, so theirs are from back in kanto
  const visitor = save.gen === 2 && (m.species === 150 || (m.species >= 144 && m.species <= 146));
  const moves = movesAt(learn.levels, visitor ? "rb" : gameKey(save, m), m.species, m.form, m.level, (mv) => !!save.data.moves[mv]);
  const must = save.monExt === "pk9" ? EVO_MOVE[m.species] : 0;
  if (must && !moves.includes(must)) moves.splice(Math.min(moves.length, 3), 1, must);
  if (moves.length) for (let i = 0; i < 4; i++) save.setMove(m, i, moves[i] ?? 0);
}

const hatched = (m: Mon) => m.eggLocation > 0 && m.eggLocation !== 0xffff;

function remember(m: Mon, who: "ot" | "ht", memory: number, place: number) {
  m.x[`${who}Memory`] = memory;
  m.x[`${who}Intensity`] = memory ? 1 : 0;
  m.x[`${who}Feeling`] = memory === BANKED ? rand32() % 10 : memory ? FEELINGS[rand32() % FEELINGS.length] : 0;
  m.x[`${who}TextVar`] = place;
}

// it keeps what it learned before it evolved as well
const known = (save: SaveFile, m: Mon, learn: Learnsets | null) =>
  new Set(family(m.species).flatMap((sp) => learn?.levels?.of(gameKey(save, m), sp, formBefore(m, sp)) ?? []).filter(([, lv]) => lv <= m.level).map(([mv]) => mv));

const hex = (moves: number[], has: Set<number>, size: number) => {
  const b = new Uint8Array(size);
  moves.forEach((mv, i) => { if (mv && has.has(mv)) b[i >> 3] |= 1 << (i & 7); });
  return b;
};

export function finish(save: SaveFile, m: Mon, learn: Learnsets | null) {
  const gen = save.gen;
  // with only one ability to pick from, the bit that picks it stays empty. trapinch had two though, and that sticks around
  if (gen === 3 && new Set(save.info(m)?.a ?? []).size < 2) m.abilityNum = m.species === 329 || m.species === 330 ? m.pid & 1 : 0;
  // feebas had to win a lot of beauty contests (or eat the right poffins) first
  if ((gen === 3 || gen === 4 || save.monExt === "pb8") && m.species === MILOTIC && !m.fateful) m.x.beauty = m.x.sheen = 255;
  // fossils from galar always get three perfect ones
  if (save.monExt === "pk8" && m.species >= 880 && m.species <= 883) {
    const best = [0, 1, 2, 3, 4, 5].sort((a, b) => m.ivs[b] - m.ivs[a]).slice(0, 3);
    m.ivs = m.ivs.map((v, i) => (best.includes(i) ? 31 : v));
  }
  if (gen < 6) return;
  const og = genOf(m.originGame);
  // evolving these takes doing something a certain number of times, and the game keeps count
  // in scarlet and violet those two just have to know the move
  const count = save.monExt === "pk9" && (m.species === 899 || m.species === 904) ? 0 : EVO_COUNT[m.species];
  if (count && (save.monExt === "pa8" || !caughtEvolved(m)) && !m.fateful && ["pk8", "pa8", "pk9"].includes(save.monExt)) m.x.evoCount = count;

  // gifts in paldea come with your language filled in as their handler's, even without a handler
  if (save.monExt === "pk9" && m.x.htLanguage === 0 && !m.fateful && (m.metLocation === 80 || m.metLocation === 130)) m.x.htLanguage = m.language;
  // how high a level it obeys at is the level it was met at
  if (m.x.obedience !== undefined) m.x.obedience = m.metLevel;

  // its tera type is one it had when it was caught, whatever it got changed to since
  if (save.monExt === "pk9" && m.x.teraOrig !== undefined && !m.fateful && ![1017, 1024].includes(m.species)) {
    const mine = save.info(m)?.t ?? [], first = save.data.species[family(m.species).at(-1)!]?.t ?? mine;
    m.x.teraOrig = oneOff(m)?.t ?? Math.max(0, TYPE_NAMES.indexOf(first.find((x) => mine.includes(x)) ?? first[0] ?? "Normal"));
    if (m.x.teraOver === m.x.teraOrig) m.x.teraOver = TERA_NONE;
  }
  // z-a marks every move that's been upgraded, arceus every one that's been mastered
  if (save.monExt === "pa9") m.moves.forEach((mv, i) => { if (!mv) m.pp[i] = 35; });
  if (save.monExt === "pa9") {
    const has = known(save, m, learn);
    m.xs.plus = [...hex(FLAGS.za, has, 34), ...hex(FLAGS.za2, has, 10)].map((v) => v.toString(16).padStart(2, "0")).join("");
  }
  if (save.monExt === "pa8") m.xs.mastered = [...hex(FLAGS.pla, known(save, m, learn), 8)].reverse().map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
  // every level up in let's go gives a point in one stat. giving all of them that many always covers it
  if (save.monExt === "pb7") for (const k of AV) m.x[k] = Math.max(m.x[k] ?? 0, Math.min(200, m.level - m.metLevel));

  if (hatched(m) && learn?.levels) {
    // a galarian mr. mime lays galarian mr. mimes, no incense and no mime jr.
    const root = (m.species === 122 || m.species === 866) && og >= 8 ? 122 : family(m.species).at(-1)!;
    const game = gameKey(save, m);
    const first = learn.levels.of(game, root, root === 122 ? 1 : formBefore(m, root)).filter(([, lv]) => lv === 1).map(([mv]) => mv);
    const gens = [og];
    const eggs = m.moves.filter((mv) => mv && learn.eggOnly(m.species, mv, gens));
    const all = [...new Set([...first, ...eggs])].slice(-4);
    m.relearn = [0, 1, 2, 3].map((i) => all[i] ?? 0);
  }

  const bank = gen === 6 || gen === 7;
  if (bank && og && og < gen) {
    m.x.handler = 1;
    m.xs.htName = save.trainer.name;
    m.x.htGender = save.trainer.gender & 1;
    m.x.htFriendship = m.friendship;
    remember(m, "ht", BANKED, 0);
  } else if ((TRADED.has(m.species) || m.species === MILOTIC) && m.x.handler !== undefined && !m.xs.htName && save.monExt !== "pa8") {
    m.xs.htName = FRIEND;
    m.x.htGender = 0;
    m.x.htFriendship = 70;
    if ("htLanguage" in m.x) m.x.htLanguage = m.language;
    if (gen === 6) remember(m, "ht", BANKED, 0);
  }

  if (bank && og === 6 && !m.fateful) {
    const oras = m.originGame >= 26;
    if (hatched(m)) remember(m, "ot", HATCHED, oras ? 29 : 43);
    else remember(m, "ot", MET, (oras ? MET_ORAS : MET_XY).get(m.metLocation) ?? 0);
  }
}
