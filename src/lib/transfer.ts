import { t } from "./i18n";
import { cloneMon, type Mon, type Option, type SaveFile } from "./model";

const plain = (label: string) => label.replace(/\s*\([^)]*\)\s*$/, "").trim().toLowerCase();

const byLabel = (options: Option[], label: string | undefined) =>
  label === undefined ? undefined : options.find(([, l]) => plain(l) === plain(label));

export function adopt(from: SaveFile, to: SaveFile, src: Mon): { mon: Mon | null; reason?: string; dropped: string[] } {
  if (from.constructor === to.constructor) return { mon: cloneMon(src), dropped: [] };
  const dropped: string[] = [];
  const name = from.data.species[src.species]?.n;
  if (src.bad || !name) return { mon: null, reason: t("That Pokémon could not be read"), dropped };
  if (to.data.species[src.species]?.n !== name) return { mon: null, reason: t("{name} is not in {game}", { name, game: to.game }), dropped };

  const m = to.blank();
  to.setSpecies(m, src.species);
  if (src.form) {
    const label = from.formOptions(src).find(([v]) => v === src.form)?.[1];
    const hit = byLabel(to.formOptions(m), label);
    if (hit) m.form = hit[0];
    else dropped.push(t("Form"));
  }

  const isDefault = !src.nickname || plain(src.nickname) === plain(name);
  m.nickname = isDefault ? to.defaultName(src.species) : to.cleanText(src.nickname, to.nickLen) || to.defaultName(src.species);
  m.isNicknamed = !isDefault;
  to.setLevel(m, src.level);
  to.setExp(m, Math.max(m.exp, src.exp));
  if (m.level !== src.level) to.setLevel(m, src.level);

  let slot = 0;
  m.moves = [0, 0, 0, 0];
  m.pp = [0, 0, 0, 0];
  m.ppUps = [0, 0, 0, 0];
  src.moves.forEach((move, i) => {
    if (!move) return;
    if (to.data.moves[move]?.n !== from.data.moves[move]?.n) return void dropped.push(from.data.moves[move]?.n ?? `#${move}`);
    m.ppUps[slot] = src.ppUps[i];
    to.setMove(m, slot++, move);
  });
  if (!slot) to.setMove(m, 0, 33);

  const oldStats = from.has("gbStats");
  const newStats = to.has("gbStats");
  if (oldStats === newStats) {
    m.ivs = src.ivs.map((v) => Math.min(v, to.maxIv));
    m.evs = src.evs.map((v) => Math.min(v, to.maxEv));
  } else if (oldStats) {
    m.ivs = src.ivs.map((dv) => dv * 2 + 1);
    m.evs = [0, 0, 0, 0, 0, 0];
  } else {
    m.ivs = src.ivs.map((iv) => iv >> 1);
    m.evs = [0, 0, 0, 0, 0, 0];
  }

  m.otName = to.cleanText(src.otName, to.otLen) || to.trainer.name;
  m.tid = src.tid;
  if (to.has("sid")) m.sid = from.has("sid") ? src.sid : 0;
  m.friendship = src.friendship;
  // gen 2 catch data only ever comes from crystal itself, anything arriving from elsewhere has none
  m.otGender = to.gen === 2 ? 0 : src.otGender;
  m.metLevel = to.gen === 2 ? 0 : Math.min(src.metLevel || src.level, src.level);
  m.fateful = src.fateful;
  if (to.has("pokerus") && from.has("pokerus")) m.pokerus = src.pokerus;
  if (to.lists.languages.some(([v]) => v === src.language)) m.language = src.language;
  if (to.lists.games.some(([v]) => v === src.originGame)) m.originGame = src.originGame;

  if (src.item && to.has("item")) {
    const label = from.data.items.get(src.item);
    const hit = label ? [...to.data.items].find(([, l]) => l === label) : undefined;
    if (hit) m.item = hit[0];
    else dropped.push(label ?? t("Held item"));
  }
  const ball = byLabel(to.lists.balls, from.lists.balls.find(([v]) => v === src.ball)?.[1]);
  if (ball) m.ball = ball[0];

  to.fixup(m);
  if (to.nature(m) >= 0) {
    const nature = from.nature(src) >= 0 ? from.nature(src) : src.exp % 25;
    to.setNature(m, nature);
    if (to.has("statNature")) m.statNature = from.has("statNature") ? src.statNature : nature;
  }
  const gender = from.gender(src);
  if (gender !== "-" && to.canSetGender(m) && to.gender(m) !== gender) to.setGender(m, gender);
  if (from.isShiny(src) !== to.isShiny(m)) to.setShiny(m, from.isShiny(src));
  const ability = byLabel(to.abilityOptions(m), from.abilityOptions(src).find(([v]) => v === from.abilityValue(src))?.[1]);
  if (ability) to.setAbility(m, ability[0]);

  m.dirty = true;
  to.fixup(m);
  return { mon: m, dropped };
}
