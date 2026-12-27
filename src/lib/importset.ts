import { t } from "./i18n";
import { check, type Learnsets } from "./check";
import { breeds, lowestLevel, placeEncounter, seenCaught, stoodOn } from "./encounters";
import { cardsOf, fromCard } from "./fromcard";
import { buildGift, gifts } from "./giftdb";
import { AMPED } from "./leftovers";
import { fixRng, legalize, type LegalizeOptions } from "./legalize";
import { finish, naturalMoves } from "./likegame";
import type { Mon, SaveFile } from "./model";
import { applyShowdown, type Imported, type ShowdownSet } from "./showdown";

// game: [where the egg came from, where it hatched, met level]. these are what hatched pokemon look like in real saves
const HATCHED: Record<number, [number, number, number]> = {
  1: [0, 32, 0], 2: [0, 32, 0], 3: [0, 32, 0], 4: [0, 146, 0], 5: [0, 146, 0],
  7: [2000, 182, 0], 8: [2000, 182, 0], 10: [2000, 4, 0], 11: [2000, 4, 0], 12: [2000, 4, 0],
  20: [60002, 16, 1], 21: [60002, 16, 1], 22: [60002, 16, 1], 23: [60002, 16, 1],
  24: [60002, 38, 1], 25: [60002, 38, 1], 26: [60002, 318, 1], 27: [60002, 318, 1],
  30: [60002, 78, 1], 31: [60002, 78, 1], 32: [60002, 78, 1], 33: [60002, 78, 1],
  44: [60002, 40, 1], 45: [60002, 40, 1], 48: [60010, 446, 1], 49: [60010, 446, 1], 50: [30023, 6, 1], 51: [30023, 6, 1],
};

function hatch(save: SaveFile, m: Mon) {
  const h = HATCHED[m.originGame];
  if (!h) return false;
  const now = new Date();
  [m.eggLocation, m.metLocation, m.metLevel] = h;
  m.ball = 4;
  stoodOn(m, 0);
  if (save.has("eggMet")) m.eggDate = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
  return true;
}

// how far a pokemon ended up from what the set asked for
function lost(save: SaveFile, want: Mon, m: Mon, set: ShowdownSet) {
  const gb = save.has("gbStats");
  let n = want.moves.filter((mv) => mv && !m.moves.includes(mv)).length * 50;
  n += want.ivs.reduce((a, v, i) => a + Math.abs(v - m.ivs[i]), 0) * (gb ? 2 : 1);
  if (m.species !== want.species || m.form !== want.form) n += 500;
  if (save.has("language") && m.language !== want.language) n += 100;
  if (set.nature && save.gen >= 3 && save.nature(m) !== save.nature(want)) n += 80;
  if (set.ability && save.abilityValue(m) !== save.abilityValue(want)) n += 80;
  if (set.shiny && !save.isShiny(m)) n += 400;
  if (set.gender && save.gender(m) !== save.gender(want)) n += 60;
  if (set.ball && m.ball !== want.ball) n += 20;
  return n + Math.abs(m.level - want.level) * 3;
}

// a set says nothing about where the pokemon came from, so this tries the ways it could really have been got (caught, hatched, an event)
// and keeps the legal one that's closest to the set
export function buildSet(save: SaveFile, make: () => Mon, set: ShowdownSet, learn: Learnsets | null, fix: LegalizeOptions = {}, form?: number): Imported | { error: string } {
  const dress = () => {
    const r = applyShowdown(save, make(), set);
    if (!("error" in r) && form !== undefined && form !== r.mon.form) {
      r.mon.form = form;
      const own = save.abilityOptions(r.mon);
      if (own.length && !own.some(([v]) => v === save.abilityValue(r.mon))) save.setAbility(r.mon, own[0][0]);
      save.fixup(r.mon);
    }
    return r;
  };
  const plain = dress();
  if ("error" in plain) return plain;
  const want = plain.mon;
  const keep = fix.anyIvs ? null : want.ivs;
  let best: { mon: Mon; score: number } | null = null;
  const judge = (m: Mon) => {
    const left = check(save, m, learn);
    const score = left.filter((i) => i.severe).length * 1e6 + left.length * 1e4 + lost(save, want, m, set);
    if (!best || score < best.score) best = { mon: m, score };
  };
  const build = (start: (m: Mon) => boolean) => {
    const r = dress();
    if ("error" in r) return;
    const m = r.mon;
    // every scatterbug egg in paldea has the fancy pattern, and minior's shell only ever comes up in battle
    if (save.monExt === "pk9" && m.species >= 664 && m.species <= 666 && !m.form) m.form = 18;
    if (m.species === 774 && m.form < 7) m.form += 7;
    // nobody asked for a nature, so it gets one that goes with the form
    if (m.species === 849 && !set.nature && AMPED.has(m.nature) !== (m.form === 0)) m.nature = m.statNature = m.form ? 1 : 0;
    if (save.has("origin")) m.originGame = save.ownGame;
    if (!start(m)) return;
    if (!set.moves.length) naturalMoves(save, m, learn);
    fixRng(save, m, true, keep);
    legalize(save, m, learn, fix);
    fixRng(save, m, true, keep, (save.gen === 3 || save.gen === 4) && (m.eggLocation > 0 || (save.gen === 3 && m.metLevel === 0)));
    finish(save, m, learn);
    // some come with a set nature. a mint can change what it does, but there's no mint for the ones that do nothing except serious
    if (save.gen >= 8 && m.statNature !== m.nature) m.statNature = !set.nature ? m.nature : m.statNature % 6 ? m.statNature : 12;
    m.dirty = true;
    judge(m);
  };
  const score = () => (best as { score: number } | null)?.score ?? Infinity;

  // before gen 5 a caught pokemon's ivs come with its pid, and in sword/shield with everything else about it. an egg's don't, so eggs go first there
  const eggs = !!HATCHED[save.ownGame] && breeds(want.species);
  const early = save.gen === 3 || save.gen === 4 || ["pk8", "pb8"].includes(save.monExt) || (save.gen > 7 && !seenCaught(save, want));
  if (eggs && early) build((m) => hatch(save, m));
  if (score()) build((m) => placeEncounter(save, m, false, true));
  if (score() && eggs && !early) build((m) => hatch(save, m));
  // some only come at a higher level than that, and a level 50 mewtwo isn't worth turning it down over
  const floor = lowestLevel(save, want);
  if (save.gen < 3 && floor > want.level) {
    best = null;
    build((m) => { save.setLevel(m, floor); return true; });
  }
  if (score() >= 1e4 && floor > want.level) {
    if (eggs) build((m) => { save.setLevel(m, floor); return hatch(save, m); });
    if (score() >= 1e4) build((m) => { save.setLevel(m, floor); return placeEncounter(save, m, false, true); });
  }
  // lots of legendaries are never shiny in the game itself, but some were as an event
  const dull = () => !!set.shiny && !save.isShiny((best as unknown as { mon: Mon }).mon);
  if (score() >= 1e4 || dull()) {
    for (const [c, from] of cardsOf(save, want.species)) {
      const m = fromCard(save, make, c, set.moves.length ? want : { ...want, moves: [0, 0, 0, 0] }, learn, from);
      if (!m) continue;
      finish(save, m, learn);
      judge(m);
      if (score() < 1) break;
    }
  }
  if (score() >= 1e4) {
    for (const e of gifts(save)) {
      if (e.sp !== want.species) continue;
      const gift = () => buildGift(save, e, make, learn);
      const first = gift();
      if (!first?.ok) continue;
      const level = Math.max(want.level, e.lv);
      const own = applyShowdown(save, first.mon, { ...set, level });
      if (!("error" in own)) judge(own.mon);
      if (score() < 1e4) break;
      // the event decides some of it, so let it
      const again = gift();
      if (!again?.ok) continue;
      const m = again.mon;
      const kept = { moves: want.moves, pp: want.pp, ppUps: want.ppUps, evs: want.evs, item: want.item, friendship: want.friendship };
      if (level > m.level) save.setLevel(m, level);
      Object.assign(m, structuredClone(kept));
      save.fixup(m);
      legalize(save, m, learn, fix);
      m.dirty = true;
      judge(m);
    }
  }
  if (!best) build(() => true);
  const won = best as unknown as { mon: Mon; score: number };
  const warnings = [...plain.warnings];
  const name = save.data.species[want.species]?.n ?? set.species;
  for (const mv of want.moves) if (mv && !won.mon.moves.includes(mv)) warnings.push(t("{name} cannot learn {move}", { name, move: save.data.moves[mv]?.n ?? mv }));
  if (won.mon.level > want.level) warnings.push(t("{name} can't be lower than level {level}, so that's what it is now", { name, level: won.mon.level }));
  if (set.shiny && won.score < 1e6 && !save.isShiny(won.mon)) warnings.push(t("{name} is never shiny there, so this one isn't", { name }));
  if (keep && Object.keys(set.ivs).length && won.score < 1e6 && won.mon.ivs.some((v, i) => v !== keep[i])) warnings.push(t("{name}'s IVs had to change to be legal", { name }));
  if (won.score >= 1e6) warnings.push(t("{n} couldn't be made legal", { n: name }));
  return { mon: won.mon, warnings };
}
