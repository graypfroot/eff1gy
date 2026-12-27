import { NATURES } from "./lib/data";
import { check, type Learnsets } from "./lib/check";
import { legalize } from "./lib/legalize";
import { PARTY, type Loc, type Mon, type SaveFile } from "./lib";
import { buildSet } from "./lib/importset";
import { key, parseShowdown, toShowdown } from "./lib/showdown";
import type { PluginApi } from "./plugins";
import { getSettings } from "./settings";

export interface PluginContext {
  save: SaveFile | null;
  learn: Learnsets | null;
  sel: Loc | null;
  box: number;
  fresh: () => Mon | null;
  changed: () => void;
  toast: (text: string, err?: boolean) => void;
}

const int = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isInteger(v) ? Math.max(lo, Math.min(hi, v)) : undefined);

function plain(save: SaveFile, m: Mon) {
  return {
    species: m.species, form: m.form, nickname: m.nickname, level: m.level, exp: m.exp, item: m.item,
    moves: [...m.moves], ivs: [...m.ivs], evs: [...m.evs], nature: save.nature(m), gender: save.gender(m), shiny: save.isShiny(m),
    ability: m.ability, ball: m.ball, friendship: m.friendship, fateful: m.fateful, egg: m.isEgg, language: m.language,
    metLocation: m.metLocation, metLevel: m.metLevel, originGame: m.originGame, pid: m.pid, ec: m.ec,
    otName: m.otName, tid: m.tid, sid: m.sid, bad: m.bad,
  };
}

function byName(names: [number, string][], v: unknown) {
  return typeof v === "string" ? names.find(([, n]) => key(n) === key(v))?.[0] : undefined;
}

function apply(save: SaveFile, m: Mon, patch: unknown) {
  if (!patch || typeof patch !== "object") throw new Error("patch has to be an object");
  if (m.bad) throw new Error("that Pokémon can't be read, so it can't be edited");
  const p = patch as Record<string, unknown>;
  const d = save.data;
  if (p.species !== undefined) {
    const sp = typeof p.species === "number" ? p.species : byName(d.species.map((s, i): [number, string] => [i, s?.n ?? ""]), p.species);
    if (!sp || !Number.isInteger(sp) || !d.species[sp]) throw new Error("that species isn't in this game");
    save.setSpecies(m, sp);
  }
  if (typeof p.form === "number" && save.formOptions(m).some(([v]) => v === p.form)) m.form = p.form;
  const lv = int(p.level, 1, 100);
  if (lv) save.setLevel(m, lv);
  if (Array.isArray(p.moves)) {
    const names = d.moves.map((mv, i): [number, string] => [i, mv?.n ?? ""]);
    p.moves.slice(0, 4).forEach((mv, i) => {
      const id = int(mv, 0, d.maxMove) ?? byName(names, mv);
      if (id !== undefined && (id === 0 || d.moves[id])) save.setMove(m, i, id);
    });
  }
  if (Array.isArray(p.ivs)) p.ivs.forEach((v, i) => i < m.ivs.length && (m.ivs[i] = int(v, 0, save.maxIv) ?? m.ivs[i]));
  if (Array.isArray(p.evs)) p.evs.forEach((v, i) => i < m.evs.length && (m.evs[i] = int(v, 0, save.maxEv) ?? m.evs[i]));
  const nature = int(p.nature, 0, 24) ?? (typeof p.nature === "string" ? NATURES.findIndex((n) => key(n) === key(p.nature as string)) : undefined);
  if (nature !== undefined && nature >= 0 && save.gen >= 3) save.setNature(m, nature);
  if ((p.gender === "M" || p.gender === "F") && save.canSetGender(m)) save.setGender(m, p.gender);
  if (typeof p.shiny === "boolean" && save.isShiny(m) !== p.shiny) save.setShiny(m, p.shiny);
  const item = int(p.item, 0, 0xffff) ?? byName([...d.items.entries()], p.item);
  if (item !== undefined && (item === 0 || d.items.has(item))) m.item = item;
  const ball = int(p.ball, 0, 255) ?? byName(save.lists.balls, p.ball);
  if (ball !== undefined && save.lists.balls.some(([v]) => v === ball)) m.ball = ball;
  if (typeof p.nickname === "string") {
    m.nickname = save.cleanText(p.nickname, save.nickLen);
    m.isNicknamed = m.nickname !== save.defaultName(m.species, m.language);
  }
  const fr = int(p.friendship, 0, 255);
  if (fr !== undefined) m.friendship = fr;
  if (typeof p.fateful === "boolean") m.fateful = p.fateful;
  save.fixup(m);
  m.dirty = true;
}

export function makePluginApi(ctx: () => PluginContext): PluginApi {
  const need = () => {
    const c = ctx();
    if (!c.save) throw new Error("no save is open");
    return c as PluginContext & { save: SaveFile };
  };
  const loc = (save: SaveFile, v: unknown): Loc => {
    const l = v as Loc;
    const ok = l && typeof l === "object" && Number.isInteger(l.box) && Number.isInteger(l.index) &&
      (l.box === PARTY ? l.index >= 0 && l.index < 6 : l.box >= 0 && l.box < save.boxes.length && l.index >= 0 && l.index < save.boxes[l.box].slots.length);
    if (!ok) throw new Error("bad location, use { box, index } with box -1 for the party");
    return { box: l.box, index: l.index };
  };
  const mon = (save: SaveFile, v: unknown) => {
    const m = save.get(loc(save, v));
    if (!m) throw new Error("nothing there");
    return m;
  };
  const free = (c: PluginContext & { save: SaveFile }) => {
    const order = [c.box, ...c.save.boxes.map((_, i) => i).filter((i) => i !== c.box)];
    for (const b of order) {
      const i = c.save.boxes[b].slots.indexOf(null);
      if (i >= 0) return { box: b, index: i };
    }
    return null;
  };
  const fix = () => {
    const s = getSettings();
    return { shiny: s.fixShiny, ball: s.fixBall, trainer: s.fixTrainer };
  };

  return {
    "save.info": () => {
      const { save } = need();
      return { game: save.game, gen: save.gen, boxes: save.boxes.length, boxNames: save.boxes.map((b) => b.name), party: save.party.length, trainer: { ...save.trainer } };
    },
    "save.all": () => {
      const { save } = need();
      return [...save.all()].map(([m, l]) => ({ loc: l, mon: plain(save, m) }));
    },
    "save.get": (l) => {
      const { save } = need();
      const m = save.get(loc(save, l));
      return m ? plain(save, m) : null;
    },
    "save.set": (l, patch) => {
      const c = need();
      const m = mon(c.save, l);
      apply(c.save, m, patch);
      c.changed();
      return plain(c.save, m);
    },
    "save.add": (patch) => {
      const c = need();
      const at = free(c);
      const m = c.fresh();
      if (!at || !m) throw new Error("no room left in the boxes");
      if (patch !== undefined) apply(c.save, m, patch);
      c.save.set(at, m);
      // let's go packs its boxes and shares one limit with the party, so look where it really went
      const landed = c.save.find(m);
      if (!landed) throw new Error("no room left in the boxes");
      c.changed();
      return landed;
    },
    "save.remove": (l) => {
      const c = need();
      const at = loc(c.save, l);
      if (!c.save.canClear(at)) throw new Error("can't remove that one");
      c.save.set(at, null);
      c.changed();
      return true;
    },
    "save.selected": () => ctx().sel,
    "legality.check": (l) => {
      const c = need();
      return check(c.save, mon(c.save, l), c.learn).map((i) => ({ text: i.text, severe: i.severe }));
    },
    "legality.fix": (l) => {
      const c = need();
      const m = mon(c.save, l);
      legalize(c.save, m, c.learn, fix());
      c.changed();
      return check(c.save, m, c.learn).map((i) => ({ text: i.text, severe: i.severe }));
    },
    "showdown.import": (text) => {
      const c = need();
      let count = 0;
      for (const set of parseShowdown(String(text))) {
        const at = free(c);
        if (!at || !c.fresh()) break;
        const r = buildSet(c.save, () => c.fresh()!, set, c.learn, fix());
        if ("error" in r) continue;
        c.save.set(at, r.mon);
        if (!c.save.find(r.mon)) break;
        count++;
      }
      if (count) c.changed();
      return count;
    },
    "showdown.export": (l) => {
      const { save } = need();
      return toShowdown(save, mon(save, l));
    },
    "data.species": () => need().save.data.species.map((s) => s?.n ?? null),
    "data.moves": () => need().save.data.moves.map((m) => m?.n ?? null),
    "data.items": () => Object.fromEntries(need().save.data.items),
    "ui.toast": (text, err) => {
      ctx().toast(String(text).slice(0, 200), err === true);
      return true;
    },
  };
}
