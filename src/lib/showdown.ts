import { NATURES } from "./data";
import { t } from "./i18n";
import type { Gender, Mon, SaveFile } from "./model";

export interface ShowdownSet {
  species: string;
  nickname?: string;
  gender?: "M" | "F";
  item?: string;
  ability?: string;
  level?: number;
  shiny?: boolean;
  happiness?: number;
  tera?: string;
  gmax?: boolean;
  dynamax?: number;
  ball?: string;
  hiddenPower?: string;
  nature?: string;
  evs: Partial<Record<Stat, number>>;
  ivs: Partial<Record<Stat, number>>;
  moves: string[];
}

type Stat = "HP" | "Atk" | "Def" | "SpA" | "SpD" | "Spe";
const SD_STATS: Stat[] = ["HP", "Atk", "Def", "SpA", "SpD", "Spe"];
const SLOT: Record<Stat, number> = { HP: 0, Atk: 1, Def: 2, Spe: 3, SpA: 4, SpD: 5 };
const HP_TYPES = ["Fighting", "Flying", "Poison", "Ground", "Rock", "Bug", "Ghost", "Steel", "Fire", "Water", "Grass", "Electric", "Psychic", "Ice", "Dragon", "Dark"];

export const key = (s: string) =>
  s.replace(/♀/g, "f").replace(/♂/g, "m").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

// gen 4 and 5 call unowns last two forms ! and ?, showdown spells them out
const SPELLED: Record<string, string> = { "!": "Exclamation", "?": "Question" };
const formKey = (label: string) => key(SPELLED[label] ?? label);

const statOf = (s: string): Stat | null => {
  const k = key(s);
  return SD_STATS.find((x) => key(x) === k) ?? ({ spatk: "SpA", spdef: "SpD", speed: "Spe", spc: "SpA", special: "SpA" } as Record<string, Stat>)[k] ?? null;
};

function spread(text: string) {
  const out: Partial<Record<Stat, number>> = {};
  for (const part of text.split("/")) {
    const m = /^\s*(\d+)\s+(.+?)\s*$/.exec(part);
    const stat = m && statOf(m[2]);
    if (m && stat) out[stat] = Number(m[1]);
  }
  return out;
}

export function parseShowdown(text: string): ShowdownSet[] {
  const sets: ShowdownSet[] = [];
  for (const block of text.replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    let head = lines[0];
    const set: ShowdownSet = { species: "", evs: {}, ivs: {}, moves: [] };
    const at = head.lastIndexOf(" @ ");
    if (at >= 0 && at > head.lastIndexOf(")")) {
      set.item = head.slice(at + 3).trim();
      head = head.slice(0, at).trim();
    }
    const g = /\s\((M|F)\)$/.exec(head);
    if (g) {
      set.gender = g[1] as "M" | "F";
      head = head.slice(0, g.index).trim();
    }
    const named = /^(.*)\s\(([^()]+)\)$/.exec(head);
    if (named) {
      set.nickname = named[1].trim();
      set.species = named[2].trim();
    } else set.species = head;
    for (const line of lines.slice(1)) {
      const [label, ...rest] = line.split(":");
      const value = rest.join(":").trim();
      const k = key(label);
      if (/^[-~]/.test(line)) set.moves.push(line.slice(1).split("/")[0].trim());
      else if (/ Nature$/i.test(line)) set.nature = line.replace(/ Nature$/i, "").trim();
      else if (k === "ability") set.ability = value;
      else if (k === "level") set.level = Number(value);
      else if (k === "shiny") set.shiny = /^y/i.test(value);
      else if (k === "happiness" || k === "friendship") set.happiness = Number(value);
      else if (k === "teratype") set.tera = value;
      else if (k === "gigantamax") set.gmax = /^y/i.test(value);
      else if (k === "dynamaxlevel") set.dynamax = Number(value);
      else if (k === "ball" || k === "pokeball") set.ball = value;
      else if (k === "hiddenpower") set.hiddenPower = value;
      else if (k === "evs") set.evs = spread(value);
      else if (k === "ivs") set.ivs = spread(value);
    }
    if (set.species) sets.push(set);
  }
  return sets;
}

function speciesIndex(save: SaveFile) {
  const out = new Map<string, [number, number]>();
  save.data.species.forEach((s, i) => {
    if (!s || i > save.data.maxSpecies) return;
    if (!out.has(key(s.n))) out.set(key(s.n), [i, 0]);
    s.f?.forEach((f, form) => {
      if (f?.n && !out.has(key(f.n))) out.set(key(f.n), [i, form]);
    });
  });
  return out;
}

function findSpecies(save: SaveFile, name: string, index = speciesIndex(save)) {
  const parts = name.split("-");
  for (let n = parts.length; n > 0; n--) {
    const hit = index.get(key(parts.slice(0, n).join("-")));
    if (hit) return { hit, exact: n === parts.length, gmax: /-gmax$/i.test(name) };
  }
  return null;
}

const byName = (names: [number, string][], want: string) => {
  const k = key(want);
  return names.find(([, n]) => key(n) === k)?.[0];
};

function hiddenPowerType(ivs: number[]) {
  const bits = [0, 1, 2, 3, 4, 5].reduce((a, i) => a + ((ivs[i] & 1) << i), 0);
  return Math.floor((bits * 15) / 63);
}

function hiddenPowerIvs(ivs: number[], type: number, locked: Set<number>) {
  let best: number[] | null = null;
  for (let mask = 0; mask < 64; mask++) {
    const next = ivs.map((v, i) => (locked.has(i) || !(mask >> i & 1) ? v : v - 1));
    if (next.some((v) => v < 0) || hiddenPowerType(next) !== type) continue;
    const cost = next.reduce((a, v, i) => a + ivs[i] - v, 0);
    if (!best || cost < best.reduce((a, v, i) => a + ivs[i] - v, 0)) best = next;
  }
  return best;
}

export interface Imported {
  mon: Mon;
  warnings: string[];
}

export function applyShowdown(save: SaveFile, base: Mon, set: ShowdownSet): Imported | { error: string } {
  const found = findSpecies(save, set.species);
  if (!found) return { error: t("Didn't recognize “{text}”", { text: set.species }) };
  const [species, form] = found.hit;
  const warnings: string[] = [];
  const m = base;
  const d = save.data;
  const gb = save.has("gbStats");

  save.setSpecies(m, species);
  const forms = save.formOptions(m);
  const suffix = set.species.includes("-") ? formKey(set.species.slice(set.species.indexOf("-") + 1).replace(/-gmax$/i, "")) : "";
  const byLabel = suffix ? forms.find(([, label]) => formKey(label) === suffix)?.[0] : undefined;
  if (byLabel !== undefined) m.form = byLabel;
  else if (form && forms.some(([v]) => v === form)) m.form = form;
  else if (form) warnings.push(t("{name} isn't in this game", { name: set.species }));
  save.setLevel(m, Math.max(1, Math.min(100, set.level || 100)));
  if (save.has("met") && m.metLevel > m.level) m.metLevel = m.level;

  if (set.nickname && key(set.nickname) !== key(d.species[species]?.n ?? "")) {
    m.nickname = save.cleanText(set.nickname, save.nickLen);
    m.isNicknamed = true;
  }

  if (set.item) {
    const item = byName([...d.items.entries()], set.item);
    if (item) m.item = item;
    else warnings.push(t("Didn't recognize “{text}”", { text: set.item }));
  }

  const moveNames = d.moves.map((mv, i): [number, string] => [i, mv?.n ?? ""]);
  let hpType = set.hiddenPower ? HP_TYPES.findIndex((x) => key(x) === key(set.hiddenPower!)) : -1;
  const moves: number[] = [];
  for (const raw of set.moves.slice(0, 4)) {
    const hp = /^hidden\s*power\s*\[?\s*([a-z]+)\s*\]?$/i.exec(raw);
    if (hp) hpType = HP_TYPES.findIndex((x) => key(x) === key(hp[1]));
    const move = byName(moveNames, hp ? "Hidden Power" : raw);
    if (move && move <= d.maxMove) moves.push(move);
    else warnings.push(t("Didn't recognize “{text}”", { text: raw }));
  }
  moves.forEach((mv, i) => save.setMove(m, i, mv));
  for (let i = moves.length; i < 4; i++) save.setMove(m, i, 0);

  const rows = gb ? 5 : 6;
  for (let i = 0; i < rows; i++) {
    m.ivs[i] = save.maxIv;
    m.evs[i] = gb ? 65535 : 0;
  }
  for (const s of SD_STATS) {
    const i = gb && s === "SpD" ? 4 : SLOT[s];
    if (i >= rows) continue;
    const iv = set.ivs[s];
    const ev = set.evs[s];
    if (iv !== undefined && !(gb && s === "HP")) m.ivs[i] = gb ? Math.min(15, Math.floor(iv / 2)) : Math.min(save.maxIv, iv);
    if (ev !== undefined) m.evs[i] = gb ? Math.min(65535, ev >= 252 ? 65535 : ev * ev) : Math.min(save.maxEv, ev);
  }
  if (gb) m.ivs[0] = ((m.ivs[1] & 1) << 3) | ((m.ivs[2] & 1) << 2) | ((m.ivs[3] & 1) << 1) | (m.ivs[4] & 1);
  if (!gb && save.gen >= 3 && save.gen <= 7 && hpType >= 0 && hiddenPowerType(m.ivs) !== hpType) {
    const locked = new Set(SD_STATS.filter((s) => set.ivs[s] !== undefined).map((s) => SLOT[s]));
    const next = hiddenPowerIvs(m.ivs, hpType, locked);
    if (next) m.ivs = next;
  }

  if (set.happiness !== undefined && !Number.isNaN(set.happiness)) m.friendship = Math.max(0, Math.min(255, set.happiness));

  const fields = save.extraFields;
  const field = (k: string) => fields.find((f) => f.key === k);
  if (set.tera && field("teraOrig")) {
    const v = byName(field("teraOrig")!.options ?? [], set.tera);
    if (v !== undefined) m.x.teraOver = v;
  }
  if ((set.gmax || found.gmax) && field("gmax")) m.x.gmax = 1;
  if (set.dynamax !== undefined && field("dynamax")) m.x.dynamax = Math.max(0, Math.min(10, set.dynamax));
  if (set.ball && save.has("ball")) {
    const ball = byName(save.lists.balls, set.ball);
    if (ball) m.ball = ball;
  }

  const nature = set.nature ? NATURES.findIndex((n) => key(n) === key(set.nature!)) : -1;
  if (set.nature && nature < 0) warnings.push(t("Didn't recognize “{text}”", { text: `${set.nature} Nature` }));
  const abilities = save.abilityOptions(m);
  const named = set.ability ? abilities.filter(([, label]) => key(label.replace(/\s*\([^)]*\)$/, "")) === key(set.ability!)).map(([v]) => v) : [];
  const ability = named.includes(save.abilityValue(m)) ? save.abilityValue(m) : named[0];
  if (set.ability && ability === undefined && abilities.length) warnings.push(t("Didn't recognize “{text}”", { text: set.ability }));
  const gender: Gender | null = set.gender && save.canSetGender(m) ? set.gender : null;

  for (let round = 0; round < 4; round++) {
    if (gender && save.gender(m) !== gender) save.setGender(m, gender);
    if (nature >= 0 && save.gen >= 3 && save.nature(m) !== nature) save.setNature(m, nature);
    if (ability !== undefined && save.abilityValue(m) !== ability) save.setAbility(m, ability);
    if (set.shiny !== undefined && save.isShiny(m) !== set.shiny) save.setShiny(m, set.shiny);
    const settled = (!gender || save.gender(m) === gender) && (nature < 0 || save.gen < 3 || save.nature(m) === nature)
      && (ability === undefined || save.abilityValue(m) === ability) && (set.shiny === undefined || save.isShiny(m) === set.shiny);
    if (settled) break;
  }
  save.fixup(m);
  m.dirty = true;
  return { mon: m, warnings };
}

export function toShowdown(save: SaveFile, m: Mon): string {
  const d = save.data;
  const base = d.species[m.species];
  if (!base || m.bad) return "";
  const gb = save.has("gbStats");
  const label = save.formOptions(m).find(([v]) => v === m.form)?.[1];
  const name = base.f?.[m.form]?.n || (m.form && label && label !== "Normal" ? `${base.n}-${(SPELLED[label] ?? label).replace(/ /g, "-")}` : base.n);
  const lines: string[] = [];
  let head = m.isNicknamed && m.nickname && m.nickname !== base.n ? `${m.nickname} (${name})` : name;
  const g = save.gender(m);
  if (g !== "-" && base.g > 0 && base.g < 254) head += ` (${g})`;
  if (m.item) head += ` @ ${d.items.get(m.item) ?? `#${m.item}`}`;
  lines.push(head);
  const abilities = save.abilityOptions(m);
  const ability = abilities.find(([v]) => v === save.abilityValue(m))?.[1].replace(/\s*\([^)]*\)$/, "");
  if (ability) lines.push(`Ability: ${ability}`);
  if (m.level !== 100) lines.push(`Level: ${m.level}`);
  if (save.isShiny(m)) lines.push("Shiny: Yes");
  if (m.friendship !== 255) lines.push(`Happiness: ${m.friendship}`);
  const fields = save.extraFields;
  const tera = fields.find((f) => f.key === "teraOrig");
  const teraName = tera?.options?.find(([v]) => v === (m.x.teraOver !== undefined && tera.options!.some(([o]) => o === m.x.teraOver) ? m.x.teraOver : m.x.teraOrig))?.[1];
  if (fields.some((f) => f.key === "dynamax") && (m.x.dynamax ?? 10) !== 10) lines.push(`Dynamax Level: ${m.x.dynamax ?? 0}`);
  if (m.x.gmax) lines.push("Gigantamax: Yes");
  if (teraName) lines.push(`Tera Type: ${teraName}`);
  const evs = SD_STATS.map((s): [Stat, number] => {
    if (gb && s === "HP") return [s, m.evs[0] >= 65535 ? 252 : Math.min(252, Math.ceil(Math.sqrt(m.evs[0])))];
    const v = m.evs[gb && s === "SpD" ? 4 : SLOT[s]] ?? 0;
    return [s, gb ? (v >= 65535 ? 252 : Math.min(252, Math.ceil(Math.sqrt(v)))) : v];
  });
  const evText = evs.filter(([, v]) => (gb ? v !== 252 : v > 0)).map(([s, v]) => `${v} ${s}`);
  if (evText.length) lines.push(`EVs: ${evText.join(" / ")}`);
  if (save.gen >= 3) lines.push(`${NATURES[save.nature(m)]} Nature`);
  const ivs = SD_STATS.map((s): [Stat, number] => {
    const v = m.ivs[gb && s === "SpD" ? 4 : SLOT[s]] ?? 0;
    return [s, gb ? v * 2 : v];
  });
  const ivText = ivs.filter(([st, v]) => v !== (gb ? 30 : 31) && !(gb && st === "HP")).map(([s, v]) => `${v} ${s}`);
  if (ivText.length) lines.push(`IVs: ${ivText.join(" / ")}`);
  for (const mv of m.moves) {
    if (!mv) continue;
    const n = d.moves[mv]?.n ?? `#${mv}`;
    lines.push(`- ${n === "Hidden Power" && save.gen >= 3 && save.gen <= 7 ? `Hidden Power [${HP_TYPES[hiddenPowerType(m.ivs)]}]` : n}`);
  }
  return lines.join("\n");
}
