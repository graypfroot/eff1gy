import { check, type Learnsets } from "./check";
import { rand32 } from "./bytes";
import { buildGift, gifts } from "./giftdb";
import { buildSet } from "./importset";
import type { LegalizeOptions } from "./legalize";
import type { Loc, Mon, SaveFile } from "./model";
import { allAtOnce, type Step } from "./pace";

export interface DexOptions {
  forms: boolean;
  shiny: boolean;
  missingOnly: boolean;
  keepIllegal: boolean;
  level: number;
}

export interface Dex {
  mons: Mon[];
  illegal: number;
  failed: string[];
  plain: number;
}

export const livingDex = (...a: Parameters<typeof dexSteps>): Dex => allAtOnce(dexSteps(...a));

// stops after every pokemon so whoever runs it can take a breath
export function* dexSteps(save: SaveFile, make: () => Mon, learn: Learnsets | null, opts: DexOptions, fix: LegalizeOptions = {}): Generator<Step, Dex> {
  const tag = (m: Mon) => `${m.species}:${opts.forms ? m.form : 0}`;
  const owned = new Set([...save.all()].filter(([m]) => !m.bad && !m.isEgg).map(([m]) => tag(m)));
  const mons: Mon[] = [];
  let illegal = 0;
  const failed: string[] = [];
  let plain = 0;
  const shinyOk = (m: Mon) => !opts.shiny || save.gen < 2 || save.isShiny(m);
  const done = (r: { m: Mon; ok: boolean } | null) => !!r && r.ok && shinyOk(r.m);

  const build = (species: number, form: number, level: number) => {
    const roll = rand32();
    const ivs = Object.fromEntries(["HP", "Atk", "Def", "Spe", "SpA", "SpD"].map((k, i) => [k, (roll >>> (i * 5)) & 31]));
    const r = buildSet(save, make, { species: save.data.species[species]!.n, level, shiny: opts.shiny, moves: [], evs: {}, ivs }, learn, { ...fix, anyIvs: true }, form);
    if ("error" in r || r.mon.species !== species) return null;
    return { m: r.mon, ok: !r.mon.bad && check(save, r.mon, learn).length === 0 };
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
      yield { at: species, total: save.data.maxSpecies, name: save.data.species[species]?.n };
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
        const formName = form ? save.formOptions(r.m).find(([v]) => v === form)?.[1] : "";
        failed.push(`${save.data.species[species]?.n ?? species}${formName ? ` (${formName})` : ""}`);
      }
    }
  }
  return { mons, illegal, failed, plain };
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
