import { localName } from "../names";
import { clamp, rand32, u16le, w16le } from "../bytes";
import { placeEncounter } from "../encounters";
import { type GenData, type SpeciesInfo } from "../data";
import { newMon, SaveFile, type Box, type Feature, type Gender, type Mon, type Option, type RawBlock } from "../model";
import type { LiveLayout } from "../liveram";
import { addClothes, type Closet } from "./clothes";
import { decryptSave, encryptSave, indexBlocks, T, typeSize, type Block } from "./block";
import {
  cleanText16, decodePk, emptySlot, exportPk, HYPER_KEYS, importPk, packPk, readText, salvagePk, writeText, type PkLayout,
} from "./pkm";

export type SpeciesX = SpeciesInfo & { fn?: (string | null)[] };

export interface SCConfig {
  gen: number;
  data: GenData;
  pk: PkLayout;
  keys: { box: number; party: number; boxNames: number; currentBox: number; status: number };
  boxSlot: number;
  partySlot: number;
  boxStats: boolean;
  countByte: boolean;
  status: { id: number; game: number; gender: number; language: number; name: number };
  names: Record<number, string>;
  fallbackName: string;
  version: number;
  maxMoney: number;
  maxBall: number;
  maxGame: number;
  features: Feature[];
  metLocation: number;
  languages?: Option[];
  starter?: number;
  firstMove?: number;
}

export const PER_BOX = 30;
const BOX_NAME_BYTES = 0x22;
const NAME_BYTES = 0x1a;

const BALLS = ["Master", "Ultra", "Great", "Poké", "Safari", "Net", "Dive", "Nest", "Repeat", "Timer", "Luxury",
  "Premier", "Dusk", "Heal", "Quick", "Cherish", "Fast", "Level", "Lure", "Heavy", "Love", "Friend", "Moon", "Sport",
  "Dream", "Beast", "Strange", "Poké (Hisui)", "Great (Hisui)", "Ultra (Hisui)", "Feather", "Wing", "Jet",
  "Heavy (Hisui)", "Leaden", "Gigaton", "Origin"];

const GAMES: Option[] = [
  [1, "Sapphire"], [2, "Ruby"], [3, "Emerald"], [4, "FireRed"], [5, "LeafGreen"], [15, "Colosseum / XD"],
  [10, "Diamond"], [11, "Pearl"], [12, "Platinum"], [7, "HeartGold"], [8, "SoulSilver"],
  [20, "White"], [21, "Black"], [22, "White 2"], [23, "Black 2"],
  [24, "X"], [25, "Y"], [26, "Alpha Sapphire"], [27, "Omega Ruby"],
  [30, "Sun"], [31, "Moon"], [32, "Ultra Sun"], [33, "Ultra Moon"], [34, "GO"],
  [35, "Red (Virtual Console)"], [36, "Green / Blue (Virtual Console)"], [37, "Blue (Virtual Console)"],
  [38, "Yellow (Virtual Console)"], [39, "Gold (Virtual Console)"], [40, "Silver (Virtual Console)"],
  [41, "Crystal (Virtual Console)"], [42, "Let's Go, Pikachu!"], [43, "Let's Go, Eevee!"],
  [44, "Sword"], [45, "Shield"], [47, "Legends: Arceus"], [48, "Brilliant Diamond"], [49, "Shining Pearl"],
  [50, "Scarlet"], [51, "Violet"], [52, "Legends: Z-A"],
];

const LANGUAGES: Option[] = [[1, "JPN"], [2, "ENG"], [3, "FRE"], [4, "ITA"], [5, "GER"], [7, "SPA"], [8, "KOR"],
  [9, "CHS"], [10, "CHT"]];

const GENDERS: Gender[] = ["M", "F", "-"];
const ABILITY_SLOTS = [1, 2, 4];
const SLOT_LABELS = ["1", "2", "H"];

interface Snapshot {
  name: string;
  tid: number;
  sid: number;
  gender: number;
  party: Mon[];
  boxes: (Mon | null)[][];
  boxNames: string[];
  currentBox: number;
  pockets: string[];
}

export abstract class SCSave extends SaveFile {
  readonly gen: number;
  readonly data: GenData;
  readonly game: string;
  readonly nickLen = 12;
  readonly otLen = 12;
  readonly boxNameLen = 16;
  readonly maxMoney: number;
  readonly maxCoins = 0;
  readonly features: ReadonlySet<Feature>;
  override readonly maxEv = 252;
  override readonly monExt: string;
  readonly version: number;
  readonly language: number;

  protected readonly cfg: SCConfig;
  protected readonly L: PkLayout;
  protected readonly blocks: Block[];
  protected readonly index: Map<number, Block>;
  protected loaded!: Snapshot;

  constructor(file: Uint8Array, cfg: SCConfig) {
    super();
    this.cfg = cfg;
    this.L = cfg.pk;
    this.gen = cfg.gen;
    this.data = cfg.data;
    this.maxMoney = cfg.maxMoney;
    this.features = new Set(cfg.features);
    this.monExt = cfg.pk.ext;
    this.extraFields = cfg.pk.fields;

    const { blocks, hashOk } = decryptSave(file);
    this.blocks = blocks;
    this.index = indexBlocks(blocks);
    this.checks = [{ name: "SHA-256", ok: hashOk }];

    const st = this.blk(cfg.keys.status).data;
    const S = cfg.status;
    this.version = st[S.game];
    this.language = st[S.language];
    this.game = cfg.names[this.version] ?? cfg.fallbackName;
    this.trainer.name = readText(st, S.name, NAME_BYTES / 2);
    this.trainer.tid = u16le(st, S.id);
    this.trainer.sid = u16le(st, S.id + 2);
    this.trainer.gender = st[S.gender];

    const L = this.L;
    const D = this.data;
    const pb = this.blk(cfg.keys.party).data;
    const count = cfg.countByte ? Math.min(6, pb[6 * cfg.partySlot]) : 6;
    for (let i = 0; i < count; i++) {
      const o = i * cfg.partySlot;
      const m = decodePk(pb.subarray(o, o + L.party), L, D, true, true);
      if (m) this.party.push(m);
      else if (!cfg.countByte) break;
    }

    const bd = this.blk(cfg.keys.box).data;
    const names = this.opt(cfg.keys.boxNames)?.data;
    const slotBytes = cfg.boxStats ? L.party : L.stored;
    const boxCount = Math.floor(bd.length / (PER_BOX * cfg.boxSlot));
    for (let b = 0; b < boxCount; b++) {
      const stored = names && (b + 1) * BOX_NAME_BYTES <= names.length
        ? readText(names, b * BOX_NAME_BYTES, BOX_NAME_BYTES / 2) : "";
      const box: Box = { name: stored || `Box ${b + 1}`, slots: [] };
      for (let i = 0; i < PER_BOX; i++) {
        const o = (b * PER_BOX + i) * cfg.boxSlot;
        box.slots.push(decodePk(bd.subarray(o, o + slotBytes), L, D, cfg.boxStats, false));
      }
      this.boxes.push(box);
    }
    this.currentBox = clamp(this.opt(cfg.keys.currentBox)?.data[0] ?? 0, 0, Math.max(0, boxCount - 1));

    this.lists = {
      balls: BALLS.slice(0, cfg.maxBall).map((n, i): Option => [i + 1, `${n} Ball`]),
      games: GAMES.filter(([id]) => id <= cfg.maxGame),
      languages: cfg.languages ?? LANGUAGES,
      locations: [...D.locations].sort((a, b) => a[0] - b[0]),
    };
  }

  protected blk(key: number): Block {
    const b = this.index.get(key);
    if (!b) throw new Error(`Save is missing block 0x${key.toString(16).padStart(8, "0")}`);
    return b;
  }

  protected opt(key: number): Block | undefined {
    return this.index.get(key);
  }

  protected snapshot() {
    const t = this.trainer;
    this.loaded = {
      name: t.name, tid: t.tid, sid: t.sid, gender: t.gender,
      party: [...this.party],
      boxes: this.boxes.map((b) => [...b.slots]),
      boxNames: this.boxes.map((b) => b.name),
      currentBox: this.currentBox,
      pockets: this.pockets.map((p) => JSON.stringify(p.slots)),
    };
  }

  protected pocketChanged(i: number) {
    return JSON.stringify(this.pockets[i].slots) !== this.loaded.pockets[i];
  }

  protected abstract writeGame(): void;
  protected sealBoxSlot(_slot: Uint8Array): void {}
  protected sealPartySlot(_slot: Uint8Array): void {}

  // export only borrows the blocks, so a preview can't change what undo or the next save starts from
  export(): Uint8Array {
    const kept = this.blocks.map((b) => b.data.slice());
    try {
      return this.build();
    } finally {
      this.blocks.forEach((b, i) => b.data.set(kept[i]));
    }
  }

  private build(): Uint8Array {
    const { cfg, L, loaded } = this;
    const D = this.data;
    const t = this.trainer;

    const st = this.blk(cfg.keys.status).data;
    const S = cfg.status;
    if (t.name !== loaded.name) {
      st.fill(0, S.name, S.name + NAME_BYTES);
      writeText(st, S.name, NAME_BYTES / 2, t.name, this.otLen);
    }
    if (t.tid !== loaded.tid) w16le(st, S.id, t.tid);
    if (t.sid !== loaded.sid) w16le(st, S.id + 2, t.sid);
    if (t.gender !== loaded.gender) st[S.gender] = t.gender;

    const pb = this.blk(cfg.keys.party).data;
    const wasInParty = new Set(loaded.party);
    for (let i = 0; i < 6; i++) {
      const m: Mon | undefined = this.party[i];
      const before: Mon | undefined = loaded.party[i];
      if (m === before && !m?.dirty) continue;
      const slot = pb.subarray(i * cfg.partySlot, (i + 1) * cfg.partySlot);
      if (m) {
        slot.set(packPk(m, L, D, { stats: true, refresh: !wasInParty.has(m) }));
      } else {
        slot.fill(0);
        slot.set(emptySlot(L, true));
      }
      this.sealPartySlot(slot);
    }
    if (cfg.countByte && this.party.length !== loaded.party.length) pb[6 * cfg.partySlot] = this.party.length;

    const names = this.opt(cfg.keys.boxNames)?.data;
    this.boxes.forEach((box, b) => {
      if (box.name !== loaded.boxNames[b] && names && (b + 1) * BOX_NAME_BYTES <= names.length) {
        names.fill(0, b * BOX_NAME_BYTES, (b + 1) * BOX_NAME_BYTES);
        writeText(names, b * BOX_NAME_BYTES, BOX_NAME_BYTES / 2, box.name, this.boxNameLen);
      }
    });
    this.packBoxes();

    const cur = this.opt(cfg.keys.currentBox);
    if (cur && cur.data.length && this.currentBox !== loaded.currentBox) cur.data[0] = this.currentBox;

    this.writeGame();
    this.writeClothes();
    return encryptSave(this.blocks);
  }

  protected closet(): Closet | null {
    return [];
  }

  protected readonly ownedFlag: number = 0;
  private undressed: Map<number, Uint8Array> | null = null;

  override clothesLeft() {
    const closet = this.closet();
    if (!closet) return null;
    if (this.allClothes) return 0;
    return closet.reduce((n, [key, ids]) => {
      const d = this.undressed?.get(key) ?? this.opt(key)?.data;
      return d ? n + addClothes(d.slice(), ids, this.ownedFlag) : n;
    }, 0);
  }

  private writeClothes() {
    if (!this.allClothes && !this.undressed) return;
    const had = (this.undressed ??= new Map());
    for (const [key, ids] of this.closet() ?? []) {
      const d = this.opt(key)?.data;
      if (!d) continue;
      if (!had.has(key)) had.set(key, d.slice());
      d.set(had.get(key)!);
      if (this.allClothes) addClothes(d, ids, this.ownedFlag);
    }
  }

  private packBoxes(bd = this.blk(this.cfg.keys.box).data) {
    const { cfg, L, loaded } = this;
    this.boxes.forEach((box, b) => {
      box.slots.forEach((m, i) => {
        if (m === loaded.boxes[b][i] && !m?.dirty) return;
        const slot = bd.subarray((b * PER_BOX + i) * cfg.boxSlot, (b * PER_BOX + i + 1) * cfg.boxSlot);
        slot.set(m ? packPk(m, L, this.data, { stats: cfg.boxStats }) : emptySlot(L, cfg.boxStats));
        this.sealBoxSlot(slot);
      });
    });
    return bd.subarray(0, this.boxes.length * PER_BOX * cfg.boxSlot);
  }

  liveLayout(): LiveLayout {
    return { stride: this.cfg.boxSlot, end: this.L.stored, slots: this.boxes.length * PER_BOX };
  }

  liveBoxes(): Uint8Array {
    return this.packBoxes(this.blk(this.cfg.keys.box).data.slice()).slice();
  }

  // what the game has in memory right now wins over the file
  liveLoad(bytes: Uint8Array) {
    const { cfg, L } = this;
    const bd = this.blk(cfg.keys.box).data;
    bd.set(bytes.subarray(0, Math.min(bytes.length, this.boxes.length * PER_BOX * cfg.boxSlot)));
    const slotBytes = cfg.boxStats ? L.party : L.stored;
    this.boxes.forEach((box, b) => {
      box.slots = box.slots.map((_, i) => {
        const o = (b * PER_BOX + i) * cfg.boxSlot;
        return decodePk(bd.subarray(o, o + slotBytes), L, this.data, cfg.boxStats, false);
      });
    });
    this.loaded.boxes = this.boxes.map((b) => [...b.slots]);
  }

  override rawBlocks(): RawBlock[] {
    const pretty: Record<string, string> = { box: "Boxes", party: "Party", status: "Trainer", boxNames: "Box names", currentBox: "Current box" };
    const names = new Map(Object.entries(this.cfg.keys).map(([k, v]) => [v as number, pretty[k] ?? k]));
    const TYPE = Object.fromEntries(Object.entries(T).map(([k, v]) => [v, k]));
    return this.blocks.map((b) => ({
      id: b.key.toString(16).padStart(8, "0"),
      label: names.get(b.key) ?? b.key.toString(16).padStart(8, "0").toUpperCase(),
      kind: b.type === T.Bool1 || b.type === T.Bool2 ? "Bool" : b.type === T.Array ? `${TYPE[b.sub]}[${b.data.length / typeSize(b.sub)}]` : TYPE[b.type] ?? "?",
      data: b.data,
      flag: b.type === T.Bool1 ? false : b.type === T.Bool2 ? true : undefined,
    }));
  }

  override salvage(m: Mon) {
    return m.raw ? salvagePk(m.raw, this.L, this.data, m.rawParty) : null;
  }

  override setRawFlag(id: string, on: boolean) {
    const b = this.blocks.find((x) => x.key === parseInt(id, 16));
    if (b && (b.type === T.Bool1 || b.type === T.Bool2)) b.type = on ? T.Bool2 : T.Bool1;
  }

  override packRaw() {
    return encryptSave(this.blocks);
  }

  stats = (m: Mon) => this.L.stats(m, this.info(m));
  gender = (m: Mon): Gender => GENDERS[m.genderId] ?? "-";
  isShiny = (m: Mon) => ((m.tid ^ m.sid ^ (m.pid >>> 16) ^ (m.pid & 0xffff)) & 0xffff) < 16;
  cleanText = cleanText16;

  setShiny(m: Mon, shiny: boolean) {
    if (this.isShiny(m) === shiny) return;
    const low = m.pid & 0xffff;
    m.pid = shiny ? (((m.tid ^ m.sid ^ low ^ 1) << 16) | low) >>> 0 : (m.pid ^ 0x10000000) >>> 0;
    m.dirty = true;
  }

  override defaultName(species: number, language = 2) {
    return cleanText16(localName(language, species) ?? this.data.species[species]?.n ?? "", this.nickLen);
  }

  override nature(m: Mon) {
    return m.nature;
  }

  override setNature(m: Mon, nature: number) {
    if (m.statNature === m.nature) m.statNature = nature;
    m.nature = nature;
    m.dirty = true;
  }

  override canSetGender(m: Mon) {
    const g = this.info(m)?.g ?? 255;
    return g > 0 && g < 254;
  }

  override setGender(m: Mon, gender: Gender) {
    m.genderId = Math.max(0, GENDERS.indexOf(gender));
    m.dirty = true;
  }

  override abilityOptions(m: Mon): Option[] {
    const info = this.info(m);
    if (!info?.a || !info.ai) return [];
    return info.a.map((name, i) => [ABILITY_SLOTS[i], `${name} (${SLOT_LABELS[i]})`]);
  }

  override abilityValue(m: Mon) {
    if (ABILITY_SLOTS.includes(m.abilityNum)) return m.abilityNum;
    const i = this.info(m)?.ai?.indexOf(m.ability) ?? -1;
    return ABILITY_SLOTS[Math.max(0, i)];
  }

  override setAbility(m: Mon, value: number) {
    const i = Math.max(0, ABILITY_SLOTS.indexOf(value));
    m.abilityNum = ABILITY_SLOTS[i];
    m.ability = this.info(m)?.ai?.[i] ?? m.ability;
    m.dirty = true;
  }

  override formOptions(m: Mon): Option[] {
    const names = (this.data.species[m.species] as SpeciesX | null)?.fn;
    if (!names) return [];
    const out: Option[] = [];
    names.forEach((n, i) => { if (n !== null) out.push([i, n || "Normal"]); });
    return out;
  }

  override fixup(m: Mon) {
    const info = this.info(m);
    if (!info) return;
    if (info.g === 255) m.genderId = 2;
    else if (info.g === 254) m.genderId = 1;
    else if (info.g === 0) m.genderId = 0;
    else if (m.genderId > 1) m.genderId = 0;
    if (info.ai && !info.ai.includes(m.ability)) {
      m.ability = info.ai[Math.max(0, ABILITY_SLOTS.indexOf(m.abilityNum))];
    }
    m.x[m.x.handler ? "htFriendship" : "otFriendship"] = m.friendship;
  }

  override get ownGame() {
    return this.cfg.names[this.version] ? this.version : this.cfg.version;
  }

  blank(): Mon {
    const m = newMon();
    const t = this.trainer;
    const species = this.cfg.starter ?? this.data.species.findIndex((s) => s !== null);
    m.species = species;
    m.otName = t.name;
    m.tid = t.tid;
    m.sid = t.sid;
    m.otGender = t.gender;
    m.language = this.language || 2;
    m.nickname = this.defaultName(species, m.language);
    m.originGame = this.ownGame;
    m.level = 5;
    m.metLevel = 5;
    m.exp = this.data.exp[this.data.species[species]!.x][5];
    m.ec = rand32();
    do m.pid = rand32(); while (this.isShiny(m));
    const iv = rand32();
    m.ivs = m.ivs.map((_, i) => (iv >>> (i * 5)) & 31);
    m.nature = m.statNature = rand32() % 25;
    m.friendship = 50;
    m.metLocation = this.cfg.metLocation;
    const now = new Date();
    m.metDate = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
    m.x.handler = 0;
    m.x.htGender = 0;
    m.x.htLanguage = 0;
    m.x.htFriendship = 0;
    m.xs.htName = "";
    for (const k of HYPER_KEYS) m.x[k] = 0;
    const size = rand32();
    m.x.height = size & 0xff;
    m.x.weight = (size >>> 8) & 0xff;
    if (this.L.scale >= 0) m.x.scale = (size >>> 16) & 0xff;
    const info = this.info(m);
    this.L.init(m, info);
    m.abilityNum = 1;
    m.ability = info?.ai?.[0] ?? 0;
    this.fixup(m);
    if (this.canSetGender(m)) m.genderId = (rand32() & 0xff) < (info?.g ?? 127) ? 1 : 0;
    this.setMove(m, 0, this.cfg.firstMove ?? 33);
    placeEncounter(this, m, true);
    if (m.x.obedience !== undefined) m.x.obedience = m.metLevel;
    return m;
  }

  protected owns(m: Mon) {
    const t = this.trainer;
    return m.tid === t.tid && m.sid === t.sid && m.otGender === t.gender && m.otName === t.name;
  }

  override exportMon(m: Mon) {
    return m.bad ? null : exportPk(m, this.L, this.data);
  }

  override importMon(bytes: Uint8Array) {
    const m = importPk(bytes, this.L, this.data);
    if (!m) return null;
    const t = this.trainer;
    if (!this.owns(m) && !m.isEgg) {
      if (m.xs.htName !== t.name || m.x.handler !== 1) m.friendship = 50;
      m.x.handler = 1;
      m.xs.htName = t.name;
      m.x.htGender = t.gender;
      m.x.htLanguage = this.language;
      m.x.htFriendship = m.friendship;
    }
    return m;
  }
}
