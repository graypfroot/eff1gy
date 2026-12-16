import { localName } from "../names";
import { rand32, u16le, w16le } from "../bytes";
import { rollMethod1 } from "../rng";
import { placeEncounter } from "../encounters";
import { expForLevel, type GenData } from "../data";
import { newMon, SaveFile, type Feature, type FieldSpec, type Gender, type Mon, type Option, type Pocket } from "../model";
import {
  abilityShift, BOX_SIZE, decodeDs, emptyDs, encryptDs, fixupDs, genderDs, genderIdFor, infoOf, natureOf, packDs,
  plainDs, rollPidDs, salvageDs, shinyDs, statsDs, X_KEYS, type DsFormat,
} from "./pkm";

const BALLS = [
  "Master Ball", "Ultra Ball", "Great Ball", "Poké Ball", "Safari Ball", "Net Ball", "Dive Ball", "Nest Ball",
  "Repeat Ball", "Timer Ball", "Luxury Ball", "Premier Ball", "Dusk Ball", "Heal Ball", "Quick Ball", "Cherish Ball",
  "Fast Ball", "Level Ball", "Lure Ball", "Heavy Ball", "Love Ball", "Friend Ball", "Moon Ball", "Sport Ball", "Dream Ball",
];

const GAMES_4: Option[] = [
  [10, "Diamond"], [11, "Pearl"], [12, "Platinum"], [7, "HeartGold"], [8, "SoulSilver"],
  [1, "Sapphire"], [2, "Ruby"], [3, "Emerald"], [4, "FireRed"], [5, "LeafGreen"], [15, "Colosseum / XD"],
];
const GAMES_5: Option[] = [[21, "Black"], [20, "White"], [23, "Black 2"], [22, "White 2"]];
const LANGUAGES: Option[] = [[1, "JPN"], [2, "ENG"], [3, "FRE"], [4, "ITA"], [5, "GER"], [7, "SPA"], [8, "KOR"]];

const CONTEST_FIELDS: FieldSpec[] = ["Cool", "Beauty", "Cute", "Smart", "Tough", "Sheen"]
  .map((label) => ({ key: label.toLowerCase(), label, tab: "Stats", kind: "num", max: 255 }));
const FIELDS: Record<4 | 5, FieldSpec[]> = {
  4: [
    { key: "shinyLeaf", label: "Shiny Leaves (bits)", tab: "Main", kind: "num", max: 63 },
    { key: "encounter", label: "Encounter type", tab: "OT", kind: "num", max: 255 },
    ...CONTEST_FIELDS,
  ],
  5: [
    { key: "hiddenAbility", label: "Hidden Ability", tab: "Main", kind: "bool" },
    { key: "nSparkle", label: "N's Pokémon", tab: "OT", kind: "bool" },
    { key: "pokestarFame", label: "Pokéstar fame", tab: "Main", kind: "num", max: 255 },
    { key: "encounter", label: "Encounter type", tab: "OT", kind: "num", max: 255 },
    ...CONTEST_FIELDS,
  ],
};

export interface PocketDef {
  name: string;
  offset: number;
  slots: number;
  maxQty: number;
  items: number[];
}

export function ids(...ranges: (number | [number, number])[]): number[] {
  const out: number[] = [];
  for (const r of ranges) {
    if (typeof r === "number") out.push(r);
    else for (let i = r[0]; i <= r[1]; i++) out.push(i);
  }
  return out;
}

const HM_4: [number, number] = [420, 427];

export abstract class SaveDS extends SaveFile {
  readonly gen: number;
  readonly data: GenData;
  readonly nickLen = 10;
  readonly otLen = 7;
  readonly boxNameLen = 8;
  readonly features: ReadonlySet<Feature>;
  override readonly monExt: string;
  protected readonly fmt: DsFormat;

  protected origin = 0;
  protected language = 2;
  protected homeLocation = 0;

  protected loaded: { name: string; party: Mon[]; boxes: (Mon | null)[][]; boxNames: string[]; pockets: string[] } =
    { name: "", party: [], boxes: [], boxNames: [], pockets: [] };

  override salvage(m: Mon) {
    return m.raw ? salvageDs(this.fmt, m.raw, m.rawParty) : null;
  }

  protected constructor(fmt: DsFormat) {
    super();
    this.fmt = fmt;
    this.gen = fmt.gen;
    this.data = fmt.data;
    this.monExt = `pk${fmt.gen}`;
    const features: Feature[] = ["ribbons", "item", "friendship", "pokerus", "pid", "sid", "trainerGender", "met", "metDate",
      "eggMet", "egg", "fateful", "nicknamed", "otGender", "language", "origin", "ball", "markings"];
    if (fmt.gen === 4) features.push("coins");
    this.features = new Set(features);
    this.extraFields = FIELDS[fmt.gen];
  }

  protected initLists(balls: number) {
    this.lists = {
      balls: BALLS.slice(0, balls).map((name, i) => [i + 1, name]),
      games: this.gen === 5 ? [...GAMES_5, ...GAMES_4] : GAMES_4,
      languages: LANGUAGES,
      locations: [...this.data.locations].sort((a, b) => a[0] - b[0]),
    };
  }

  protected decode(bytes: Uint8Array, party: boolean) {
    return decodeDs(this.fmt, bytes, party);
  }

  protected pack(m: Mon, party: boolean) {
    return packDs(this.fmt, m, party);
  }

  protected snapshot() {
    this.loaded = {
      name: this.trainer.name,
      party: [...this.party],
      boxes: this.boxes.map((b) => [...b.slots]),
      boxNames: this.boxes.map((b) => b.name),
      pockets: this.pockets.map((p) => JSON.stringify(p.slots)),
    };
  }

  protected get partySame() {
    return this.party.length === this.loaded.party.length && this.party.every((m, i) => m === this.loaded.party[i] && !m.dirty);
  }

  protected slotSame(box: number, index: number) {
    const m = this.boxes[box].slots[index];
    return m === this.loaded.boxes[box][index] && !m?.dirty;
  }

  protected writeParty(d: Uint8Array, offset: number) {
    const size = this.fmt.partySize;
    for (let i = 0; i < 6; i++) d.set(this.party[i] ? this.pack(this.party[i], true) : emptyDs(size), offset + i * size);
  }

  protected writeSlot(d: Uint8Array, offset: number, m: Mon | null) {
    d.set(m ? this.pack(m, false) : emptyDs(BOX_SIZE), offset);
  }

  protected writeName(d: Uint8Array, offset: number, bytes: number, text: string, maxChars: number) {
    this.fmt.text.write(d, offset, bytes, text, maxChars, 0);
  }

  protected readPockets(d: Uint8Array, base: number, defs: PocketDef[]) {
    for (const def of defs) {
      const pocket: Pocket = { name: def.name, maxQty: def.maxQty, items: def.items, slots: [] };
      for (let i = 0; i < def.slots; i++) {
        const o = base + def.offset + i * 4;
        const item = u16le(d, o);
        pocket.slots.push({ item, qty: item ? u16le(d, o + 2) : 0 });
      }
      this.pockets.push(pocket);
    }
  }

  protected writePockets(d: Uint8Array, base: number, defs: PocketDef[]) {
    this.pockets.forEach((pocket, p) => {
      if (JSON.stringify(pocket.slots) === this.loaded.pockets[p]) return;
      const def = defs[p];
      const filled = pocket.slots.filter((x) => x.item && x.qty);
      for (let i = 0; i < def.slots; i++) {
        const o = base + def.offset + i * 4;
        const item = filled[i]?.item ?? 0;
        const single = this.gen === 4 && item >= HM_4[0] && item <= HM_4[1];
        w16le(d, o, item);
        w16le(d, o + 2, Math.min(filled[i]?.qty ?? 0, single ? 1 : def.maxQty));
      }
    });
  }

  private get mine() {
    return this.party.find((p) => !p.bad && p.tid === this.trainer.tid && p.sid === this.trainer.sid);
  }

  override get ownGame() {
    return this.mine?.originGame ?? this.origin;
  }

  blank(): Mon {
    const m = newMon();
    const t = this.trainer;
    const mine = this.mine;
    const info = this.data.species[1]!;
    m.species = 1;
    m.otName = t.name;
    m.tid = t.tid;
    m.sid = t.sid;
    m.otGender = t.gender;
    m.language = mine?.language ?? this.language;
    m.nickname = this.defaultName(1, m.language);
    m.originGame = this.ownGame;
    m.level = 5;
    m.metLevel = 5;
    m.exp = this.data.exp[info.x][5];
    const fresh = rollMethod1(() => true, rand32())!;
    m.pid = fresh.pid;
    m.ivs = fresh.ivs;
    m.nature = m.pid % 25;
    m.genderId = genderIdFor(info.g, m.pid);
    m.ability = info.ai?.[(m.pid >>> abilityShift(this.fmt, m)) & 1] ?? info.ai?.[0] ?? 0;
    m.metLocation = this.homeLocation;
    const now = new Date();
    m.metDate = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
    for (const key of X_KEYS[this.fmt.gen]) m.x[key] = 0;
    this.setMove(m, 0, 33);
    placeEncounter(this, m, true);
    return m;
  }

  stats = (m: Mon) => statsDs(this.fmt, m);
  gender = (m: Mon) => genderDs(this.fmt, m);
  isShiny = shinyDs;
  cleanText = (s: string, max: number) => this.fmt.text.clean(s, max);

  override defaultName(species: number, language = 2) {
    const own = localName(language, species) ?? "";
    const local = this.cleanText(this.gen === 4 ? own.toUpperCase() : own, this.nickLen);
    if (local) return local;
    const name = (this.data.species[species]?.n ?? "").replace(/^Nidoran-F$/, "Nidoran♀").replace(/^Nidoran-M$/, "Nidoran♂");
    return this.cleanText(this.gen === 4 ? name.toUpperCase() : name, this.nickLen);
  }

  override setSpecies(m: Mon, species: number) {
    if (!this.data.species[species]) return;
    const wasDefault = !this.data.species[m.species] || m.nickname === this.defaultName(m.species, m.language);
    m.species = species;
    m.form = 0;
    if (wasDefault && !m.isEgg) m.nickname = this.defaultName(species, m.language);
    const info = infoOf(this.fmt, m)!;
    if (this.gen === 5 && m.x.hiddenAbility && info.h) m.ability = info.h;
    else {
      if (this.gen === 5) m.x.hiddenAbility = 0;
      m.ability = info.ai?.[(m.pid >>> abilityShift(this.fmt, m)) & 1] ?? info.ai?.[0] ?? m.ability;
    }
    m.exp = expForLevel(this.data, species, m.level);
    m.dirty = true;
    this.fixup(m);
  }

  override nature(m: Mon) {
    return natureOf(this.fmt, m);
  }

  override setNature(m: Mon, nature: number) {
    if (this.gen === 4) m.pid = rollPidDs(this.fmt, m, { nature });
    m.nature = nature;
    m.dirty = true;
  }

  override canSetGender(m: Mon) {
    const t = this.data.species[m.species]?.g ?? 255;
    return t > 0 && t < 254;
  }

  override setGender(m: Mon, gender: Gender) {
    if (!this.canSetGender(m) || gender === "-") return;
    m.pid = rollPidDs(this.fmt, m, { gender });
    m.genderId = gender === "F" ? 1 : 0;
    m.dirty = true;
  }

  setShiny(m: Mon, shiny: boolean) {
    m.pid = rollPidDs(this.fmt, m, { shiny });
    m.dirty = true;
  }

  override fixup(m: Mon) {
    fixupDs(this.fmt, m);
  }

  override abilityOptions(m: Mon): Option[] {
    const info = infoOf(this.fmt, m);
    const name = (id: number) => this.data.abilities?.[id] ?? `#${id}`;
    const out: Option[] = [...new Set(info?.ai ?? [])].map((id) => [id, name(id)]);
    if (this.gen === 5 && info?.h && !out.some(([id]) => id === info.h)) out.push([info.h, `${name(info.h)} (Hidden)`]);
    return out;
  }

  override abilityValue(m: Mon) {
    return m.ability;
  }

  override setAbility(m: Mon, value: number) {
    const info = infoOf(this.fmt, m);
    m.ability = value;
    m.dirty = true;
    const regular = info?.ai ?? [];
    const slot = regular.indexOf(value);
    if (this.gen === 5) m.x.hiddenAbility = slot < 0 && info?.h === value ? 1 : 0;
    if (slot < 0 || regular.length < 2 || regular[0] === regular[1]) return;
    if (((m.pid >>> abilityShift(this.fmt, m)) & 1) !== slot) m.pid = rollPidDs(this.fmt, m, { abilityBit: slot });
  }

  override formOptions(m: Mon): Option[] {
    return (this.fmt.forms[m.species] ?? []).map((name, i) => [i, name]);
  }

  override exportMon(m: Mon) {
    return plainDs(this.fmt, m);
  }

  override importMon(bytes: Uint8Array, name?: string) {
    if (bytes.length !== BOX_SIZE && bytes.length !== this.fmt.partySize) return null;
    const box = bytes.slice(0, BOX_SIZE);
    for (const candidate of [encryptDs(box), box]) {
      const m = this.decode(candidate, false);
      if (!m || m.bad) continue;
      const transferred = m.metLocation >= 30000;
      const sure = name?.toLowerCase().endsWith(`.${this.monExt}`);
      if (!sure && (this.gen === 4 ? m.originGame >= 20 || transferred : m.originGame < 20 && !transferred)) return null;
      m.dirty = true;
      return m;
    }
    return null;
  }
}
