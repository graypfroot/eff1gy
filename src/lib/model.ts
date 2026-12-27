import type { GenData, SpeciesInfo } from "./data";
import { expForLevel, levelForExp, maxPP } from "./data";
import { localName } from "./names";

export type Option = [value: number, label: string];

export interface Mon {
  species: number;
  form: number;
  nickname: string;
  isNicknamed: boolean;
  otName: string;
  tid: number;
  sid: number;
  otGender: number;
  exp: number;
  level: number;
  item: number;
  moves: number[];
  pp: number[];
  ppUps: number[];
  relearn: number[];
  ivs: number[];
  evs: number[];
  friendship: number;
  pokerus: number;
  isEgg: boolean;
  fateful: boolean;
  pid: number;
  ec: number;
  nature: number;
  statNature: number;
  genderId: number;
  ability: number;
  abilityNum: number;
  ball: number;
  metLocation: number;
  eggLocation: number;
  metLevel: number;
  metDate: number[];
  eggDate: number[];
  originGame: number;
  language: number;
  markings: number;
  status: number;
  hp: number;
  ribbons: string[];
  x: Record<string, number>;
  xs: Record<string, string>;

  bad: boolean;
  dirty: boolean;
  raw: Uint8Array | null;
  rawParty: boolean;
  rawOt: Uint8Array | null;
  rawNick: Uint8Array | null;
}

export function newMon(): Mon {
  return {
    species: 0, form: 0, nickname: "", isNicknamed: false, otName: "", tid: 0, sid: 0, otGender: 0,
    exp: 0, level: 1, item: 0,
    moves: [0, 0, 0, 0], pp: [0, 0, 0, 0], ppUps: [0, 0, 0, 0], relearn: [0, 0, 0, 0],
    ivs: [0, 0, 0, 0, 0, 0], evs: [0, 0, 0, 0, 0, 0],
    friendship: 70, pokerus: 0, isEgg: false, fateful: false,
    pid: 0, ec: 0, nature: 0, statNature: 0, genderId: 0, ability: 0, abilityNum: 0,
    ball: 4, metLocation: 0, eggLocation: 0, metLevel: 0, metDate: [0, 0, 0], eggDate: [0, 0, 0],
    originGame: 0, language: 2, markings: 0, status: 0, hp: -1, ribbons: [], x: {}, xs: {},
    bad: false, dirty: true, raw: null, rawParty: false, rawOt: null, rawNick: null,
  };
}

export function cloneMon(m: Mon): Mon {
  return {
    ...m,
    moves: [...m.moves], pp: [...m.pp], ppUps: [...m.ppUps], relearn: [...m.relearn],
    ivs: [...m.ivs], evs: [...m.evs], metDate: [...m.metDate], eggDate: [...m.eggDate],
    ribbons: [...m.ribbons], x: { ...m.x }, xs: { ...m.xs },
    raw: m.raw ? m.raw.slice() : null,
  };
}

export interface Box {
  name: string;
  slots: (Mon | null)[];
}

export interface BagSlot {
  item: number;
  qty: number;
}

export interface Pocket {
  name: string;
  slots: BagSlot[];
  maxQty: number;
  items: number[];
  fixed?: boolean;
  labels?: string[];
  noQty?: boolean;
}

export interface Trainer {
  name: string;
  tid: number;
  sid: number;
  gender: number;
  money: number;
  coins: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export type Feature =
  | "item" | "friendship" | "pokerus" | "pid" | "ec" | "sid" | "trainerGender" | "coins"
  | "met" | "metDate" | "eggMet" | "relearn" | "egg" | "fateful" | "nicknamed" | "statNature" | "gbStats"
  | "otGender" | "language" | "origin" | "ball" | "markings" | "ribbons";

export interface FieldSpec {
  key: string;
  label: string;
  tab: "Main" | "Stats" | "Moves" | "OT";
  kind: "num" | "pick" | "bool" | "text";
  max?: number;
  maxLen?: number;
  options?: Option[];
  vars?: Record<string, string | number>;
}

export interface RawBlock {
  id: string;
  label: string;
  kind: string;
  data: Uint8Array;
  flag?: boolean;
}

export interface GameTime {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
}

export interface Roamer {
  species: number;
  level: number;
  hp: number;
  active: boolean;
  shiny: boolean;
}

export interface GameEvents {
  flags: { id: number; name: string }[];
  vars: { id: number; name: string }[];
  flag(id: number): boolean;
  setFlag(id: number, on: boolean): void;
  getVar(id: number): number;
  setVar(id: number, v: number): void;
  roamer?: { get(): Roamer; set(r: Roamer): void };
  clocks?: { name: string; get(): GameTime; set(t: GameTime): void }[];
}

export type Loc = { box: number; index: number };

export const PARTY = -1;

export type Gender = "M" | "F" | "-";

export abstract class SaveFile {
  abstract readonly gen: number;
  abstract readonly game: string;
  abstract readonly data: GenData;
  abstract readonly nickLen: number;
  abstract readonly otLen: number;
  abstract readonly boxNameLen: number;
  abstract readonly maxMoney: number;
  abstract readonly maxCoins: number;
  abstract readonly features: ReadonlySet<Feature>;
  readonly maxIv: number = 31;
  readonly maxEv: number = 255;
  readonly evLimit: number = 510;
  lists: { balls: Option[]; games: Option[]; languages: Option[]; locations: Option[] } =
    { balls: [], games: [], languages: [], locations: [] };
  extraFields: FieldSpec[] = [];
  readonly monExt: string = "";

  fileName = "";
  trainer: Trainer = { name: "", tid: 0, sid: 0, gender: 0, money: 0, coins: 0, hours: 0, minutes: 0, seconds: 0 };
  party: Mon[] = [];
  boxes: Box[] = [];
  currentBox = 0;
  pockets: Pocket[] = [];
  checks: { name: string; ok: boolean }[] = [];
  allClothes = false;

  abstract export(): Uint8Array;
  abstract blank(): Mon;

  // a blank starts out as bulbasaur, which older saves can only get from another game. this is the game the save is really from
  get ownGame(): number {
    return this.blank().originGame;
  }
  abstract stats: (m: Mon) => number[];
  abstract gender: (m: Mon) => Gender;
  abstract isShiny: (m: Mon) => boolean;
  abstract setShiny(m: Mon, shiny: boolean): void;
  abstract cleanText: (s: string, max: number) => string;

  nature(_m: Mon): number {
    return -1;
  }
  setNature(_m: Mon, _nature: number): void {}
  canSetGender(_m: Mon): boolean {
    return false;
  }
  setGender(_m: Mon, _gender: Gender): void {}
  abilityOptions(_m: Mon): Option[] {
    return [];
  }
  abilityValue(_m: Mon): number {
    return 0;
  }
  setAbility(_m: Mon, _value: number): void {}
  formOptions(_m: Mon): Option[] {
    return [];
  }
  info(m: Mon): SpeciesInfo | null {
    const base = this.data.species[m.species] ?? null;
    return base?.f?.[m.form] ?? base;
  }
  fixup(_m: Mon): void {}
  rawBlocks(): RawBlock[] {
    return [];
  }
  setRawFlag(_id: string, _on: boolean): void {}
  packRaw(): Uint8Array | null {
    return null;
  }
  reseal(): Uint8Array {
    return this.packRaw() ?? this.export();
  }
  salvage(_m: Mon): Mon | null {
    return null;
  }
  lacks(_item: number): boolean {
    return false;
  }
  hasClothes(): boolean {
    return false;
  }
  clothesLeft(): number | null {
    return 0;
  }
  hasEvents(): boolean {
    return false;
  }
  async events(): Promise<GameEvents | null> {
    return null;
  }
  // edits that skip the model, like event flags. undo keeps one per step, so return prev if nothing changed
  sideState(prev?: unknown): unknown {
    return prev ?? null;
  }
  setSideState(_state: unknown): void {}
  exportMon(_m: Mon): Uint8Array | null {
    return null;
  }
  importMon(_bytes: Uint8Array, _name?: string): Mon | null {
    return null;
  }

  get checksOk() {
    return this.checks.every((c) => c.ok);
  }

  has(f: Feature) {
    return this.features.has(f);
  }

  get(loc: Loc): Mon | null {
    return (loc.box === PARTY ? this.party[loc.index] : this.boxes[loc.box]?.slots[loc.index]) ?? null;
  }

  set(loc: Loc, m: Mon | null) {
    if (loc.box !== PARTY) {
      this.boxes[loc.box].slots[loc.index] = m;
      return;
    }
    if (m) {
      if (loc.index < this.party.length) this.party[loc.index] = m;
      else if (this.party.length < 6) this.party.push(m);
    } else if (loc.index < this.party.length && this.party.length > 1) {
      this.party.splice(loc.index, 1);
    }
  }

  find(m: Mon): Loc | null {
    const p = this.party.indexOf(m);
    if (p >= 0) return { box: PARTY, index: p };
    for (let b = 0; b < this.boxes.length; b++) {
      const i = this.boxes[b].slots.indexOf(m);
      if (i >= 0) return { box: b, index: i };
    }
    return null;
  }

  canClear(loc: Loc) {
    return loc.box !== PARTY || this.party.length > 1;
  }

  move(from: Loc, to: Loc, copy = false) {
    const a = this.get(from);
    if (!a || (from.box === to.box && from.index === to.index)) return;
    const b = this.get(to);
    if (copy) {
      if (to.box === PARTY && !b && this.party.length >= 6) return;
      this.set(to, cloneMon(a));
      return;
    }
    if (b) {
      this.set(to, a);
      this.set(from, b);
      return;
    }
    if (!this.canClear(from)) return;
    if (to.box === PARTY && from.box !== PARTY && this.party.length >= 6) return;
    if (from.box === PARTY && to.box === PARTY) {
      this.party.splice(from.index, 1);
      this.party.push(a);
      return;
    }
    this.set(to, a);
    this.set(from, null);
  }

  *all(): Generator<[Mon, Loc]> {
    for (let i = 0; i < this.party.length; i++) yield [this.party[i], { box: PARTY, index: i }];
    for (let b = 0; b < this.boxes.length; b++) {
      const slots = this.boxes[b].slots;
      for (let i = 0; i < slots.length; i++) if (slots[i]) yield [slots[i]!, { box: b, index: i }];
    }
  }

  sortBox(box: number) {
    const mons = this.boxes[box].slots.filter((m): m is Mon => m !== null)
      .sort((a, b) => Number(a.bad) - Number(b.bad) || a.species - b.species || a.form - b.form || b.level - a.level);
    this.clearBox(box);
    mons.forEach((m, i) => this.set({ box, index: i }, m));
  }

  clearBox(box: number): number {
    for (;;) {
      const slots = this.boxes[box].slots;
      const index = slots.findIndex((m) => m !== null);
      if (index < 0) return 0;
      const before = slots.filter(Boolean).length;
      this.set({ box, index }, null);
      if (this.boxes[box].slots.filter(Boolean).length >= before) return before;
    }
  }

  setSpecies(m: Mon, species: number) {
    const next = this.data.species[species];
    if (!next) return;
    const wasDefault = !this.data.species[m.species] || m.nickname === this.defaultName(m.species, m.language);
    m.species = species;
    m.form = 0;
    const forms = this.formOptions(m);
    if (forms.length && !forms.some(([v]) => v === 0)) m.form = forms[0][0];
    if (wasDefault && !m.isEgg) m.nickname = this.defaultName(species, m.language);
    const abilities = this.abilityOptions(m);
    if (abilities.length && !abilities.some(([v]) => v === this.abilityValue(m))) this.setAbility(m, abilities[0][0]);
    m.exp = expForLevel(this.data, species, m.level);
    m.dirty = true;
  }

  defaultName(species: number, language = 2) {
    const own = this.gen > 2 ? this.cleanText((localName(language, species) ?? "").toUpperCase(), this.nickLen) : "";
    return own || this.cleanText((this.data.species[species]?.n ?? "").toUpperCase(), this.nickLen);
  }

  setLevel(m: Mon, level: number) {
    m.level = level;
    m.exp = expForLevel(this.data, m.species, level);
    m.dirty = true;
  }

  setExp(m: Mon, exp: number) {
    m.exp = Math.min(exp, expForLevel(this.data, m.species, 100));
    m.level = levelForExp(this.data, m.species, m.exp);
    m.dirty = true;
  }

  setMove(m: Mon, i: number, move: number) {
    m.moves[i] = move;
    if (move === 0) m.ppUps[i] = 0;
    m.pp[i] = maxPP(this.data, move, m.ppUps[i]);
    m.dirty = true;
  }

  setPPUps(m: Mon, i: number, ups: number) {
    m.ppUps[i] = ups;
    m.pp[i] = maxPP(this.data, m.moves[i], ups);
    m.dirty = true;
  }
}
