import { t } from "./i18n";
import { leftovers, wrongTwin } from "./leftovers";
import { loadLevels, type Levels } from "./levels";
import { expForLevel, maxPP } from "./data";
import type { Gender, Mon, SaveFile } from "./model";
import { ribbonIssues } from "./ribbons";
import { seedIssue } from "./seeds";
import { chainedShiny, cubePattern, cuteCharm, gen5PidChecked, gen5PidOk, pidIvMethod, ruinsFits } from "./rng";
import { eventIssues } from "./events";
import { breeds, caughtEvolved, encounterIssue, family, fromOutbreak, rareForm } from "./encounters";
import { ballIssues } from "./balls";
import { transferIssues } from "./transfers";
import { shinyIssue } from "./shiny";
import { hiddenIssues } from "./hidden";
import { pokerusIssue } from "./pokerus";
import { teraIssues } from "./tera";
import { trainerIssues } from "./trainer";
import { memoryIssues } from "./memories";

export interface Issue {
  text: string;
  severe: boolean;
}

export interface Learnsets {
  can(species: number, move: number): boolean;
  need(species: number, move: number, gens: number[]): number;
  list(species: number, gens: number[], level: number): number[];
  eggOnly(species: number, move: number, gens: number[]): boolean;
  levels?: Levels | null;
  only?: number[];
  from?: Record<number, Learnsets | null>;
}

const SIDE: Record<string, number[]> = { pb7: [42, 43], pb8: [48, 49], pa8: [47], pa9: [52] };
let sideLoaded: Promise<Record<string, Record<string, string>> | null> | null = null;

function sideLearnsets(ext: string): Promise<Learnsets | null> {
  sideLoaded ??= import("../data/learn/side.json").then((mod: { default: Record<string, Record<string, string>> }) => mod.default).catch(() => null);
  return sideLoaded.then((all) => {
    const data = all?.[ext];
    if (!data) return null;
    const cache = new Map<number, Set<number>>();
    const moves = (species: number) => {
      let set = cache.get(species);
      if (!set) {
        const b = Uint8Array.from(atob(data[species] ?? ""), (c) => c.charCodeAt(0));
        set = new Set();
        for (let i = 0; i + 2 <= b.length; i += 2) set.add(b[i] | (b[i + 1] << 8));
        cache.set(species, set);
      }
      return set;
    };
    const need = (species: number, move: number) => (species === SMEARGLE || !moves(species).size || moves(species).has(move) ? 1 : 0);
    return { need, can: (species: number, move: number) => need(species, move) > 0, list: (species: number) => [...moves(species)], eggOnly: () => false, only: SIDE[ext] };
  });
}

const MAINLINE = new Set(["pk1", "pk2", "pk3", "pk4", "pk5", "pk6", "pk7", "pk8", "pk9"]);
export const SKETCH = 166;
const SMEARGLE = 235;
const SILCOON = new Set([266, 267]);
const CASCOON = new Set([268, 269]);
const AZURILL_LINE = new Set([183, 184, 298]);
export const IV_OF: Record<string, number> = { HP: 0, Atk: 1, Def: 2, Spe: 3, SpA: 4, SpD: 5 };

export function originGen(game: number) {
  if ((game >= 1 && game <= 5) || game === 15) return 3;
  if (game === 7 || game === 8 || (game >= 10 && game <= 12)) return 4;
  if (game >= 20 && game <= 23) return 5;
  if (game >= 24 && game <= 27) return 6;
  if (game >= 30 && game <= 33) return 7;
  return 0;
}

const LATER_GEN: Record<number, number> = { 42: 7, 43: 7, 44: 8, 45: 8, 47: 8, 48: 8, 49: 8, 50: 9, 51: 9, 52: 9 };

const span = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

export function sourceGens(save: SaveFile, m: Mon) {
  const g = save.gen;
  if (g <= 2) return [1, 2];
  if (m.originGame >= 35 && m.originGame <= 41) return [1, 2, ...span(7, g)];
  const og = originGen(m.originGame) || LATER_GEN[m.originGame] || 3;
  return span(Math.min(og, g), g);
}

export function realDate([y, mo, d]: number[]) {
  if (!y && !mo && !d) return true;
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= new Date(y, mo, 0).getDate();
}

export function wantGender(save: SaveFile, m: Mon): Gender | null {
  const info = save.info(m);
  if (!info || save.gen < 2) return null;
  if (info.g === 255) return "-";
  if (info.g === 254) return "F";
  if (info.g === 0) return "M";
  const og = originGen(m.originGame);
  if (save.gen >= 4 && og >= 3 && og <= 5 && !AZURILL_LINE.has(m.species)) return (m.pid & 0xff) >= info.g ? "M" : "F";
  return null;
}

export function wantAbility(save: SaveFile, m: Mon): number | null {
  if (save.gen !== 4 && save.gen !== 5) return null;
  const info = save.info(m);
  if (!info || originGen(m.originGame) < 4 || m.x.hiddenAbility) return null;
  const ai = info.ai ?? [];
  if (ai.length < 2 || ai[0] === ai[1]) return null;
  const shift = save.gen === 5 && m.originGame >= 20 ? 16 : 0;
  return ai[(m.pid >>> shift) & 1];
}

export const hyperLevel = (save: SaveFile) => (/Scarlet|Violet/.test(save.game) ? 50 : /Z-A|Arceus/.test(save.game) ? 0 : 100);
export const hyperKeys = (m: Mon) => Object.keys(m.x).filter((k) => k.startsWith("hyper") && m.x[k] && k.slice(5) in IV_OF);

// dragons den dratini gets extremespeed if you ace the elder quiz. that one had me confused for a sec
const GIFT_MOVES: [number[], number, number[]][] = [[[7, 8], 147, [245]], [[7, 8], 25, [19, 57, 344]]];

export function giftMove(m: Mon, move: number) {
  return GIFT_MOVES.some(([games, root, moves]) => games.includes(m.originGame) && moves.includes(move) && family(m.species).includes(root));
}

export function eggMovesBanned(save: SaveFile, m: Mon) {
  const og = originGen(m.originGame);
  const hatched = (save.gen === 3 && m.metLevel === 0) || m.eggLocation > 0 || m.eggDate.some(Boolean);
  if (m.isEgg || hatched || m.fateful || save.gen > 7 || og < 3 || og > 6 || m.species === SMEARGLE) return false;
  if ([15, 26, 27].includes(m.originGame)) return false;
  if (og === 3 && (save.gen > 3 || m.metLocation >= 253 || fromOutbreak(m))) return false;
  if (save.gen === og && og === 4 && (m.metLocation >= 2000 || m.metLocation === 233)) return false;
  return true;
}

export function gen5PidIssue(save: SaveFile, m: Mon): Issue | null {
  if (save.gen !== 5 || originGen(m.originGame) !== 5 || m.isEgg || m.fateful) return null;
  if ((m.eggLocation > 0 && m.eggLocation !== 0xffff) || m.eggDate.some(Boolean) || !gen5PidChecked(m)) return null;
  return gen5PidOk(m) ? null : { text: t("PID doesn't match how Gen 5 games make wild Pokémon"), severe: true };
}

export function movesAnyLevel(save: SaveFile, m: Mon) {
  const hatched = (save.gen === 3 && m.metLevel === 0) || m.eggLocation > 0 || m.eggDate.some(Boolean);
  return hatched || (originGen(m.originGame) === 3 && save.gen > 3) || save.gen === 7 || m.originGame === 15 || (save.gen === 4 && m.metLocation === 233);
}

// megas, primals and friends turn back once the battle ends, so they never sit in a box like that
const BATTLE_FORMS = /^(Mega(-[XYZ])?|Primal|Zen|Galar-Zen|Blade|Ash|Complete|Ultra|Eternamax|Pirouette|Busted|Gulping|Gorging|Hangry|School|Sunshine|Sunny|Rainy|Snowy)$/;
// scatterbug and spewpa already carry their vivillon pattern, mothim keeps the cloak it had as burmy
export const HIDDEN_FORMS: Record<number, number> = { 664: 19, 665: 19, 414: 2 };
export const battleOnly = (save: SaveFile, m: Mon) => BATTLE_FORMS.test(save.formOptions(m).find(([v]) => v === m.form)?.[1] ?? "");

export const RNG_SKIP = new Set([151, 201, 251, 385, 386, 144, 145, 146, 243, 244, 245, 380, 381, 481, 488]);
// kenya the spearow and kirk's shuckie in hgss come with the same pid every time
const FIXED_PIDS: [number, number][] = [[0x6b5e, 1001], [0x214d7, 4336]];

// poke spot catches in xd get their numbers some other way
const POKE_SPOT = new Set([27, 28, 41, 42, 169, 187, 188, 189, 194, 195, 207, 472, 231, 232, 283, 284, 304, 305, 306, 328, 329, 330]);

// the japanese e-card ones in colosseum come with 0 in everything
const E_CARD = new Set([175, 176, 468, 179, 180, 181, 212]);

const SOLACEON = 53;
export function rngIssue(save: SaveFile, m: Mon): Issue | null {
  const og = originGen(m.originGame);
  if (m.originGame === 15 && !m.isEgg && !POKE_SPOT.has(m.species)) {
    if (E_CARD.has(m.species) && !m.ivs.some(Boolean)) return null;
    const pid = save.gen >= 6 ? m.ec : m.pid;
    return cubePattern(pid, m.ivs) ? null : { text: t("PID and IVs don't fit the pattern the game creates Pokémon with"), severe: true };
  }
  if (m.species === 201 && save.gen === 4 && m.metLocation === SOLACEON && m.originGame >= 10 && !m.isEgg && !ruinsFits(m.form, m.pid, m.ivs))
    return { text: t("PID and IVs don't fit the pattern the game creates Pokémon with"), severe: true };
  if ((og !== 3 && og !== 4) || m.isEgg || m.fateful || m.originGame === 15 || RNG_SKIP.has(m.species)) return null;
  if ((m.originGame === 7 || m.originGame === 8) && m.metLocation === 233) return null;
  if (og === 4 && m.species === 172) return null;
  if (og === 4 && FIXED_PIDS.some(([pid, tid]) => m.pid === pid && m.tid === tid)) return null;
  if (save.gen === 3 && m.metLocation >= 254) return null;
  if (og === 4 && save.gen === 4 && m.metLocation >= 2000) return null;
  const hatched = (save.gen === 3 && m.metLevel === 0) || m.eggLocation > 0 || m.eggDate.some(Boolean);
  if (hatched || pidIvMethod(m.pid, m.ivs)) return null;
  // once it's left gen 3 there's no telling if it hatched there
  if (og === 3 && save.gen > 3 && breeds(m.species)) return null;
  if (og === 4 && (cuteCharm(m.pid) || (save.isShiny(m) && chainedShiny(m.pid, m.ivs, m.tid ^ m.sid)))) return null;
  const soft = save.gen > og;
  return { text: t("PID and IVs don't fit the pattern the game creates Pokémon with"), severe: !soft };
}

const loaded = new Map<number, Promise<Learnsets | null>>();

const whole = new Map<string, Promise<Learnsets | null>>();
export function loadLearnsets(save: SaveFile): Promise<Learnsets | null> {
  let hit = whole.get(save.monExt);
  if (!hit) whole.set(save.monExt, (hit = Promise.all([loadMoves(save), loadLevels()]).then(([l, levels]) => l && { ...l, levels })));
  return hit;
}

function loadMoves(save: SaveFile): Promise<Learnsets | null> {
  if (SIDE[save.monExt]) return sideLearnsets(save.monExt);
  if (!MAINLINE.has(save.monExt)) return Promise.resolve(null);
  const gen = save.gen;
  let hit = loaded.get(gen);
  if (!hit) {
    hit = import("../data/learn/all.json").then((mod: { default: { maxMove: number; sets: Record<string, string>; egg?: Record<string, string> } }) => {
      const { maxMove, sets, egg = {} } = mod.default;
      const cache = new Map<number, Map<number, number[]>>();
      const table = (species: number) => {
        let t = cache.get(species);
        if (!t) {
          t = new Map();
          const b = Uint8Array.from(atob(sets[species] ?? ""), (c) => c.charCodeAt(0));
          for (let i = 0; i + 4 <= b.length; ) {
            const move = b[i] | (b[i + 1] << 8);
            const mask = b[i + 2] | (b[i + 3] << 8);
            i += 4;
            const per = new Array<number>(10).fill(0);
            for (let g = 1; g <= 9; g++) if (mask & (1 << (g - 1))) per[g] = b[i++];
            t.set(move, per);
          }
          cache.set(species, t);
        }
        return t;
      };
      const need = (species: number, move: number, gens: number[]) => {
        if (species === SMEARGLE || move > maxMove) return 1;
        const t = table(species);
        if (!t.size) return 1;
        const per = t.get(move);
        if (!per) return 0;
        let best = 0;
        for (const g of gens) {
          const lv = per[g] ?? 0;
          if (lv === 1) return 1;
          if (lv && (!best || lv < best)) best = lv;
        }
        return best;
      };
      const list = (species: number, gens: number[], level: number) => {
        const scored: [number, number][] = [];
        for (const [move, per] of table(species)) {
          let score = 0;
          for (const g of gens) {
            const lv = per[g] ?? 0;
            if (lv === 1) score = Math.max(score, 1);
            else if (lv && lv <= level) score = Math.max(score, lv);
          }
          if (score) scored.push([move, score]);
        }
        return scored.sort((a, b) => b[1] - a[1]).map(([move]) => move);
      };
      const eggCache = new Map<number, Map<number, number>>();
      const eggOnly = (species: number, move: number, gens: number[]) => {
        if (species === SMEARGLE) return false;
        let t = eggCache.get(species);
        if (!t) {
          t = new Map();
          const b = Uint8Array.from(atob(egg[species] ?? ""), (c) => c.charCodeAt(0));
          for (let i = 0; i + 3 <= b.length; i += 3) t.set(b[i] | (b[i + 1] << 8), b[i + 2]);
          eggCache.set(species, t);
        }
        const mask = t.get(move);
        const per = table(species).get(move);
        if (!mask || !per) return false;
        let seen = false;
        for (const g of gens) {
          if (!per[g]) continue;
          if (!(mask & (1 << (g - 1)))) return false;
          seen = true;
        }
        return seen;
      };
      const reach = gen <= 2 ? [1, 2] : span(3, gen);
      return { need, list, eggOnly, can: (species: number, move: number) => need(species, move, reach) > 0 };
    }).catch(() => null);
    // lets go pokemon keep moves from lets go after they move up, so those count too
    if (gen >= 8) hit = hit.then(async (l) => l && { ...l, from: { 42: await sideLearnsets("pb7"), 43: await sideLearnsets("pb7") } });
    loaded.set(gen, hit);
  }
  return hit;
}

export function check(save: SaveFile, m: Mon, learn?: Learnsets | null): Issue[] {
  const issues: Issue[] = [];
  const bad = (text: string) => issues.push({ text, severe: true });
  const odd = (text: string) => issues.push({ text, severe: false });
  if (m.bad) {
    bad(t("Data is unreadable"));
    return issues;
  }
  const d = save.data;
  const info = save.info(m);
  if (!info) {
    bad(t("Species is not in this game"));
    return issues;
  }
  const name = d.species[m.species]?.n ?? "This Pokémon";

  const forms = save.formOptions(m);
  if (forms.length ? !forms.some(([v]) => v === m.form) : m.form > (HIDDEN_FORMS[m.species] ?? 0) && save.gen >= 4) bad(t("Form does not exist for this species"));
  else if (battleOnly(save, m)) bad(t("That form only exists during battle"));

  if (m.level < 1 || m.level > 100) bad(t("Level is out of range"));
  else {
    const floor = expForLevel(d, m.species, m.level);
    const next = m.level < 100 ? expForLevel(d, m.species, m.level + 1) : Infinity;
    // gold and silver only look at the level again when it gains some, so it can sit right at the next one
    if (m.exp < floor || (save.gen <= 2 ? m.exp > next : m.exp >= next)) bad(t("Experience does not match the level"));
  }

  const gens = sourceGens(save, m);
  const og = originGen(m.originGame);
  const hatched = (save.gen === 3 && m.metLevel === 0) || m.eggLocation > 0 || m.eggDate.some(Boolean);
  // the move reminder in gen 7 teaches what's above its level too, and shadow pokemon and ones from a stroll come with extra moves
  const anyLevel = hatched || (og === 3 && save.gen > 3) || save.gen === 7 || m.originGame === 15 || (og === 4 && save.gen === 4 && m.metLocation === 233);
  const noEggMoves = eggMovesBanned(save, m);
  const known = m.moves.filter(Boolean);
  if (!known.length) bad(t("Has no moves"));
  if (new Set(known).size !== known.length) bad(t("Knows the same move twice"));
  if (m.moves.some((move, i) => move && m.moves.slice(0, i).includes(0))) odd(t("Empty move slot before a move"));
  m.moves.forEach((move, i) => {
    if (!move) return;
    const data = d.moves[move];
    // home lets a pokemon keep moves the new game doesn't have, it just can't use them
    if (!data) return (save.gen >= 8 && og !== save.gen ? odd : bad)(t("Move #{move} is not in this game", { move }));
    if (m.ppUps[i] > 3) bad(t("{move} has more than 3 PP Ups", { move: data.n }));
    else if (m.pp[i] > maxPP(d, move, m.ppUps[i])) odd(t("{move} has more PP than its maximum", { move: data.n }));
    // an event can come with moves it has no other way of knowing
    if (m.fateful && m.relearn.includes(move)) return;
    if (learn && !m.isEgg && move !== SKETCH && !giftMove(m, move) && (!learn.only || learn.only.includes(m.originGame))) {
      const lv = learn.need(m.species, move, gens) || (learn.from?.[m.originGame]?.can(m.species, move) ? 1 : 0);
      if (!lv) bad(t("{name} cannot learn {move}", { name, move: data.n }));
      else if (lv > m.level && !anyLevel) bad(t("{name} only learns {move} at level {level}", { name, move: data.n, level: lv }));
      else if (noEggMoves && !giftMove(m, move) && learn.eggOnly(m.species, move, gens)) bad(t("{name} only gets {move} from breeding, but it wasn't hatched", { name, move: data.n }));
    }
  });

  const gb = save.has("gbStats");
  if (m.ivs.some((v) => v > save.maxIv)) bad(gb ? "DV above 15" : "IV above 31");
  if (m.evs.some((v) => v > save.maxEv)) bad(gb ? "Stat experience above 65535" : `EV above ${save.maxEv}`);
  const total = m.evs.reduce((a, b) => a + b, 0);
  if (save.evLimit && total > save.evLimit) bad(t("EV total {total} is over {limit}", { total, limit: save.evLimit }));

  const abilities = save.abilityOptions(m);
  // gengar kept levitate when it moved up to gen 7
  const kept = m.species === 94 && m.ability === 26 && save.gen >= 7 && og < 7;
  if (abilities.length && !kept && !abilities.some(([v]) => v === save.abilityValue(m))) bad(t("Ability does not belong to this species"));

  if (save.gen >= 2) {
    const want = info.g === 255 ? "-" : info.g === 254 ? "F" : info.g === 0 ? "M" : null;
    if (want && save.gender(m) !== want) bad(want === "-" ? `${name} is genderless` : `${name} is always ${want === "F" ? "female" : "male"}`);
  }

  if (!m.otName) bad(t("Trainer name is empty"));
  if (!m.nickname && !m.isEgg) odd(t("Nickname is empty"));
  if (save.has("met") && !m.isEgg && m.metLevel > m.level && !(save.gen === 2 && m.metLevel === m.level + 1 && m.exp >= expForLevel(d, m.species, m.metLevel))) bad(t("Met at a higher level than it is now"));
  if (save.has("item") && m.item && !d.items.has(m.item)) odd(t("Held item #{item} is not a known item", { item: m.item }));
  if (save.has("ball") && save.lists.balls.length && !save.lists.balls.some(([v]) => v === m.ball)) odd(t("Ball is not a known ball"));

  const foreign = save.nickLen < 10 && m.language !== 1;
  if (!foreign && m.nickname.length > save.nickLen) bad(t("Nickname is too long"));
  if (!foreign && m.otName.length > save.otLen) bad(t("Trainer name is too long"));
  if (/�/.test(m.nickname + m.otName)) odd(t("Name has characters the game can't show"));

  if (save.gen >= 3) {
    const v = save.gen >= 6 ? m.ec : m.pid;
    const silcoon = ((v >>> 16) % 10) < 5;
    const wild = caughtEvolved(m);
    if (SILCOON.has(m.species) && !silcoon && !wild) odd(t("Unless it was caught like this, its Wurmple would have become Cascoon"));
    if (CASCOON.has(m.species) && silcoon && !wild) odd(t("Unless it was caught like this, its Wurmple would have become Silcoon"));
  }

  const rare = rareForm(m);
  if (rare !== null && rare !== (m.ec % 100 === 0)) bad(t("Its encryption constant decides its form, and it should have the other one"));

  if (save.has("origin") && !m.isEgg && save.lists.games.length && !save.lists.games.some(([v]) => v === m.originGame)) {
    if (m.originGame === 0) odd(t("Origin game is blank"));
    else bad(t("Came from a game that can't send Pokémon here"));
  }

  if (save.gen >= 4 && og >= 3 && og <= 5 && info.g > 0 && info.g < 254 && !AZURILL_LINE.has(m.species)) {
    const want = (m.pid & 0xff) >= info.g ? "M" : "F";
    if (save.gender(m) !== want) bad(t("Gender doesn't match its PID"));
  }

  // events and in-game trades pick the ability themselves
  if ((save.gen === 3 || save.gen === 4 || save.gen === 5) && og >= 3 && og <= 5 && !m.fateful && wrongTwin(save, m)) bad(t("Gender doesn't match its PID"));

  if ((save.gen === 4 || save.gen === 5) && og >= 4 && !m.x.hiddenAbility && !m.fateful && m.metLocation !== 30002) {
    const ai = info.ai ?? [];
    if (ai.length > 1 && ai[0] !== ai[1]) {
      const shift = save.gen === 5 && m.originGame >= 20 ? 16 : 0;
      if (m.ability !== ai[(m.pid >>> shift) & 1]) bad(t("Ability doesn't match its PID"));
    }
  }

  if (save.has("metDate") && !m.isEgg && !realDate(m.metDate)) bad(t("Met date isn't a real date"));
  if (save.has("eggMet") && m.eggDate.some(Boolean) && !realDate(m.eggDate)) bad(t("Egg date isn't a real date"));

  for (const r of ribbonIssues(save, m)) issues.push({ text: r.text, severe: r.severe });
  const rng = rngIssue(save, m) ?? gen5PidIssue(save, m) ?? (seedIssue(save, m) ? { text: t("PID and IVs don't fit the pattern the game creates Pokémon with"), severe: true } : null);
  if (rng) issues.push(rng);
  for (const e of eventIssues(save, m)) issues.push({ text: e.text, severe: e.severe });
  const enc = encounterIssue(save, m);
  if (enc) issues.push(enc);
  for (const b of ballIssues(save, m)) issues.push({ text: b.text, severe: b.severe });
  for (const t of transferIssues(save, m)) issues.push(t);
  const locked = shinyIssue(save, m);
  if (locked) issues.push(locked);
  for (const h of hiddenIssues(save, m)) issues.push(h);
  for (const t of teraIssues(save, m)) issues.push(t);
  for (const t of trainerIssues(save, m)) issues.push(t);
  for (const t of memoryIssues(save, m)) issues.push(t);
  for (const l of leftovers(save, m, learn)) bad(l.text);
  const rus = pokerusIssue(save, m);
  if (rus) issues.push(rus);

  const htLevel = /Scarlet|Violet/.test(save.game) ? 50 : /Z-A|Arceus/.test(save.game) ? 0 : 100;
  const trained = Object.keys(m.x).filter((k) => k.startsWith("hyper") && m.x[k] && k.slice(5) in IV_OF);
  if (htLevel && trained.length) {
    if (m.level < htLevel) bad(t("Hyper Trained below level {level}", { level: htLevel }));
    if (trained.some((k) => m.ivs[IV_OF[k.slice(5)]] === 31)) bad(t("Hyper Trained an IV that was already 31"));
  }
  return issues;
}
