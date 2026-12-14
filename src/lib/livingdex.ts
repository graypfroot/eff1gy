import { check, type Learnsets } from "./check";
import { placeEncounter } from "./encounters";
import { buildGift, gifts } from "./giftdb";
import { fixRng, legalize, type LegalizeOptions } from "./legalize";
import type { Mon, SaveFile } from "./model";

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

  const build = (species: number, form: number, level: number) => {
    const m = make();
    save.setSpecies(m, species);
    m.form = form;
    if (m.species !== species || !save.info(m)) return null;
    save.setLevel(m, level);
    if (save.has("met") && m.metLevel > m.level) m.metLevel = m.level;
    placeEncounter(save, m);
    if (opts.shiny) save.setShiny(m, true);
    legalize(save, m, learn, fix);
    fixRng(save, m, true);
    m.dirty = true;
    return { m, ok: !m.bad && check(save, m, learn).length === 0 };
  };

  const events = gifts(save);
  const fromEvent = (species: number, form: number) => {
    for (const g of events.filter((e) => e.sp === species)) {
      const r = buildGift(save, g, make, learn);
      if (r?.ok && r.mon.form === form) return { m: r.mon, ok: true };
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
      for (let tries = 0; r && !r.ok && tries < 8; tries++) r = build(species, form, tries < 4 ? opts.level : 100) ?? r;
      if (r && !r.ok) r = fromEvent(species, form) ?? r;
      if (!r) continue;
      if (r.ok || opts.keepIllegal) mons.push(r.m);
      if (!r.ok) illegal++;
    }
  }
  return { mons, illegal };
}
