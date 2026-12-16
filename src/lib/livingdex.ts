import { check, type Learnsets } from "./check";
import { placeEncounter } from "./encounters";
import { buildGift, gifts } from "./giftdb";
import { fixRng, legalize, type LegalizeOptions } from "./legalize";
import { finish, naturalMoves } from "./likegame";
import type { Loc, Mon, SaveFile } from "./model";

export interface DexOptions {
  forms: boolean;
  shiny: boolean;
  missingOnly: boolean;
  keepIllegal: boolean;
  level: number;
}

export function livingDex(save: SaveFile, make: () => Mon, learn: Learnsets | null, opts: DexOptions, fix: LegalizeOptions = {}) {
  const tag = (m: Mon) => `${m.species}:${opts.forms ? m.form : 0}`;
  const owned = new Set([...save.all()].filter(([m]) => !m.bad && !m.isEgg).map(([m]) => tag(m)));
  const mons: Mon[] = [];
  let illegal = 0;
  let plain = 0;
  const shinyOk = (m: Mon) => !opts.shiny || save.gen < 2 || save.isShiny(m);
  const done = (r: { m: Mon; ok: boolean } | null) => !!r && r.ok && shinyOk(r.m);

  const build = (species: number, form: number, level: number) => {
    const m = make();
    save.setSpecies(m, species);
    m.form = form;
    if (m.species !== species || !save.info(m)) return null;
    save.setLevel(m, level);
    if (save.has("met") && m.metLevel > m.level) m.metLevel = m.level;
    if (save.has("origin")) m.originGame = save.ownGame;
    placeEncounter(save, m, false, true);
    if (opts.shiny) save.setShiny(m, true);
    naturalMoves(save, m, learn);
    legalize(save, m, learn, fix);
    fixRng(save, m, true);
    finish(save, m, learn);
    m.dirty = true;
    return { m, ok: !m.bad && check(save, m, learn).length === 0 };
  };

  const events = gifts(save);
  let plainEvent = false;
  const fromEvent = (species: number, form: number) => {
    for (const g of events.filter((e) => e.sp === species)) {
      const r = buildGift(save, g, make, learn);
      if (!r?.ok || r.mon.form !== form) continue;
      if (shinyOk(r.mon)) return { m: r.mon, ok: true };
      plainEvent = true;
    }
    return null;
  };

  for (let species = 1; species <= save.data.maxSpecies; species++) {
    const probe = make();
    save.setSpecies(probe, species);
    if (probe.species !== species || !save.info(probe)) continue;
    const forms = opts.forms ? save.formOptions(probe).map(([v]) => v) : [];
    for (const form of forms.length ? forms : [probe.form]) {
      if (opts.missingOnly && owned.has(`${species}:${opts.forms ? form : 0}`)) continue;
      let r = build(species, form, opts.level);
      let legal = !!r?.ok;
      for (let tries = 0; r && !done(r) && tries < 8; tries++) {
        r = build(species, form, tries < 4 ? opts.level : 100) ?? r;
        legal ||= r.ok;
      }
      plainEvent = false;
      if (r && !done(r)) r = fromEvent(species, form) ?? r;
      legal ||= plainEvent;
      if (!r) continue;
      if (done(r)) mons.push(r.m);
      else if (legal || r.ok) plain++;
      else {
        if (opts.keepIllegal) mons.push(r.m);
        illegal++;
      }
    }
  }
  return { mons, illegal, plain };
}

// let's go repacks every box after each one goes in, so the next empty spot is looked up fresh every time,
// nothing that just landed gets written over, and only pokemon that really made it in get counted
export function placeAll(save: SaveFile, mons: Mon[], order: Loc[]): { placed: number; first: Loc | null } {
  let placed = 0;
  let first: Loc | null = null;
  for (const m of mons) {
    const at = order.find((l) => !save.get(l));
    if (!at) break;
    save.set(at, m);
    const got = save.find(m);
    if (!got) break;
    first ??= got;
    placed++;
  }
  return { placed, first };
}
