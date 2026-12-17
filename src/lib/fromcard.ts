import { stoodOn } from "./encounters";
import { rand32 } from "./bytes";
import { cardPid, cardSet, cardsFor, type Card } from "./cards";
import { eventGirl, rollSwapped } from "./rng";
import type { Learnsets } from "./check";
import { firstFriendship, naturalMoves } from "./likegame";
import { MODERN } from "./ribbons";
import type { Gender, Mon, SaveFile } from "./model";

const KANA = /[぀-ヿ]/, HANGUL = /[가-힣]/;

// cards for lots of languages list the trainer name in each. the first latin one is the english one
function trainerOf(c: Card, language: number): [name: string, language: number] {
  if (c.ot.length < 2) return [c.ot[0] ?? "", c.lang || (KANA.test(c.ot[0] ?? "") ? 1 : HANGUL.test(c.ot[0] ?? "") ? 8 : language)];
  if (language === 1) return [c.ot.find((o) => KANA.test(o)) ?? c.ot[0], 1];
  return [c.ot.find((o) => /^[\x20-\x7eÀ-ÿ]+$/.test(o)) ?? c.ot[0], 2];
}

// an older event can come along to a newer game, so those count too once there's nothing closer. the second one says which games it's from
const OLDER: Record<number, string[]> = { 5: ["4"], 6: ["5", "4"], 7: ["6", "5", "4"] };
export function cardsOf(save: SaveFile, species: number): [card: Card, set: string][] {
  const own = cardSet(save.ownGame);
  const mine = save.blank().language;
  // japan's gen 3 events were made in lots of different ways, so those are only for japanese games
  const abroad = (c: Card) => c.lang !== 1 || mine === 1;
  // the level 0 ones came from a disc that rolls its own way
  const usable = (set: string) => cardsFor(set, species).filter((c) => !c.egg && c.lv > 0 && c.loc > 0 && (set !== "3" || abroad(c))).map((c) => [c, set] as [Card, string]);
  // the ones that came out in your language go first
  const near = ([c]: [Card, string]) => (c.lang === mine || c.langs?.includes(mine) || (!c.lang && !c.langs) ? 0 : 1);
  return [own, ...(own === "7b" ? [] : OLDER[save.gen] ?? [])].flatMap(usable).sort((a, b) => near(a) - near(b));
}

// up to gen 5 the pid still says a lot about what you can see, so it has to agree
function matchPid(save: SaveFile, m: Mon, withNature: boolean, fixed: number) {
  const info = save.info(m), ratio = info?.g ?? 255, picks = ratio > 0 && ratio < 254, girl = save.gender(m) === "F";
  const ai = info?.ai ?? [], slot = fixed < 2 ? fixed : ai.length > 1 && ai[0] !== ai[1] && !m.x.hiddenAbility ? ai.slice(0, 2).indexOf(m.ability) : -1;
  const nature = save.nature(m), id = m.tid ^ m.sid, shiny = ((id ^ (m.pid >>> 16) ^ m.pid) & 0xffff) < 8;
  const fits = (pid: number) => (!withNature || pid % 25 === nature) && (!picks || (pid & 0xff) < ratio === girl) && (slot < 0 || ((withNature ? pid : pid >>> 16) & 1) === slot);
  for (let i = 0; i < 2_000_000 && !fits(m.pid); i++) {
    const low = rand32() & 0xffff;
    const pid = (((shiny ? (id ^ low ^ (rand32() & 7)) & 0xffff : rand32() & 0xffff) << 16) | low) >>> 0;
    if (!shiny && ((id ^ (pid >>> 16) ^ pid) & 0xffff) < 16) continue;
    if (fits(pid)) m.pid = pid;
  }
}

export function shinyPid5(m: Mon, low: number, ability = 0) {
  return (((((m.tid ^ m.sid ^ low) & 0xfffe) | (ability === 1 ? 1 : 0)) << 16) | low) >>> 0;
}

const ANY_GAME: Record<string, number> = { 4: 10, 5: 20, 6: 24 };
const POKE_TRANSFER = 30001;
const WISHMKR = 20043;

// the pokemon a mystery gift card gives, with as much of what you wanted as the card leaves open
export function fromCard(save: SaveFile, make: () => Mon, c: Card, want: Mon | null, learn: Learnsets | null, set = cardSet(save.ownGame)): Mon | null {
  const m = make();
  save.setSpecies(m, c.sp);
  if (m.species !== c.sp || !save.info(m)) return null;
  m.form = c.form;
  if (c.form && !save.formOptions(m).some(([v]) => v === c.form)) return null;
  const here = set === cardSet(save.ownGame);
  const from = c.games ?? c.made;
  m.originGame = c.game || (from ? (from.includes(save.ownGame) ? save.ownGame : from[0]) : here ? save.ownGame : ANY_GAME[set]);
  m.fateful = set !== "3" || !!c.fateful;
  stoodOn(m, 0);
  const given = c.tid >= 0;
  const [ot, language] = given ? trainerOf(c, save.blank().language) : [save.trainer.name, m.language];
  if (c.lang || given) m.language = c.lang || language;
  if (c.langs && !c.langs.includes(m.language)) m.language = c.langs[0];
  if (given) {
    m.otName = ot;
    m.tid = c.tid;
    m.sid = c.sid;
    if (c.otg < 2) m.otGender = c.otg;
  }
  m.nickname = save.defaultName(m.species, m.language);
  m.isNicknamed = false;
  save.setLevel(m, Math.max(c.lv, want?.level ?? 0, 1));
  m.metLevel = c.met || c.lv;
  m.metLocation = c.loc;
  if (set === "4" && save.gen > 4) {
    m.metLocation = POKE_TRANSFER;
    m.metLevel = m.level;
  }
  m.eggLocation = save.monExt === "pb8" ? 0xffff : 0;
  m.ball = c.ball;
  m.relearn = [0, 1, 2, 3].map((i) => c.relearn[i] ?? 0);

  const perfect = c.ivs[0] >= 0xfc && c.ivs[0] <= 0xfe ? c.ivs[0] - 0xfb : 0;
  const free = want ? [...want.ivs] : m.ivs;
  m.ivs = free.map((v, i) => (c.ivs[i] <= 31 ? c.ivs[i] : v));
  for (let i = 0; i < 6 && m.ivs.filter((v) => v === 31).length < perfect; i++) m.ivs[i] = 31;

  if (c.ability <= 2) save.setAbility(m, save.gen === 5 ? save.abilityOptions(m)[Math.min(c.ability, save.abilityOptions(m).length - 1)]?.[0] ?? m.ability : 1 << c.ability);
  else if (want && (c.ability === 4 || save.abilityValue(want) !== 4)) save.setAbility(m, save.abilityValue(want));
  const nature = c.nature >= 0 ? c.nature : want ? save.nature(want) : rand32() % 25;
  save.setNature(m, nature);
  const gender: Gender | null = c.gender < 2 ? (c.gender ? "F" : "M") : want && c.gender > 2 ? save.gender(want) : null;
  if (gender && gender !== "-" && save.canSetGender(m)) save.setGender(m, gender);
  const fixed = cardPid(c, m);
  if (fixed !== null) m.pid = fixed;
  else save.setShiny(m, c.shiny === 2 || (c.shiny === 1 && !!want && save.isShiny(want)));

  if (c.ec !== undefined) m.ec = c.ec;
  if (c.tera !== undefined && m.x.teraOrig !== undefined) m.x.teraOrig = c.tera;
  if (c.gmax) m.x.gmax = 1;
  if (c.day) m.metDate = [2000 + c.day[0], c.day[1], c.day[2]];
  // neither do the ones straight from home, except for one shiny keldeo
  if (save.monExt === "pk8" && c.ec !== undefined) {
    m.x.height = m.x.weight = c.loc === 40086 ? 128 : 0;
    m.x.dynamax = c.dyn ?? 0;
  }
  // events don't have a size in scarlet and violet
  if (save.monExt === "pk9") {
    m.x.height = m.x.weight = 0;
    m.x.scale = 128;
  }

  if (want) {
    m.evs = [...want.evs];
    m.item = want.item;
  }
  if (want?.moves.some(Boolean)) want.moves.forEach((mv, i) => save.setMove(m, i, mv));
  else if (m.relearn.some(Boolean)) m.relearn.forEach((mv, i) => save.setMove(m, i, mv));
  else if (c.moves?.length && m.level === c.lv) [0, 1, 2, 3].forEach((i) => save.setMove(m, i, c.moves![i] ?? 0));
  else naturalMoves(save, m, learn);

  if (given && m.x.handler !== undefined) {
    m.x.handler = 1;
    m.xs.htName = save.trainer.name;
    m.x.htGender = save.trainer.gender & 1;
    if ("htLanguage" in m.x) m.x.htLanguage = save.blank().language;
    m.friendship = m.x.htFriendship = firstFriendship(save, c.sp);
    if ("otFriendship" in m.x || save.gen >= 8) m.x.otFriendship = m.friendship;
  }
  if (save.gen >= 4 && c.rib?.length) m.ribbons = c.rib.map((r) => MODERN[r]).filter(Boolean);
  if ((set === "4" || set === "5") && save.gen >= 5 && c.pid < 0) {
    if (set === "5" && c.shiny === 2) m.pid = shinyPid5(m, rand32() & 0xff, c.ability);
    else matchPid(save, m, set === "4", c.ability);
    if (save.gen >= 6) m.ec = m.pid;
  }
  if (set === "3") {
    // the wishmaker jirachi is the only one anybody's got a shiny of
    const shiny = save.isShiny(m) && m.tid === WISHMKR, ivs = [...m.ivs], id = m.tid ^ m.sid, ratio = save.info(m)?.g ?? 255, girl = want && ratio > 0 && ratio < 254 ? save.gender(want) === "F" : null;
    // there are only so many seeds, and not every trainer has a shiny one in there
    const roll = (glow: boolean) => rollSwapped((pid) => (((id ^ (pid >>> 16) ^ pid) & 0xffff) < 8) === glow,
      (pid, got) => got.reduce((n, v, i) => n + Math.abs(v - ivs[i]), 0) + (pid % 25 === nature ? 0 : 400) + (girl === null || (pid & 0xff) < ratio === girl ? 0 : 200));
    const hit = roll(shiny) ?? roll(!shiny);
    if (hit) [m.pid, m.ivs] = [hit.pid, hit.ivs];
    if (given && c.otg > 2) m.otGender = eventGirl(m) ?? m.otGender;
    m.nature = m.pid % 25;
    m.abilityNum = m.pid & 1;
  }
  save.fixup(m);
  m.dirty = true;
  return m;
}
