import { stoodOn } from "./encounters";
import { rand32 } from "./bytes";
import { cardSet, cardsFor, type Card } from "./cards";
import type { Learnsets } from "./check";
import { firstFriendship, naturalMoves } from "./likegame";
import { MODERN } from "./ribbons";
import type { Gender, Mon, SaveFile } from "./model";

const KANA = /[぀-ヿ]/;

// cards for lots of languages list the trainer name in each. the first latin one is the english one
function trainerOf(c: Card, language: number): [name: string, language: number] {
  if (c.ot.length < 2) return [c.ot[0] ?? "", c.lang || (KANA.test(c.ot[0] ?? "") ? 1 : language)];
  if (language === 1) return [c.ot.find((o) => KANA.test(o)) ?? c.ot[0], 1];
  return [c.ot.find((o) => /^[\x20-\x7eÀ-ÿ]+$/.test(o)) ?? c.ot[0], 2];
}

export function cardsOf(save: SaveFile, species: number): Card[] {
  return cardsFor(cardSet(save.ownGame), species).filter((c) => !c.egg && c.loc > 0);
}

// the pokemon a mystery gift card gives, with as much of what you wanted as the card leaves open
export function fromCard(save: SaveFile, make: () => Mon, c: Card, want: Mon | null, learn: Learnsets | null): Mon | null {
  const m = make();
  save.setSpecies(m, c.sp);
  if (m.species !== c.sp || !save.info(m)) return null;
  m.form = c.form;
  if (c.form && !save.formOptions(m).some(([v]) => v === c.form)) return null;
  m.originGame = c.game || (c.games && !c.games.includes(save.ownGame) ? c.games[0] : save.ownGame);
  m.fateful = true;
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
  if (c.shiny === 0 && c.pid >= 0) m.pid = c.pid >>> 0;
  else save.setShiny(m, c.shiny === 2 || (c.shiny === 1 && !!want && save.isShiny(want)));

  if (want) {
    m.evs = [...want.evs];
    m.item = want.item;
  }
  if (want?.moves.some(Boolean)) want.moves.forEach((mv, i) => save.setMove(m, i, mv));
  else if (m.relearn.some(Boolean)) m.relearn.forEach((mv, i) => save.setMove(m, i, mv));
  else naturalMoves(save, m, learn);

  if (given && m.x.handler !== undefined) {
    m.x.handler = 1;
    m.xs.htName = save.trainer.name;
    m.x.htGender = save.trainer.gender & 1;
    if ("htLanguage" in m.x) m.x.htLanguage = save.blank().language;
    m.friendship = m.x.htFriendship = firstFriendship(save, c.sp);
    if ("otFriendship" in m.x || save.gen >= 8) m.x.otFriendship = m.friendship;
  }
  if (save.gen >= 5 && c.rib?.length) m.ribbons = c.rib.map((r) => MODERN[r]).filter(Boolean);
  save.fixup(m);
  m.dirty = true;
  return m;
}
