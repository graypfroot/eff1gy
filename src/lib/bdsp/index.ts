import { clamp, rand32, u16le, u32le, w16le, w32le } from "../bytes";
import { expForLevel } from "../data";
import { placeEncounter } from "../encounters";
import { md5 } from "../hash";
import { HT_KEYS, LANGUAGES, readStr, statLabel, SwitchSave, today, writeStr } from "../lgpe/shared";
import { newMon, type Box, type Feature, type FieldSpec, type Mon, type Option, type Pocket, type SaveFile } from "../model";
import { isBDSP, REVISIONS } from "./detect";
import { CONTEST_KEYS, D, decode8b, decrypt8b, EMPTY, encrypt8b, NO_LOCATION, pack8b, SIZE, stats8b, STORED, valid8b } from "./pb8";
import type { RawBlock } from "../model";

const ITEMS = 0x0563c;
const PARTY_OFS = 0x14098;
const LAYOUT = 0x148aa;
const BOXES = 0x14ef4;
const CONFIG = 0x79b74;
const STATUS = 0x79bb4;
const PLAYTIME = 0x79c04;
const HASH = 0xe9818;

const BOX_COUNT = 40;
const PER_BOX = 30;
const BOX_NAME = 0x22;
const UNLOCKED = LAYOUT + 0x61d;
const CURRENT_BOX = LAYOUT + 0x61e;
const ITEM = 16;

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const POCKETS: { name: string; maxQty: number; items: number[] }[] = [
  { name: "Items", maxQty: 999,
    items: [...range(45, 53), ...range(72, 85), 93, 94, ...range(107, 112), 135, 136, 213, 214, 215, ...range(217, 327), 537,
      ...range(565, 570), 644, 645, 849, ...range(1231, 1251), 1606] },
  { name: "Key Items", maxQty: 1,
    items: [428, 431, 432, 433, 438, 439, 440, 443, ...range(445, 455), ...range(459, 464), 466, 467, 631, 632, 1267, 1278, 1822] },
  { name: "TMs", maxQty: 999, items: range(328, 427) },
  { name: "Medicine", maxQty: 999, items: [...range(17, 44), 54] },
  { name: "Berries", maxQty: 999, items: [...range(149, 212), 686] },
  { name: "Balls", maxQty: 999, items: [...range(1, 16), ...range(492, 500), 576, 851] },
  { name: "Battle Items", maxQty: 999, items: range(55, 63) },
  { name: "Treasures", maxQty: 999, items: [...range(86, 92), ...range(99, 106), 795, 796, ...range(1808, 1821)] },
];

const BALLS = ["Master", "Ultra", "Great", "Poké", "Safari", "Net", "Dive", "Nest", "Repeat", "Timer", "Luxury", "Premier",
  "Dusk", "Heal", "Quick", "Cherish", "Fast", "Level", "Lure", "Heavy", "Love", "Friend", "Moon", "Sport", "Dream", "Beast",
  "Strange"];

const GAMES: Option[] = [
  [1, "Sapphire"], [2, "Ruby"], [3, "Emerald"], [4, "FireRed"], [5, "LeafGreen"], [7, "HeartGold"], [8, "SoulSilver"],
  [10, "Diamond"], [11, "Pearl"], [12, "Platinum"], [15, "Colosseum / XD"], [20, "White"], [21, "Black"], [22, "White 2"],
  [23, "Black 2"], [24, "X"], [25, "Y"], [26, "Alpha Sapphire"], [27, "Omega Ruby"], [30, "Sun"], [31, "Moon"],
  [32, "Ultra Sun"], [33, "Ultra Moon"], [34, "Pokémon GO"], [35, "Red (VC)"], [36, "Green (VC)"], [37, "Blue (VC)"],
  [38, "Yellow (VC)"], [39, "Gold (VC)"], [40, "Silver (VC)"], [41, "Crystal (VC)"], [42, "Let's Go, Pikachu!"],
  [43, "Let's Go, Eevee!"], [44, "Sword"], [45, "Shield"], [47, "Legends: Arceus"], [48, "Brilliant Diamond"],
  [49, "Shining Pearl"],
];

const CONTEST_LABELS = ["Cool", "Beauty", "Cute", "Clever", "Tough", "Sheen"];

const EXTRA: FieldSpec[] = [
  ...HT_KEYS.map((key, i): FieldSpec => ({ key, label: "{stat} hyper trained", vars: { stat: statLabel(i) }, tab: "Stats", kind: "bool" })),
  ...CONTEST_KEYS.map((key, i): FieldSpec => ({ key, label: CONTEST_LABELS[i], tab: "Stats", kind: "num", max: 255 })),
  { key: "height", label: "Height", tab: "Main", kind: "num", max: 255 },
  { key: "weight", label: "Weight", tab: "Main", kind: "num", max: 255 },
  { key: "handler", label: "Current handler", tab: "OT", kind: "pick", options: [[0, "Original Trainer"], [1, "Latest handler"]] },
  { key: "htName", label: "Handler name", tab: "OT", kind: "text", maxLen: 12 },
  { key: "htGender", label: "Handler gender", tab: "OT", kind: "pick", options: [[0, "Male"], [1, "Female"]] },
  { key: "htLanguage", label: "Handler language", tab: "OT", kind: "pick", options: [[0, "None"], ...LANGUAGES] },
];

function hash(file: Uint8Array) {
  const copy = file.slice();
  copy.fill(0, HASH, HASH + 16);
  return md5(copy);
}

export class SaveBDSP extends SwitchSave {
  readonly gen = 8;
  readonly data = D;
  readonly boxNameLen = 16;
  readonly maxMoney = 999_999;
  readonly features: ReadonlySet<Feature> = new Set<Feature>(["ribbons", "item", "friendship", "pokerus", "pid", "ec", "sid",
    "trainerGender", "met", "metDate", "eggMet", "relearn", "egg", "fateful", "nicknamed", "statNature", "otGender",
    "language", "origin", "ball", "markings"]);
  override readonly monExt = "pb8";
  override extraFields = EXTRA;
  readonly game: string;
  readonly version: number;
  readonly revision: string;

  private file: Uint8Array;
  private language: number;
  private loaded: { name: string; gender: number; party: Mon[]; boxes: (Mon | null)[][]; boxNames: string[]; pockets: string[] };

  constructor(file: Uint8Array) {
    super();
    if (!isBDSP(file)) throw new Error("Not a Brilliant Diamond / Shining Pearl save");
    const d = this.file = file.slice();

    this.checks.push({ name: "MD5", ok: hash(d).every((b, i) => b === d[HASH + i]) });
    this.revision = REVISIONS[u32le(d, 0)].label;
    this.version = d[STATUS + 0x2b] === 1 ? 49 : 48;
    this.game = this.version === 49 ? "Shining Pearl" : "Brilliant Diamond";
    this.language = u32le(d, CONFIG + 4);
    this.trainer = {
      name: readStr(d, STATUS),
      tid: u16le(d, STATUS + 0x1c),
      sid: u16le(d, STATUS + 0x1e),
      money: u32le(d, STATUS + 0x20),
      gender: d[STATUS + 0x24] === 1 ? 0 : 1,
      coins: 0,
      hours: u16le(d, PLAYTIME),
      minutes: d[PLAYTIME + 2],
      seconds: d[PLAYTIME + 3],
    };

    const count = Math.min(6, d[PARTY_OFS + 6 * SIZE]);
    for (let i = 0; i < count; i++) {
      const m = decode8b(d.subarray(PARTY_OFS + i * SIZE, PARTY_OFS + (i + 1) * SIZE), true);
      if (m) this.party.push(m);
    }

    this.currentBox = clamp(d[CURRENT_BOX], 0, BOX_COUNT - 1);
    for (let b = 0; b < BOX_COUNT; b++) {
      const box: Box = { name: readStr(d, LAYOUT + b * BOX_NAME, BOX_NAME / 2) || `Box ${b + 1}`, slots: [] };
      for (let i = 0; i < PER_BOX; i++) {
        const o = BOXES + (b * PER_BOX + i) * SIZE;
        box.slots.push(decode8b(d.subarray(o, o + SIZE), false));
      }
      this.boxes.push(box);
    }

    for (const p of POCKETS) {
      const held = p.items.map((item) => ({ item, qty: u32le(d, ITEMS + item * ITEM), order: u16le(d, ITEMS + item * ITEM + 12) }))
        .filter((s) => s.order !== 0 && s.qty > 0 && s.qty < 0x80000000)
        .sort((a, b) => a.order - b.order);
      const pocket: Pocket = { name: p.name, maxQty: p.maxQty, items: p.items, slots: [] };
      for (let i = 0; i < p.items.length; i++) pocket.slots.push(held[i] ? { item: held[i].item, qty: held[i].qty } : { item: 0, qty: 0 });
      this.pockets.push(pocket);
    }

    const location = (id: number): Option => [id, D.locations.get(id) ?? `#${id}`];
    this.lists = {
      balls: BALLS.map((name, i): Option => [i + 1, `${name} Ball`]),
      games: GAMES,
      languages: LANGUAGES,
      locations: [...range(0, 626), ...range(648, 657), ...range(30001, 30022), ...range(40001, 40086), ...range(60001, 60010),
        NO_LOCATION].map(location),
    };

    this.loaded = {
      name: this.trainer.name,
      gender: this.trainer.gender,
      party: [...this.party],
      boxes: this.boxes.map((b) => [...b.slots]),
      boxNames: this.boxes.map((b) => b.name),
      pockets: this.pockets.map((p) => JSON.stringify(p.slots)),
    };
  }

  export(): Uint8Array {
    const out = this.file.slice();
    const t = this.trainer;
    const L = this.loaded;

    if (t.name !== L.name) writeStr(out, STATUS, 13, t.name, 12, true);
    w16le(out, STATUS + 0x1c, t.tid);
    w16le(out, STATUS + 0x1e, t.sid);
    w32le(out, STATUS + 0x20, t.money);
    if (t.gender !== L.gender) out[STATUS + 0x24] = t.gender === 0 ? 1 : 0;
    w16le(out, PLAYTIME, t.hours);
    out[PLAYTIME + 2] = t.minutes;
    out[PLAYTIME + 3] = t.seconds;

    const partySame = this.party.length === L.party.length && this.party.every((m, i) => m === L.party[i] && !m.dirty);
    if (!partySame) {
      out[PARTY_OFS + 6 * SIZE] = this.party.length;
      for (let i = 0; i < 6; i++) {
        const m = this.party[i] ?? null;
        const was = L.party[i] ?? null;
        if (m === was && !m?.dirty) continue;
        out.set(m ? pack8b(m, true) : EMPTY, PARTY_OFS + i * SIZE);
      }
    }

    out[CURRENT_BOX] = this.currentBox;
    let lastUsed = -1;
    this.boxes.forEach((box, b) => {
      if (box.name !== L.boxNames[b]) writeStr(out, LAYOUT + b * BOX_NAME, BOX_NAME / 2, box.name, this.boxNameLen, true);
      box.slots.forEach((m, i) => {
        if (m === L.boxes[b][i] && !m?.dirty) return;
        out.set(m ? pack8b(m, false) : EMPTY, BOXES + (b * PER_BOX + i) * SIZE);
        if (m) lastUsed = b;
      });
    });
    if (lastUsed >= out[UNLOCKED]) out[UNLOCKED] = lastUsed + 1;

    this.pockets.forEach((pocket, p) => {
      if (JSON.stringify(pocket.slots) === L.pockets[p]) return;
      const legal = POCKETS[p].items;
      const order = new Map<number, number>();
      for (const s of pocket.slots) if (s.item && s.qty && legal.includes(s.item) && !order.has(s.item)) order.set(s.item, s.qty);
      const position = [...order.keys()];
      for (const item of legal) {
        const o = ITEMS + item * ITEM;
        const qty = order.get(item);
        if (qty === undefined) {
          out.fill(0, o, o + ITEM);
          continue;
        }
        if (u16le(this.file, o + 12) === 0) out.fill(0, o, o + ITEM);
        w32le(out, o, qty);
        w16le(out, o + 12, position.indexOf(item) + 1);
      }
    });

    out.set(hash(out), HASH);
    return out;
  }

  private raw: Uint8Array | null = null;

  override rawBlocks(): RawBlock[] {
    const work = (this.raw ??= this.file.slice());
    return [{ id: "save", label: "Save data", kind: "MD5", data: work.subarray(0, HASH) }];
  }

  override packRaw() {
    const out = (this.raw ?? this.file).slice();
    out.set(hash(out), HASH);
    return out;
  }

  override get ownGame() {
    return this.version;
  }

  blank(): Mon {
    const m = newMon();
    const t = this.trainer;
    const mine = this.party.find((p) => !p.bad && p.tid === t.tid && p.sid === t.sid);
    m.species = 387;
    m.otName = t.name;
    m.tid = t.tid;
    m.sid = t.sid;
    m.otGender = t.gender;
    m.language = this.language || 2;
    m.nickname = this.defaultName(m.species, m.language);
    m.originGame = this.version;
    m.level = 5;
    m.metLevel = 5;
    m.exp = expForLevel(D, m.species, 5);
    m.metLocation = mine?.metLocation ?? 446;
    m.eggLocation = NO_LOCATION;
    m.metDate = today();
    m.ec = rand32();
    m.pid = rand32();
    m.nature = rand32() % 25;
    m.statNature = m.nature;
    const iv = rand32();
    m.ivs = m.ivs.map((_, i) => (iv >>> (i * 5)) & 31);
    for (const key of [...HT_KEYS, ...CONTEST_KEYS, "handler", "htGender", "htLanguage"]) m.x[key] = 0;
    m.x.height = rand32() & 0xff;
    m.x.weight = rand32() & 0xff;
    m.xs.htName = "";
    m.abilityNum = 1;
    this.fixup(m);
    this.setMove(m, 0, 33);
    if (this.isShiny(m)) this.setShiny(m, false);
    placeEncounter(this, m, true);
    return m;
  }

  stats = stats8b;

  override setNature(m: Mon, nature: number) {
    if (m.statNature === m.nature) m.statNature = nature;
    m.nature = nature;
    m.dirty = true;
  }

  override exportMon(m: Mon) {
    return decrypt8b(pack8b(m, false));
  }

  override importMon(bytes: Uint8Array) {
    if (bytes.length !== SIZE && bytes.length !== STORED) return null;
    for (const plain of [bytes, decrypt8b(bytes)]) {
      if (!valid8b(plain)) continue;
      const full = new Uint8Array(SIZE);
      full.set(plain);
      const m = decode8b(encrypt8b(full), false);
      if (m && !m.bad) {
        m.dirty = true;
        return m;
      }
    }
    return null;
  }
}

export function open(file: Uint8Array): SaveFile {
  return new SaveBDSP(file);
}

export { isBDSP };
