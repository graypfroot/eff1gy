import raw from "../../data/gen4.json";
import { clamp, u16le, u32le, w16le, w32le } from "../bytes";
import { loadData, type RawData } from "../data";
import { crc16ccitt } from "../hash";
import type { Box, SaveFile } from "../model";
import { BOX_SIZE, type DsFormat } from "../ds/pkm";
import { ids, SaveDS, type PocketDef } from "../ds/save";
import { TEXT4 } from "../ds/text";
import { GENERAL_SIZE, kind4, PARTITION, type Kind4 } from "./detect";
import type { RawBlock } from "../model";

const D = loadData(4, raw as unknown as RawData, (d) => {
  if (!d.locations.has(0)) d.locations.set(0, "Mystery Zone");
});

export const FMT: DsFormat = {
  gen: 4,
  data: D,
  partySize: 236,
  text: TEXT4,
  forms: (raw as unknown as { forms: Record<string, string[]> }).forms,
};

const BOXES = 18;
const PER_BOX = 30;
const BOX_NAME_BYTES = 40;

interface Layout {
  game: string;
  general: number;
  storage: number;
  storageAt: number;
  footer: number;
  trainer: number;
  party: number;
  bag: number;
  pockets: PocketDef[];
  boxAt: (box: number) => number;
  currentBox: number;
  boxNames: number;
  boxFlags: number;
  balls: number;
  origin: number;
  home: number;
}

const MEDICINE = ids([17, 54]);
const BATTLE = ids([55, 67]);
const MAIL = ids([137, 148]);
const BERRIES = ids([149, 212]);
const MACHINES = ids([328, 427]);
const ITEMS_DP = ids([68, 111], [135, 136], [213, 327]);
const ITEMS_PT = ids([68, 112], [135, 136], [213, 327]);
const BALLS_DP = ids([1, 4], [6, 16]);
const BALLS_HGSS = [...BALLS_DP, ...ids([492, 500])];
const KEY_HGSS = ids([434, 435], 437, [444, 447], 450, 456, [464, 466], [468, 484], [501, 504], [532, 536]);

function pockets(kind: Kind4): PocketDef[] {
  const johto = kind === "HGSS";
  const shift = johto ? 4 : 0;
  return [
    { name: "Items", offset: 0x000, slots: 165, maxQty: 999, items: kind === "DP" ? ITEMS_DP : ITEMS_PT },
    { name: "Key Items", offset: 0x294, slots: 50, maxQty: 1, items: johto ? KEY_HGSS : ids([428, kind === "DP" ? 464 : 467]) },
    { name: "TMs & HMs", offset: 0x35c, slots: johto ? 101 : 100, maxQty: 99, items: MACHINES },
    { name: "Mail", offset: 0x4ec + shift, slots: 12, maxQty: 999, items: MAIL },
    { name: "Medicine", offset: 0x51c + shift, slots: 40, maxQty: 999, items: MEDICINE },
    { name: "Berries", offset: 0x5bc + shift, slots: 64, maxQty: 999, items: BERRIES },
    { name: "Balls", offset: 0x6bc + shift, slots: johto ? 24 : 15, maxQty: 999, items: johto ? BALLS_HGSS : BALLS_DP },
    { name: "Battle Items", offset: johto ? 0x720 : 0x6f8, slots: BATTLE.length, maxQty: 999, items: BATTLE },
  ];
}

const SINNOH = { boxAt: (box: number) => 4 + box * PER_BOX * BOX_SIZE, currentBox: 0, boxNames: 4 + BOXES * PER_BOX * BOX_SIZE, boxFlags: -1 };
const JOHTO = { boxAt: (box: number) => box * 0x1000, currentBox: 0x12000, boxNames: 0x12008, boxFlags: 0x12004 };

const LAYOUT: Record<Kind4, Layout> = {
  DP: {
    game: "Diamond / Pearl", general: GENERAL_SIZE.DP, storage: 0x121e0, storageAt: 0xc100, footer: 0x14,
    trainer: 0x64, party: 0x98, bag: 0x624, pockets: pockets("DP"), ...SINNOH, balls: 16, origin: 10, home: 1,
  },
  Pt: {
    game: "Platinum", general: GENERAL_SIZE.Pt, storage: 0x121e4, storageAt: 0xcf2c, footer: 0x14,
    trainer: 0x68, party: 0xa0, bag: 0x630, pockets: pockets("Pt"), ...SINNOH, balls: 16, origin: 12, home: 1,
  },
  HGSS: {
    game: "HeartGold / SoulSilver", general: GENERAL_SIZE.HGSS, storage: 0x12310, storageAt: 0xf700, footer: 0x10,
    trainer: 0x64, party: 0x98, bag: 0x644, pockets: pockets("HGSS"), ...JOHTO, balls: 24, origin: 7, home: 126,
  },
};

function newer(a: number, b: number) {
  if (a === 0xffffffff && b !== 0xfffffffe) return 1;
  if (b === 0xffffffff && a !== 0xfffffffe) return 0;
  return a > b ? 0 : a < b ? 1 : 2;
}

function activeCopy(file: Uint8Array, begin: number, length: number) {
  const a = begin + length - 0x14;
  const b = a + PARTITION;
  const major = newer(u32le(file, a), u32le(file, b));
  if (major !== 2) return major;
  return newer(u32le(file, a + 4), u32le(file, b + 4)) === 1 ? 1 : 0;
}

export class SaveGen4 extends SaveDS {
  readonly maxMoney = 999999;
  readonly maxCoins = 50000;
  readonly kind: Kind4;
  readonly game: string;

  private file: Uint8Array;
  private L: Layout;
  private generalAt: number;
  private storageAt: number;

  constructor(file: Uint8Array) {
    super(FMT);
    const kind = kind4(file);
    if (!kind) throw new Error("Not a Generation 4 save");
    this.kind = kind;
    const L = (this.L = LAYOUT[kind]);
    this.file = file.slice();
    this.generalAt = activeCopy(file, 0, L.general) * PARTITION;
    this.storageAt = activeCopy(file, L.storageAt, L.storage) * PARTITION + L.storageAt;
    const g = this.file.subarray(this.generalAt, this.generalAt + L.general);
    const st = this.file.subarray(this.storageAt, this.storageAt + L.storage);
    this.checks = [
      { name: "General block", ok: this.crc(g) === u16le(g, g.length - 2) },
      { name: "Storage block", ok: this.crc(st) === u16le(st, st.length - 2) },
    ];

    const T = L.trainer;
    this.trainer = {
      name: TEXT4.read(g, T, 16),
      tid: u16le(g, T + 0x10),
      sid: u16le(g, T + 0x12),
      money: u32le(g, T + 0x14),
      gender: g[T + 0x18],
      coins: u16le(g, T + 0x20),
      hours: u16le(g, T + 0x22),
      minutes: g[T + 0x24],
      seconds: g[T + 0x25],
    };
    this.language = g[T + 0x19] || 2;
    const version = g[T + 0x1c];
    this.origin = kind === "HGSS" && (version === 7 || version === 8) ? version : L.origin;
    this.game = kind === "HGSS" && version === 7 ? "HeartGold" : kind === "HGSS" && version === 8 ? "SoulSilver" : L.game;
    this.homeLocation = L.home;

    const count = Math.min(6, g[L.party - 4]);
    for (let i = 0; i < count; i++) {
      const m = this.decode(g.subarray(L.party + i * FMT.partySize, L.party + (i + 1) * FMT.partySize), true);
      if (m) this.party.push(m);
    }

    this.currentBox = clamp(st[L.currentBox], 0, BOXES - 1);
    for (let b = 0; b < BOXES; b++) {
      const box: Box = { name: TEXT4.read(st, L.boxNames + b * BOX_NAME_BYTES, BOX_NAME_BYTES), slots: [] };
      for (let i = 0; i < PER_BOX; i++) {
        const ofs = L.boxAt(b) + i * BOX_SIZE;
        box.slots.push(this.decode(st.subarray(ofs, ofs + BOX_SIZE), false));
      }
      this.boxes.push(box);
    }

    this.readPockets(g, L.bag, L.pockets);
    this.initLists(L.balls);
    this.snapshot();
  }

  private crc(block: Uint8Array) {
    return crc16ccitt(block.subarray(0, block.length - this.L.footer));
  }

  export(): Uint8Array {
    const L = this.L;
    const out = this.file.slice();
    const g = out.subarray(this.generalAt, this.generalAt + L.general);
    const st = out.subarray(this.storageAt, this.storageAt + L.storage);
    const t = this.trainer;
    const T = L.trainer;

    if (t.name !== this.loaded.name) this.writeName(g, T, 16, t.name, this.otLen);
    w16le(g, T + 0x10, t.tid);
    w16le(g, T + 0x12, t.sid);
    w32le(g, T + 0x14, t.money);
    g[T + 0x18] = t.gender;
    w16le(g, T + 0x20, t.coins);
    w16le(g, T + 0x22, t.hours);
    g[T + 0x24] = t.minutes;
    g[T + 0x25] = t.seconds;

    if (!this.partySame) {
      g[L.party - 4] = this.party.length;
      this.writeParty(g, L.party);
    }
    this.writePockets(g, L.bag, L.pockets);

    st[L.currentBox] = this.currentBox;
    let boxesChanged = false;
    this.boxes.forEach((box, b) => {
      if (box.name !== this.loaded.boxNames[b]) this.writeName(st, L.boxNames + b * BOX_NAME_BYTES, BOX_NAME_BYTES, box.name, this.boxNameLen);
      box.slots.forEach((m, i) => {
        if (this.slotSame(b, i)) return;
        this.writeSlot(st, L.boxAt(b) + i * BOX_SIZE, m);
        boxesChanged = true;
      });
    });
    if (boxesChanged && L.boxFlags >= 0) w32le(st, L.boxFlags, (1 << BOXES) - 1);

    return this.seal(out);
  }

  private seal(out: Uint8Array) {
    const L = this.L;
    const g = out.subarray(this.generalAt, this.generalAt + L.general);
    const st = out.subarray(this.storageAt, this.storageAt + L.storage);
    for (const block of [g, st]) w16le(block, block.length - 2, this.crc(block));
    return out;
  }

  private raw: Uint8Array | null = null;

  override rawBlocks(): RawBlock[] {
    const L = this.L;
    const work = (this.raw ??= this.file.slice());
    return [
      { id: "general", label: "General block", kind: "General", data: work.subarray(this.generalAt, this.generalAt + L.general - L.footer) },
      { id: "storage", label: "Storage block", kind: "Storage", data: work.subarray(this.storageAt, this.storageAt + L.storage - L.footer) },
    ];
  }

  override packRaw() {
    return this.seal((this.raw ?? this.file).slice());
  }
}

export function open(file: Uint8Array): SaveFile {
  return new SaveGen4(file);
}

export function repair4(file: Uint8Array): { file: Uint8Array; fixed: string[] } | null {
  const kind = kind4(file);
  if (!kind) return null;
  const L = LAYOUT[kind];
  const out = file.slice();
  const fixed: string[] = [];
  for (const [begin, length, name] of [[0, L.general, "General block"], [L.storageAt, L.storage, "Storage block"]] as const) {
    if (begin + PARTITION + length > out.length) continue;
    const ok = (at: number) => crc16ccitt(out.subarray(at, at + length - L.footer)) === u16le(out, at + length - 2);
    const active = activeCopy(out, begin, length);
    const cur = begin + active * PARTITION;
    const other = begin + (1 - active) * PARTITION;
    if (!ok(cur) && ok(other)) {
      out.copyWithin(cur, other, other + length);
      fixed.push(name);
    }
  }
  return fixed.length ? { file: out, fixed } : null;
}
