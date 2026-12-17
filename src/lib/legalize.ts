import {
  battleOnly, check, eggMovesBanned, HIDDEN_FORMS, originGen, gen5PidIssue, RNG_SKIP, giftMove, rngIssue, hyperKeys, hyperLevel, IV_OF, movesAnyLevel, realDate, SKETCH, sourceGens, wantAbility, wantGender, type Learnsets,
} from "./check";
import { expForLevel, maxPP } from "./data";
import type { Mon, SaveFile } from "./model";
import { fixRibbons } from "./ribbons";
import { bestMethod1, gen5PidOk, pidIvMethod, rollCube, rollMethod1, rollSwapped, ruinsFits, ruinsLetter, unownLetter } from "./rng";
import { fixSeed, seedIssue } from "./seeds";
import { fixEvents } from "./events";
import { caughtEvolved, family, fixEncounter, rareForm } from "./encounters";
import { fixBalls } from "./balls";
import { fixTransfers } from "./transfers";
import { fixShiny } from "./shiny";
import { fixHidden } from "./hidden";
import { fixTera } from "./tera";
import { fixTrainer } from "./trainer";
import { breakRoamer, brokenRoamer, leftovers, wrongTwin } from "./leftovers";
import { fixMemories } from "./memories";
import { fixPokerus } from "./pokerus";
import { rand32 } from "./bytes";

const sig = (m: Mon) =>
  JSON.stringify([
    m.pid, m.ec, m.form, m.level, m.exp, m.moves, m.pp, m.ppUps, m.ivs, m.evs, m.ability, m.abilityNum, m.genderId, m.otName, m.nickname,
    m.metLevel, m.metLocation, m.item, m.ball, m.fateful, m.originGame, m.metDate, m.eggDate, m.x, m.ribbons,
    m.relearn, m.language, m.otGender, m.nature, m.statNature, m.eggLocation,
  ]);

function today() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()];
}

function fixMoves(save: SaveFile, m: Mon, all: Learnsets | null) {
  const learn = all?.only && !all.only.includes(m.originGame) ? null : all;
  const d = save.data;
  const gens = sourceGens(save, m);
  const anyLevel = movesAnyLevel(save, m);
  const noEgg = eggMovesBanned(save, m);
  const ok = (move: number) => {
    if (!d.moves[move]) return false;
    if (!learn || m.isEgg || move === SKETCH) return true;
    const lv = learn.need(m.species, move, gens) || (learn.from?.[m.originGame]?.can(m.species, move) ? 1 : 0);
    if (noEgg && !giftMove(m, move) && learn.eggOnly(m.species, move, gens)) return false;
    return lv > 0 && (lv <= m.level || anyLevel);
  };
  const keep: [number, number, number][] = [];
  m.moves.forEach((move, i) => {
    if (!move || !ok(move) || keep.some(([k]) => k === move)) return;
    const ups = Math.min(3, m.ppUps[i]);
    keep.push([move, ups, ups === m.ppUps[i] ? m.pp[i] : Math.min(m.pp[i], maxPP(d, move, ups))]);
  });
  if (!keep.length && learn) {
    for (const move of learn.list(m.species, gens, anyLevel ? 100 : m.level)) {
      if (keep.length === 4) break;
      if (d.moves[move] && !(noEgg && learn.eggOnly(m.species, move, gens))) keep.push([move, 0, Infinity]);
    }
  }
  if (!keep.length) return;
  m.moves = [0, 0, 0, 0];
  m.ppUps = [0, 0, 0, 0];
  m.pp = [0, 0, 0, 0];
  keep.forEach(([move, ups, pp], i) => {
    m.moves[i] = move;
    m.ppUps[i] = ups;
    m.pp[i] = pp === Infinity ? maxPP(d, move, ups) : pp;
  });
}

export interface LegalizeOptions {
  shiny?: boolean;
  ball?: boolean;
  trainer?: boolean;
  // nobody asked for certain ivs, so the first set that works will do
  anyIvs?: boolean;
}

// one fix can open up another (changing the game changes what moves and ecs are allowed), so it gets a few goes
export function legalize(save: SaveFile, m: Mon, learn: Learnsets | null, opts: LegalizeOptions = {}): boolean {
  let changed = false;
  for (let i = 0; i < 3 && legalizeOnce(save, m, learn, opts); i++) changed = true;
  return changed;
}

function legalizeOnce(save: SaveFile, m: Mon, learn: Learnsets | null, opts: LegalizeOptions): boolean {
  if (m.bad || !save.info(m) || !check(save, m, learn).some((i) => i.severe)) return false;
  const before = sig(m);
  const d = save.data;

  const forms = save.formOptions(m);
  if (forms.length && (!forms.some(([v]) => v === m.form) || battleOnly(save, m))) m.form = forms.find(([v]) => !battleOnly(save, { ...m, form: v }))?.[0] ?? forms[0][0];
  else if (!forms.length && save.gen >= 4 && m.form > (HIDDEN_FORMS[m.species] ?? 0)) m.form = 0;

  const level = Math.max(1, Math.min(100, m.level || 1));
  if (level !== m.level) save.setLevel(m, level);
  const floor = expForLevel(d, m.species, m.level);
  const next = m.level < 100 ? expForLevel(d, m.species, m.level + 1) : Infinity;
  if (m.exp < floor || m.exp >= next) m.exp = floor;

  fixMoves(save, m, learn);

  m.ivs = m.ivs.map((v) => Math.min(v, save.maxIv));
  m.evs = m.evs.map((v) => Math.min(v, save.maxEv));
  if (save.evLimit) {
    let over = m.evs.reduce((a, b) => a + b, 0) - save.evLimit;
    while (over > 0) {
      const i = m.evs.indexOf(Math.max(...m.evs));
      const cut = Math.min(over, m.evs[i]);
      m.evs[i] -= cut;
      over -= cut;
    }
  }

  const abilities = save.abilityOptions(m);
  if (abilities.length && !abilities.some(([v]) => v === save.abilityValue(m))) save.setAbility(m, abilities[0][0]);
  const ability = wantAbility(save, m);
  if (ability !== null && m.ability !== ability) m.ability = ability;

  const gender = wantGender(save, m);
  if (save.gen >= 4 && gender && save.gender(m) !== gender) m.genderId = gender === "M" ? 0 : gender === "F" ? 1 : 2;

  if (!m.otName) m.otName = save.trainer.name;
  if ((!m.nickname || /�/.test(m.nickname)) && !m.isEgg) {
    m.nickname = save.defaultName(m.species, m.language);
    m.isNicknamed = false;
  }
  if (save.nickLen >= 10 || m.language === 1) {
    if (m.nickname.length > save.nickLen) m.nickname = m.nickname.slice(0, save.nickLen);
    if (m.otName.length > save.otLen) m.otName = m.otName.slice(0, save.otLen);
  }

  if (save.has("met") && !m.isEgg && m.metLevel > m.level) m.metLevel = m.level;
  if (save.has("origin") && !m.isEgg && m.originGame && save.lists.games.length && !save.lists.games.some(([v]) => v === m.originGame)) {
    m.originGame = save.ownGame;
  }
  if (save.has("metDate") && !m.isEgg && !realDate(m.metDate)) m.metDate = today();
  if (save.has("eggMet") && m.eggDate.some(Boolean) && !realDate(m.eggDate)) m.eggDate = realDate(m.metDate) ? [...m.metDate] : today();

  fixRibbons(save, m);

  const htLevel = hyperLevel(save);
  for (const k of hyperKeys(m)) {
    if (htLevel && (m.level < htLevel || m.ivs[IV_OF[k.slice(5)]] === 31)) m.x[k] = 0;
  }

  if (opts.shiny !== false) fixShiny(save, m);
  fixHidden(save, m);
  fixTera(save, m);
  if (opts.trainer !== false) fixTrainer(save, m);
  fixMemories(save, m);
  fixTransfers(save, m);
  fixRng(save, m);
  fixGen5Pid(save, m);
  fixEvents(save, m);
  fixEncounter(save, m);
  if (opts.ball !== false) fixBalls(save, m);
  // a new place can mean a different kind of seed
  if (seedIssue(save, m)) fixSeed(save, m);
  fixPokerus(save, m);
  for (const l of leftovers(save, m, learn)) l.fix();

  save.fixup(m);
  if (sig(m) === before) return false;
  m.dirty = true;
  return true;
}

// one egg can turn out as either of these two, and one bit decides it
const TWINS: Record<number, number> = { 29: 0, 30: 0, 31: 0, 32: 1, 33: 1, 34: 1, 313: 1, 314: 0 };

function fixedByEvolving(save: SaveFile, m: Mon) {
  const own = save.info(m)?.g ?? 255;
  const root = save.data.species[family(m.species).at(-1)!]?.g ?? own;
  return (own === 0 || own === 254) && root > 0 && root < 254 ? root : null;
}

const WURMPLE: Record<number, boolean> = { 266: true, 267: true, 268: false, 269: false };

// keep is the ivs someone asked for. the game ties ivs to the pid, so those can only get as close as it allows
export function fixRng(save: SaveFile, m: Mon, soft = false, keep?: number[] | null, egg = false) {
  // virtual console, go and switch games all work like gen 6 and up here
  const og = originGen(m.originGame) || (m.originGame >= 34 ? 8 : 0);
  if (["pk8", "pb8", "pa9", "pk9"].includes(save.monExt) && !egg && (soft || seedIssue(save, m))) fixSeed(save, m, keep);
  const rare = rareForm(m);
  if (rare !== null && rare !== (m.ec % 100 === 0)) {
    // a raid's whole seed is in there, so it's the looks that have to change
    if (save.monExt === "pk9" && m.metLocation === 30024) m.form ^= 1;
    else m.ec = rare ? m.ec - (m.ec % 100) || 100 : m.ec + 1;
  }
  // real ones of these can be odd in all kinds of ways, but a new one may as well be normal
  const ticket = m.fateful && (og === 3 ? (save.gen > 3 || m.metLocation < 253) && [249, 250, 386].includes(m.species) : og === 4 && m.species === 492 && m.ball !== 16);
  if (soft && save.gen === 3 && m.species === 201 && m.originGame !== 15) {
    const shiny = save.isShiny(m), id = m.tid ^ m.sid, goal = keep === null ? null : keep ?? m.ivs, nature = save.nature(m);
    const hit = rollSwapped((pid) => unownLetter(pid) === m.form && (((id ^ (pid >>> 16) ^ pid) & 0xffff) < 8) === shiny,
      (pid, ivs) => (goal ? ivs.reduce((n, v, i) => n + Math.abs(v - goal[i]), 0) : 0) + (pid % 25 === nature ? 0 : 400), rand32());
    if (hit) [m.pid, m.ivs] = [hit.pid, hit.ivs];
    return;
  }
  const plain = soft && !egg && (!m.fateful || ticket) && (og === 3 || og === 4) && (ticket || RNG_SKIP.has(m.species) || m.species === 172) && (m.species !== 201 || og === 4) && !hatched(save, m) && (m.species === 201 ? !ruinsFits(m.form, m.pid, m.ivs) : pidIvMethod(save.gen >= 6 ? m.ec : m.pid, m.ivs) !== 1);
  const issue = egg ? null : rngIssue(save, m) ?? (plain ? { text: "", severe: true } : null);
  const want = save.gen >= 3 ? WURMPLE[m.species] : undefined;
  const branch = (v: number) => ((v >>> 16) % 10) < 5;
  // up to gen 4 the pid decides the nature, and games after that store it separately, so the two can come apart
  const drift = !egg && [3, 4].includes(og) && save.gen >= 5 && m.pid % 25 !== save.nature(m) && soft;
  const twin = save.gen >= 3 && save.gen <= 5 && !m.fateful && wrongTwin(save, m);
  // these two are never the same number in anything newer than gen 5
  if (soft && save.gen >= 6 && og >= 6 && m.ec === m.pid) m.ec = rand32();
  const wrongWurm = want !== undefined && (soft || !caughtEvolved(m)) && branch(save.gen >= 6 ? m.ec : m.pid) !== want;
  if (wrongWurm && save.gen >= 6 && og >= 6) {
    const high = (m.ec >>> 16) - ((m.ec >>> 16) % 10) + (want ? 0 : 5) + (rand32() % 5);
    m.ec = (((high > 0xffff ? high - 10 : high) << 16) | (m.ec & 0xffff)) >>> 0;
    return;
  }
  if (og === 5 && save.gen <= 7) {
    const ab = save.info(m)?.ai ?? [];
    const slot = soft && save.gen === 5 && !m.x.hiddenAbility && ab.length > 1 && ab[0] !== ab[1] && ab[(m.pid >>> 16) & 1] !== m.ability && ab.slice(0, 2).includes(m.ability);
    if (wrongWurm || twin || slot || (soft && !hatched(save, m) && !gen5PidOk({ ...m, pid: save.gen === 5 ? m.pid : m.ec }))) rerollGen5(save, m, want);
    return;
  }
  // a hatched one's ivs come from its parents, so any pid that fits will do
  const free = egg || ((wrongWurm || twin) && hatched(save, m));
  if (!egg && !drift && !wrongWurm && !twin && (!issue || (!soft && ((save.gen > 5 && m.originGame !== 15) || !issue.severe)))) return;
  if (!egg && !issue && og >= 5) return;
  const info = save.info(m);
  if (!info) return;
  const shinyOf = (pid: number) => ((m.tid ^ m.sid ^ (pid >>> 16) ^ (pid & 0xffff)) & 0xffff) < 8;
  // wormadam is always a girl, but the burmy it was could have been either, and that's still in its pid
  const ratio = fixedByEvolving(save, m) ?? info.g;
  const genderOf = (pid: number) => ((pid & 0xff) >= ratio ? "M" : "F");
  const nature = save.nature(m);
  const gender = save.gender(m);
  const shiny = shinyOf(m.pid);
  const randomGender = ratio > 0 && ratio < 254;
  const two = save.gen === 3 ? (info.a?.length ?? 1) > 1 : (info.ai?.length ?? 1) > 1 && info.ai![0] !== info.ai![1];
  const slot = save.gen === 3 ? m.abilityNum & 1 : Math.max(0, info.ai?.indexOf(m.ability) ?? 0);
  const wurm = want ?? branch(m.pid);
  const accept = (pid: number) =>
    pid % 25 === nature && shinyOf(pid) === shiny && (!randomGender || genderOf(pid) === gender) &&
    (!two || (pid & 1) === slot) && (m.species < 265 || m.species > 269 || (((pid >>> 16) % 10) < 5) === wurm);
  const weight = m.evs.map((v) => (v >= 100 ? 3 : 1));
  if (free) {
    const id = m.tid ^ m.sid;
    for (let i = 0; i < 20_000_000; i++) {
      const lo = rand32() & 0xffff;
      const pid = (((shiny ? (id ^ lo ^ (rand32() & 7)) & 0xffff : rand32() & 0xffff) << 16) | lo) >>> 0;
      if (!accept(pid) || (TWINS[m.species] !== undefined && ((pid >>> 15) & 1) !== TWINS[m.species])) continue;
      m.pid = pid;
      break;
    }
    return;
  }
  const score = keep ? (ivs: number[]) => ivs.reduce((n, v, i) => n + Math.abs(v - keep[i]) * weight[i], 0) : undefined;
  const after = m.species === 201 && og === 4 && m.originGame >= 10 ? (s: number) => ruinsLetter(m.form, s) : undefined;
  const hit = m.originGame === 15 ? rollCube(accept, rand32(), score) : score ? bestMethod1(accept, rand32(), score, undefined, after) : rollMethod1(accept, rand32(), after);
  if (!hit) return;
  m.pid = hit.pid;
  m.ivs = hit.ivs;
  if (save.gen >= 6) m.ec = m.pid;
  if (save.gen >= 4 && randomGender) m.genderId = gender === "M" ? 0 : 1;
  if (save.gen === 3 && brokenRoamer(m)) breakRoamer(m);
}

const hatched = (save: SaveFile, m: Mon) => (save.gen === 3 && m.metLevel === 0) || (m.eggLocation > 0 && m.eggLocation !== 0xffff) || m.eggDate.some(Boolean);

// ivs have nothing to do with the pid in gen 5, so this only has to keep what you can see of it
function rerollGen5(save: SaveFile, m: Mon, silcoon?: boolean) {
  const old = save.gen >= 6 ? m.ec : m.pid;
  const ratio = fixedByEvolving(save, m) ?? save.info(m)?.g ?? 255;
  const picks = ratio > 0 && ratio < 254;
  const male = save.gender(m) === "M";
  const id = m.tid ^ m.sid;
  const shiny = ((id ^ (old >>> 16) ^ old) & 0xffff) < 8;
  const wild = !hatched(save, m);
  // which of its two abilities it got is in there as well
  const two = save.info(m)?.ai ?? [], has = two.length > 1 && two[0] !== two[1] && !m.x.hiddenAbility ? two.slice(0, 2).indexOf(m.ability) : -1;
  const bit = has >= 0 && save.gen === 5 ? has : (old >>> 16) & 1;
  for (let i = 0; i < 5_000_000; i++) {
    const low = rand32() & 0xffff;
    const pid = (((shiny ? (id ^ low ^ (rand32() & 7)) & 0xffff : rand32() & 0xffff) << 16) | low) >>> 0;
    if (!shiny && ((id ^ (pid >>> 16) ^ pid) & 0xffff) < 16) continue;
    if (((pid >>> 16) & 1) !== bit || (picks && (pid & 0xff) >= ratio !== male)) continue;
    if (silcoon !== undefined && ((pid >>> 16) % 10 < 5) !== silcoon) continue;
    if (wild && !gen5PidOk({ ...m, pid })) continue;
    m.pid = pid;
    if (save.gen >= 6) m.ec = pid;
    return;
  }
}

function fixGen5Pid(save: SaveFile, m: Mon) {
  if (!gen5PidIssue(save, m)) return;
  const g = save.info(m)?.g ?? 255;
  const genderOf = (pid: number) => (g === 0 || g >= 254 ? g : (pid & 0xff) >= g ? 0 : 1);
  const shinyOf = (pid: number) => ((m.tid ^ m.sid ^ (pid >>> 16) ^ (pid & 0xffff)) & 0xffff) < 8;
  const low = (m.pid ^ 1) >>> 0;
  const high = (m.pid ^ 0x80000000) >>> 0;
  if (genderOf(low) === genderOf(m.pid)) m.pid = low;
  else if (shinyOf(high) === shinyOf(m.pid) && (m.species < 265 || m.species > 269)) m.pid = high;
  else rerollGen5(save, m, WURMPLE[m.species]);
}
