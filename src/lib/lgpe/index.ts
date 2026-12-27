import { rand32, u16le, u32le, w16le, w32le } from "../bytes";
import { expForLevel } from "../data";
import {
  newMon, PARTY, type Box, type Feature, type FieldSpec, type Loc, type Mon, type Option, type Pocket, type SaveFile,
} from "../model";
import { BLOCK_INFO, isLGPE } from "./detect";
import { AV_KEYS, D, decode7b, decrypt7b, encrypt7b, pack7b, SIZE, stats7b, valid7b } from "./pb7";
import { HT_KEYS, LANGUAGES, readStr, statLabel, SwitchSave, today, writeStr } from "./shared";
import type { RawBlock } from "../model";

const BLOCKS: [ofs: number, len: number][] = [
  [0x00000, 0x00d90], [0x00e00, 0x00200], [0x01000, 0x00168], [0x01200, 0x01800], [0x02a00, 0x020e8],
  [0x04c00, 0x00930], [0x05600, 0x00004], [0x05800, 0x00130], [0x05a00, 0x00012], [0x05c00, 0x3f7a0],
  [0x45400, 0x00008], [0x45600, 0x00e90], [0x46600, 0x010a4], [0x47800, 0x000f0], [0x47a00, 0x06010],
  [0x4dc00, 0x00200], [0x4de00, 0x00098], [0x4e000, 0x00068], [0x4e200, 0x69780], [0xb7a00, 0x000b0],
  [0xb7c00, 0x00940],
];
const ITEMS = BLOCKS[0][0];
const STATUS = BLOCKS[2][0];
const MISC = BLOCKS[5][0];
const POINTERS = BLOCKS[8][0];
const STORAGE = BLOCKS[9][0];
const PLAYTIME = BLOCKS[10][0];

const SLOTS = 1000;
const PER_BOX = 30;
const NO_SLOT = 1001;

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const POCKETS: { name: string; ofs: number; count: number; maxQty: number; items: number[] }[] = [
  { name: "Medicine", ofs: 0x000, count: 60, maxQty: 999, items: [...range(17, 32), ...range(38, 41), 709, 903] },
  { name: "TMs", ofs: 0x0f0, count: 108, maxQty: 1, items: range(328, 387) },
  { name: "Candy", ofs: 0x2a0, count: 200, maxQty: 999, items: [50, ...range(960, 1057)] },
  { name: "Power-Ups", ofs: 0x5c0, count: 150, maxQty: 999, items: [51, 53, ...range(81, 85), 849] },
  { name: "Catching", ofs: 0x818, count: 50, maxQty: 999, items: [...range(1, 4), 12, 164, 166, 168, ...range(861, 866)] },
  { name: "Battle", ofs: 0x8e0, count: 150, maxQty: 999,
    items: [...range(55, 62), 656, ...range(659, 663), 671, 672, 675, 676, 678, 679, 760, 762, 770, 773] },
  { name: "Items", ofs: 0xb38, count: 150, maxQty: 999,
    items: [...range(76, 79), ...range(86, 93), 101, 102, 103, 113, 115, ...range(121, 128), 442, 571, 632, 651, 795, 796,
      ...range(872, 878), ...range(885, 896), 900, 901, 902] },
];

const CRC = (() => {
  const t = new Uint16Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1;
    t[i] = c;
  }
  return t;
})();

export function crc16(d: Uint8Array) {
  let c = 0;
  for (let i = 0; i < d.length; i++) c = CRC[(d[i] ^ c) & 0xff] ^ (c >>> 8);
  return c;
}

const checksumOfs = (id: number) => BLOCK_INFO + 0x14 + id * 8 + 6;

const EMPTY = encrypt7b(new Uint8Array(SIZE));

const isPartner = (m: Mon) => !m.bad && ((m.species === 25 && m.form === 8) || (m.species === 133 && m.form === 1));

const present = (m: Mon | null): m is Mon => m !== null;

const EXTRA: FieldSpec[] = [
  ...AV_KEYS.map((key, i): FieldSpec => ({ key, label: "{stat} AV", vars: { stat: statLabel(i) }, tab: "Stats", kind: "num", max: 200 })),
  ...HT_KEYS.map((key, i): FieldSpec => ({ key, label: "{stat} hyper trained", vars: { stat: statLabel(i) }, tab: "Stats", kind: "bool" })),
  { key: "height", label: "Height", tab: "Main", kind: "num", max: 255 },
  { key: "weight", label: "Weight", tab: "Main", kind: "num", max: 255 },
  { key: "favorite", label: "Favorite", tab: "Main", kind: "bool" },
  { key: "handler", label: "Current handler", tab: "OT", kind: "pick", options: [[0, "Original Trainer"], [1, "Latest handler"]] },
  { key: "htName", label: "Handler name", tab: "OT", kind: "text", maxLen: 12 },
  { key: "htGender", label: "Handler gender", tab: "OT", kind: "pick", options: [[0, "Male"], [1, "Female"]] },
];

export class SaveLGPE extends SwitchSave {
  readonly gen = 7;
  readonly data = D;
  readonly boxNameLen = 0;
  readonly maxMoney = 9_999_999;
  readonly features: ReadonlySet<Feature> = new Set<Feature>(["friendship", "pid", "ec", "sid", "trainerGender", "met",
    "metDate", "relearn", "fateful", "nicknamed", "otGender", "language", "origin", "ball", "markings"]);
  override readonly monExt = "pb7";
  override extraFields = EXTRA;
  readonly game: string;
  readonly version: number;

  private file: Uint8Array;
  private language: number;
  private loaded: { name: string; gender: number; flat: (Mon | null)[]; party: Mon[]; rest: Mon[]; pointers: number[]; pockets: string[] };
  private home = new Map<Mon, number>();
  private partner: Mon | null;

  constructor(file: Uint8Array) {
    super();
    if (!isLGPE(file)) throw new Error("Not a Let's Go save");
    const d = this.file = file.slice();

    BLOCKS.forEach(([ofs, len], id) => {
      this.checks.push({ name: `Block ${id}`, ok: crc16(d.subarray(ofs, ofs + len)) === u16le(d, checksumOfs(id)) });
    });

    this.version = d[STATUS + 4];
    this.game = this.version === 43 ? "Let's Go, Eevee!" : "Let's Go, Pikachu!";
    this.language = d[STATUS + 0x35];
    this.trainer = {
      name: readStr(d, STATUS + 0x38),
      tid: u16le(d, STATUS),
      sid: u16le(d, STATUS + 2),
      gender: d[STATUS + 5],
      money: u32le(d, MISC + 4),
      coins: 0,
      hours: u16le(d, PLAYTIME),
      minutes: d[PLAYTIME + 2],
      seconds: d[PLAYTIME + 3],
    };

    const flat: (Mon | null)[] = [];
    for (let i = 0; i < SLOTS; i++) {
      const m = decode7b(d.subarray(STORAGE + i * SIZE, STORAGE + (i + 1) * SIZE), false);
      if (m) this.home.set(m, i);
      flat.push(m);
    }
    const pointers = Array.from({ length: 7 }, (_, i) => u16le(d, POINTERS + i * 2));
    for (let i = 0; i < 6; i++) {
      const m = pointers[i] < SLOTS ? flat[pointers[i]] : null;
      if (!m || this.party.includes(m)) continue;
      m.rawParty = true;
      this.party.push(m);
    }
    this.partner = pointers[6] < SLOTS ? flat[pointers[6]] : null;
    const rest = flat.filter((m): m is Mon => m !== null && !this.party.includes(m));
    for (let b = 0; b * PER_BOX < SLOTS; b++) {
      const box: Box = { name: `Box ${b + 1}`, slots: [] };
      for (let i = b * PER_BOX; i < Math.min(SLOTS, (b + 1) * PER_BOX); i++) box.slots.push(rest[i] ?? null);
      this.boxes.push(box);
    }

    for (const p of POCKETS) {
      const pocket: Pocket = { name: p.name, maxQty: p.maxQty, items: p.items, slots: [] };
      for (let i = 0; i < p.count; i++) {
        const v = u32le(d, ITEMS + p.ofs + i * 4);
        const item = v & 0x7ff;
        pocket.slots.push({ item, qty: item ? (v >>> 15) & 0x3ff : 0 });
      }
      this.pockets.push(pocket);
    }

    const location = (id: number): Option => [id, D.locations.get(id) ?? `#${id}`];
    this.lists = {
      balls: [[1, "Master Ball"], [2, "Ultra Ball"], [3, "Great Ball"], [4, "Poké Ball"], [12, "Premier Ball"], [16, "Cherish Ball"]],
      games: [[42, "Let's Go, Pikachu!"], [43, "Let's Go, Eevee!"], [34, "Pokémon GO"]],
      languages: LANGUAGES,
      locations: [[0, "None"], ...[...range(2, 53), ...range(30001, 30017), ...range(40001, 40077), ...range(60001, 60004)].map(location)],
    };

    this.loaded = {
      name: this.trainer.name,
      gender: this.trainer.gender,
      flat,
      party: [...this.party],
      rest,
      pointers,
      pockets: this.pockets.map((p) => JSON.stringify(p.slots)),
    };
  }

  private stored() {
    return this.boxes.flatMap((b) => b.slots).filter(present);
  }

  private repack() {
    const mons = this.stored();
    let k = 0;
    for (const box of this.boxes) box.slots = box.slots.map(() => mons[k++] ?? null);
  }

  private moving = false;

  override set(loc: Loc, m: Mon | null) {
    const was = this.get(loc);
    if (was && was === this.partner && m !== was && !this.moving) {
      if (!m || m.species !== was.species || m.form !== was.form) return;
      this.partner = m;
    }
    if (m && !this.find(m) && !this.get(loc) && this.party.length + this.stored().length >= SLOTS) return;
    super.set(loc, m);
    if (loc.box !== PARTY) this.repack();
  }

  override keepsKind(m: Mon) {
    return m === this.partner;
  }

  override setSpecies(m: Mon, species: number) {
    if (m === this.partner && species !== m.species) return;
    super.setSpecies(m, species);
  }

  override sideState(prev?: unknown) {
    const was = prev as { partner: Mon | null } | undefined;
    return was?.partner === this.partner ? was : { partner: this.partner };
  }

  override setSideState(state: unknown) {
    const s = state as { partner: Mon | null } | null;
    if (s) this.partner = s.partner;
  }

  override canClear(loc: Loc) {
    const m = this.get(loc);
    return super.canClear(loc) && (this.moving || !m || m !== this.partner);
  }

  override move(from: Loc, to: Loc, copy = false) {
    this.moving = !copy;
    try {
      super.move(from, to, copy);
    } finally {
      this.moving = false;
    }
  }

  override sortBox(box: number) {
    const slots = this.boxes[box].slots;
    const mons = slots.filter(present)
      .sort((a, b) => Number(a.bad) - Number(b.bad) || a.species - b.species || a.form - b.form || b.level - a.level);
    this.boxes[box].slots = slots.map((_, i) => mons[i] ?? null);
  }

  override clearBox(box: number) {
    const keep = (m: Mon | null) => !!m && m === this.partner;
    const kept = this.boxes[box].slots.filter(keep).length;
    this.boxes[box].slots = this.boxes[box].slots.map((m) => (keep(m) ? m : null));
    this.repack();
    return kept;
  }

  private layout(): Mon[] {
    const rest = this.stored();
    const n = this.party.length + rest.length;
    const list: (Mon | null)[] = new Array(n).fill(null);
    const queue = [...rest];
    for (const m of this.party) {
      const at = this.home.get(m);
      if (at !== undefined && at < n && !list[at]) list[at] = m;
      else queue.push(m);
    }
    let q = 0;
    return list.map((m) => m ?? queue[q++]);
  }

  export(): Uint8Array {
    const out = this.file.slice();
    const t = this.trainer;
    const L = this.loaded;

    if (t.name !== L.name) writeStr(out, STATUS + 0x38, 13, t.name, 12, true);
    w16le(out, STATUS, t.tid);
    w16le(out, STATUS + 2, t.sid);
    if (t.gender !== L.gender) {
      out[STATUS + 5] = t.gender;
      out[STATUS + 0x108] = t.gender;
    }
    w32le(out, MISC + 4, t.money);
    w16le(out, PLAYTIME, t.hours);
    out[PLAYTIME + 2] = t.minutes;
    out[PLAYTIME + 3] = t.seconds;

    const rest = this.stored();
    const same = this.party.length === L.party.length && this.party.every((m, i) => m === L.party[i] && !m.dirty) &&
      rest.length === L.rest.length && rest.every((m, i) => m === L.rest[i] && !m.dirty);
    if (!same) {
      const list = this.layout();
      const index = new Map(list.map((m, i) => [m, i]));
      for (let i = 0; i < SLOTS; i++) {
        const m = list[i] ?? null;
        const inParty = m !== null && this.party.includes(m);
        if (m === L.flat[i] && !m?.dirty && !(inParty && !m?.rawParty)) continue;
        out.set(m ? pack7b(m, inParty) : EMPTY, STORAGE + i * SIZE);
      }
      for (let i = 0; i < 6; i++) {
        const m = this.party[i];
        w16le(out, POINTERS + i * 2, m ? index.get(m)! : L.pointers[i] >= SLOTS ? L.pointers[i] : NO_SLOT);
      }
      let partner = L.pointers[6] >= SLOTS ? L.pointers[6] : NO_SLOT;
      if (this.partner) partner = index.get(this.partner) ?? index.get(list.find(isPartner)!) ?? NO_SLOT;
      w16le(out, POINTERS + 12, partner);
      w16le(out, POINTERS + 14, list.length);
    }

    this.pockets.forEach((pocket, p) => {
      if (JSON.stringify(pocket.slots) === L.pockets[p]) return;
      const base = ITEMS + POCKETS[p].ofs;
      const filled = pocket.slots.filter((s) => s.item && s.qty);
      pocket.slots.forEach((_, i) => {
        const old = u32le(this.file, base + i * 4);
        const s = filled[i];
        const flags = s && (old & 0x7ff) === s.item ? old & 0xc0000000 : 0;
        w32le(out, base + i * 4, s ? ((s.item & 0x7fff) | ((s.qty & 0x7fff) << 15) | flags) >>> 0 : 0);
      });
    });

    return this.seal(out);
  }

  private seal(out: Uint8Array) {
    BLOCKS.forEach(([ofs, len], id) => w16le(out, checksumOfs(id), crc16(out.subarray(ofs, ofs + len))));
    return out;
  }

  private raw: Uint8Array | null = null;

  override rawBlocks(): RawBlock[] {
    const work = (this.raw ??= this.file.slice());
    const names: Record<number, string> = { 0: "Bag", 2: "Trainer", 5: "Misc", 8: "Party", 9: "Boxes", 10: "Play time" };
    return BLOCKS.map(([ofs, len], i) => ({ id: String(i), label: names[i] ?? `Block ${i}`, kind: `Block ${i}`, data: work.subarray(ofs, ofs + len) }));
  }

  override packRaw() {
    return this.seal((this.raw ?? this.file).slice());
  }

  override get ownGame() {
    return this.version === 43 ? 43 : 42;
  }

  blank(): Mon {
    const m = newMon();
    const t = this.trainer;
    const mine = this.party.find((p) => !p.bad && p.tid === t.tid && p.sid === t.sid);
    m.species = 1;
    m.otName = t.name;
    m.tid = t.tid;
    m.sid = t.sid;
    m.otGender = t.gender;
    m.language = this.language || 2;
    m.nickname = this.defaultName(1, m.language);
    m.originGame = this.ownGame;
    m.level = 5;
    m.metLevel = 5;
    m.exp = expForLevel(D, 1, 5);
    m.metLocation = mine?.metLocation ?? 2;
    m.metDate = today();
    m.ec = rand32();
    m.pid = rand32();
    m.nature = rand32() % 25;
    m.statNature = m.nature;
    const iv = rand32();
    m.ivs = m.ivs.map((_, i) => (iv >>> (i * 5)) & 31);
    for (const key of [...AV_KEYS, ...HT_KEYS, "favorite", "handler", "htGender"]) m.x[key] = 0;
    m.x.height = rand32() & 0xff;
    m.x.weight = rand32() & 0xff;
    m.xs.htName = "";
    m.abilityNum = 1;
    this.fixup(m);
    this.setMove(m, 0, 33);
    if (this.isShiny(m)) this.setShiny(m, false);
    return m;
  }

  stats = stats7b;

  override setNature(m: Mon, nature: number) {
    m.nature = nature;
    m.statNature = nature;
    m.dirty = true;
  }

  override fixup(m: Mon) {
    super.fixup(m);
    m.statNature = m.nature;
  }

  override exportMon(m: Mon) {
    return decrypt7b(pack7b(m, false));
  }

  override importMon(bytes: Uint8Array) {
    if (bytes.length !== SIZE && bytes.length !== 0xe8) return null;
    for (const plain of [bytes, decrypt7b(bytes)]) {
      if (!valid7b(plain)) continue;
      const full = new Uint8Array(SIZE);
      full.set(plain);
      const m = decode7b(encrypt7b(full), false);
      if (m && !m.bad) {
        m.dirty = true;
        return m;
      }
    }
    return null;
  }
}

export function open(file: Uint8Array): SaveFile {
  return new SaveLGPE(file);
}

export { isLGPE };
