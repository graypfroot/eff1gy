import { t } from "./i18n";
import { cloneMon, type Gender, type Mon, type Option, type SaveFile } from "./model";
import { fixTera } from "./tera";

const plain = (label: string) => label.replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();

const byLabel = (options: Option[], label: string | undefined) =>
  label === undefined ? undefined : options.find(([, l]) => plain(l) === plain(label));

// everything a move to another game needs, by name so it still works after the source save is closed
export interface Portable {
  v: 1;
  species: number;
  name: string;
  form: number;
  formLabel?: string;
  nickname: string;
  defaultName: boolean;
  level: number;
  exp: number;
  moves: { id: number; name?: string; ppUps: number }[];
  ivs: number[];
  evs: number[];
  gbStats: boolean;
  otName: string;
  tid: number;
  sid: number | null;
  otGender: number;
  friendship: number;
  metLevel: number;
  // where and when it was met, egg is null when it never was one
  met?: { gen: number; location: number; egg: number | null; date: number[] };
  fateful: boolean;
  pokerus: number | null;
  language: number;
  originGame: number;
  item: number;
  itemLabel?: string;
  ballLabel?: string;
  nature: number;
  statNature: number | null;
  gender: Gender;
  shiny: boolean;
  abilityLabel?: string;
}

export function snapshot(from: SaveFile, src: Mon): Portable | null {
  const name = from.data.species[src.species]?.n;
  if (src.bad || !name) return null;
  return {
    v: 1,
    species: src.species,
    name,
    form: src.form,
    formLabel: src.form ? from.formOptions(src).find(([v]) => v === src.form)?.[1] : undefined,
    nickname: src.nickname,
    // games that store a nickname flag get the final say, older ones only count an exact match as no nickname
    defaultName: !src.nickname || (from.has("nicknamed") ? !src.isNicknamed : src.nickname === from.defaultName(src.species, src.language)),
    level: src.level,
    exp: src.exp,
    moves: src.moves.map((id, i) => ({ id, name: from.data.moves[id]?.n, ppUps: src.ppUps[i] })),
    ivs: [...src.ivs],
    evs: [...src.evs],
    gbStats: from.has("gbStats"),
    otName: src.otName,
    tid: src.tid,
    sid: from.has("sid") ? src.sid : null,
    otGender: src.otGender,
    friendship: src.friendship,
    metLevel: src.metLevel,
    met: { gen: from.gen, location: src.metLocation, egg: src.eggLocation === from.blank().eggLocation ? null : src.eggLocation, date: [...src.metDate] },
    fateful: src.fateful,
    pokerus: from.has("pokerus") ? src.pokerus : null,
    language: src.language,
    originGame: src.originGame,
    item: src.item,
    itemLabel: src.item ? from.data.items.get(src.item) : undefined,
    ballLabel: from.lists.balls.find(([v]) => v === src.ball)?.[1],
    nature: from.nature(src) >= 0 ? from.nature(src) : src.exp % 25,
    statNature: from.has("statNature") ? src.statNature : null,
    gender: from.gender(src),
    shiny: from.isShiny(src),
    abilityLabel: from.abilityOptions(src).find(([v]) => v === from.abilityValue(src))?.[1],
  };
}

export function restore(to: SaveFile, p: Portable): { mon: Mon | null; reason?: string; dropped: string[] } {
  const dropped: string[] = [];
  if (to.data.species[p.species]?.n !== p.name) return { mon: null, reason: t("{name} is not in {game}", { name: p.name, game: to.game }), dropped };

  const m = to.blank();
  to.setSpecies(m, p.species);
  if (p.form) {
    const hit = byLabel(to.formOptions(m), p.formLabel);
    if (hit) m.form = hit[0];
    else dropped.push(t("Form"));
  }

  m.nickname = p.defaultName ? to.defaultName(p.species) : to.cleanText(p.nickname, to.nickLen) || to.defaultName(p.species);
  m.isNicknamed = !p.defaultName;
  to.setLevel(m, p.level);
  to.setExp(m, Math.max(m.exp, p.exp));
  if (m.level !== p.level) to.setLevel(m, p.level);

  let slot = 0;
  m.moves = [0, 0, 0, 0];
  m.pp = [0, 0, 0, 0];
  m.ppUps = [0, 0, 0, 0];
  for (const move of p.moves) {
    if (!move.id) continue;
    if (to.data.moves[move.id]?.n !== move.name) {
      dropped.push(move.name ?? `#${move.id}`);
      continue;
    }
    m.ppUps[slot] = move.ppUps;
    to.setMove(m, slot++, move.id);
  }
  if (!slot) to.setMove(m, 0, 33);

  const newStats = to.has("gbStats");
  if (p.gbStats === newStats) {
    m.ivs = p.ivs.map((v) => Math.min(v, to.maxIv));
    m.evs = p.evs.map((v) => Math.min(v, to.maxEv));
  } else if (p.gbStats) {
    m.ivs = p.ivs.map((dv) => dv * 2 + 1);
    m.evs = [0, 0, 0, 0, 0, 0];
  } else {
    m.ivs = p.ivs.map((iv) => iv >> 1);
    m.evs = [0, 0, 0, 0, 0, 0];
  }

  m.otName = to.cleanText(p.otName, to.otLen) || to.trainer.name;
  m.tid = p.tid;
  if (to.has("sid")) m.sid = p.sid ?? 0;
  m.friendship = p.friendship;
  // gen 2 catch data only ever comes from crystal itself, anything arriving from elsewhere has none
  m.otGender = to.gen === 2 ? 0 : p.otGender;
  m.metLevel = to.gen === 2 ? 0 : Math.min(p.metLevel || p.level, p.level);
  m.fateful = p.fateful;
  if (to.has("pokerus") && p.pokerus !== null) m.pokerus = p.pokerus;
  if (to.lists.languages.some(([v]) => v === p.language)) m.language = p.language;
  if (p.defaultName) m.nickname = to.defaultName(p.species, m.language);
  if (to.lists.games.some(([v]) => v === p.originGame)) m.originGame = p.originGame;
  // bank and home keep where a pokemon was met between 3ds and switch games, the older transfers rewrite it
  if (p.met && p.met.gen >= 6 && to.gen >= 6 && m.originGame === p.originGame) {
    m.metLocation = p.met.location;
    if (p.met.egg !== null) m.eggLocation = p.met.egg;
    if (to.has("metDate")) m.metDate = [...p.met.date];
  }

  if (p.item && !to.has("item")) dropped.push(p.itemLabel ?? t("Held item"));
  else if (p.item) {
    const hit = p.itemLabel ? [...to.data.items].find(([, l]) => l === p.itemLabel) : undefined;
    if (hit) m.item = hit[0];
    else dropped.push(p.itemLabel ?? t("Held item"));
  }
  const ball = byLabel(to.lists.balls, p.ballLabel);
  if (ball) m.ball = ball[0];

  to.fixup(m);
  if (to.nature(m) >= 0) {
    to.setNature(m, p.nature);
    if (to.has("statNature")) m.statNature = p.statNature ?? p.nature;
  }
  if (p.gender !== "-" && to.canSetGender(m) && to.gender(m) !== p.gender) to.setGender(m, p.gender);
  if (p.shiny !== to.isShiny(m)) to.setShiny(m, p.shiny);
  const ability = byLabel(to.abilityOptions(m), p.abilityLabel);
  if (ability) to.setAbility(m, ability[0]);

  // a pokemon brought into scarlet or violet gets one of its own types as its tera type
  fixTera(to, m);
  m.dirty = true;
  to.fixup(m);
  return { mon: m, dropped };
}

export function adopt(from: SaveFile, to: SaveFile, src: Mon): { mon: Mon | null; reason?: string; dropped: string[] } {
  if (from.constructor === to.constructor) return { mon: cloneMon(src), dropped: [] };
  // an egg can't be rebuilt for another game, it would just hatch with the name EGG
  if (src.isEgg) return { mon: null, reason: t("Eggs can only be pasted into the same kind of game"), dropped: [] };
  const p = snapshot(from, src);
  if (!p) return { mon: null, reason: t("That Pokémon could not be read"), dropped: [] };
  return restore(to, p);
}
