import raw from "../../data/gen5.json";
import { clamp, same, u16le, u32le, w16le, w32le } from "../bytes";
import { loadData, type RawData } from "../data";
import { crc16ccitt } from "../hash";
import type { Box, SaveFile } from "../model";
import { BOX_SIZE, type DsFormat } from "../ds/pkm";
import { ids, SaveDS, type PocketDef } from "../ds/save";
import { TEXT5 } from "../ds/text";
import { kind5, type Kind5 } from "./detect";
import type { RawBlock } from "../model";

const D = loadData(5, raw as unknown as RawData, (d) => {
  if (!d.locations.has(30001)) d.locations.set(30001, "Poké Transfer");
  if (!d.locations.has(30015)) d.locations.set(30015, "Pokémon Dream Radar");
});

const FMT: DsFormat = {
  gen: 5,
  data: D,
  partySize: 220,
  text: TEXT5,
  forms: (raw as unknown as { forms: Record<string, string[]> }).forms,
};

const BOXES = 24;
const PER_BOX = 30;

interface Block {
  at: number;
  length: number;
}

function blocks(rest: number[]): Block[] {
  let at = 0;
  return [0x3e0, ...new Array<number>(BOXES).fill(PER_BOX * BOX_SIZE), ...rest].map((length) => {
    const block = { at, length };
    at = (at + length + 4 + 0xff) & ~0xff;
    return block;
  });
}

const LAYOUT_BLOCK = 0;
const BAG = 25;
const PARTY_BLOCK = 26;
const TRAINER = 27;
const MISC = 52;

interface Layout {
  game: string;
  blocks: Block[];
  keyItems: number[];
  origin: number;
  home: string;
}

const LAYOUT: Record<Kind5, Layout> = {
  BW: {
    game: "Black / White", origin: 21, home: "Nuvema Town",
    blocks: blocks([
      0x9c0, 0x534, 0x68, 0x9c, 0x1338, 0x7c4, 0xd54, 0x2c, 0x658, 0xa94, 0x1ac, 0x3ec, 0x5c, 0x1e0, 0xa8, 0x460,
      0x1400, 0x2a4, 0x2dc, 0x34c, 0x3ec, 0xf8, 0x2fc, 0x94, 0x35c, 0x1cc, 0x168, 0xec, 0x1b0, 0x1c, 0x4d4, 0x34,
      0x3c, 0x1ac, 0xb90, 0x9c, 0x850, 0x28, 0x284, 0x10, 0x5c, 0x16c, 0x40, 0xfc, 0x8c,
    ]),
    keyItems: ids(437, 442, 447, 450, 465, 466, 471, 504, 533, 574, 578, 579, 616, 617, 621, [623, 626]),
  },
  B2W2: {
    game: "Black 2 / White 2", origin: 23, home: "Aspertia City",
    blocks: blocks([
      0x9ec, 0x534, 0xb0, 0xa8, 0x1338, 0x7c4, 0xd54, 0x94, 0x658, 0xa94, 0x1ac, 0x3ec, 0x5c, 0x1e0, 0xa8, 0x460,
      0x1400, 0x2a4, 0xe0, 0x34c, 0x4e0, 0xf8, 0x2fc, 0x94, 0x35c, 0x1d4, 0x1e0, 0xf0, 0x1b4, 0x4dc, 0x34, 0x3c,
      0x1ac, 0xb90, 0xac, 0x850, 0x284, 0x10, 0xa8, 0x16c, 0x80, 0xfc, 0x16a8, 0x498, 0x60, 0xfc, 0x3e4, 0xf0, 0x94,
    ]),
    keyItems: ids(437, 442, 447, 450, 453, 458, 465, 466, 471, 504, 578, 616, 617, 621, [626, 638]),
  },
};

const ITEMS = ids([1, 16], [55, 112], [116, 119], [135, 148], [213, 327], [492, 500], [537, 564], [571, 573], [575, 577], [580, 590]);
const MACHINES = ids([328, 419], [618, 620], [420, 425]);
const MEDICINE = ids([17, 54], 134, 504, [565, 570], 591);
const BERRIES = ids([149, 212]);

const pockets = (keyItems: number[]): PocketDef[] => [
  { name: "Items", offset: 0x000, slots: 310, maxQty: 999, items: ITEMS },
  { name: "Key Items", offset: 0x4d8, slots: 83, maxQty: 1, items: keyItems },
  { name: "TMs & HMs", offset: 0x624, slots: 109, maxQty: 1, items: MACHINES },
  { name: "Medicine", offset: 0x7d8, slots: 48, maxQty: 999, items: MEDICINE },
  { name: "Berries", offset: 0x898, slots: BERRIES.length, maxQty: 999, items: BERRIES },
];

const VERSIONS: Record<number, string> = { 20: "White", 21: "Black", 22: "White 2", 23: "Black 2" };

function blockName(i: number, count: number) {
  if (i === count - 1) return "Checksum table";
  if (i >= 1 && i <= BOXES) return `Box ${i}`;
  return { [LAYOUT_BLOCK]: "Box names", [BAG]: "Bag", [PARTY_BLOCK]: "Party", [TRAINER]: "Trainer", [MISC]: "Money" }[i] ?? `Block ${i}`;
}

export class SaveGen5 extends SaveDS {
  readonly maxMoney = 9999999;
  readonly maxCoins = 0;
  readonly kind: Kind5;
  readonly game: string;

  private file: Uint8Array;
  private L: Layout;
  private pocketDefs: PocketDef[];

  constructor(file: Uint8Array) {
    super(FMT);
    const kind = kind5(file);
    if (!kind) throw new Error("Not a Generation 5 save");
    this.kind = kind;
    const L = (this.L = LAYOUT[kind]);
    const d = (this.file = file.slice());
    const B = L.blocks;

    const table = B[B.length - 1];
    this.checks = B.map((block, i) => {
      const crc = crc16ccitt(d.subarray(block.at, block.at + block.length));
      const ok = block === table
        ? crc === u16le(d, block.at + block.length + 0x0e)
        : crc === u16le(d, block.at + block.length + 2);
      return { name: blockName(i, B.length), ok };
    });

    const T = B[TRAINER].at;
    this.trainer = {
      name: TEXT5.read(d, T + 0x04, 16),
      tid: u16le(d, T + 0x14),
      sid: u16le(d, T + 0x16),
      gender: d[T + 0x21],
      hours: u16le(d, T + 0x24),
      minutes: d[T + 0x26],
      seconds: d[T + 0x27],
      money: u32le(d, B[MISC].at),
      coins: 0,
    };
    this.language = d[T + 0x1e] || 2;
    const version = d[T + 0x1f];
    this.origin = VERSIONS[version] ? version : L.origin;
    this.game = VERSIONS[version] ?? L.game;
    this.homeLocation = [...D.locations].find(([, name]) => name === L.home)?.[0] ?? 0;

    const P = B[PARTY_BLOCK].at;
    const count = Math.min(6, d[P + 4]);
    for (let i = 0; i < count; i++) {
      const ofs = P + 8 + i * FMT.partySize;
      const m = this.decode(d.subarray(ofs, ofs + FMT.partySize), true);
      if (m) this.party.push(m);
    }

    this.currentBox = clamp(d[B[LAYOUT_BLOCK].at], 0, BOXES - 1);
    for (let b = 0; b < BOXES; b++) {
      const box: Box = { name: TEXT5.read(d, this.boxName(b), 0x14), slots: [] };
      for (let i = 0; i < PER_BOX; i++) {
        const ofs = B[1 + b].at + i * BOX_SIZE;
        box.slots.push(this.decode(d.subarray(ofs, ofs + BOX_SIZE), false));
      }
      this.boxes.push(box);
    }

    this.pocketDefs = pockets(L.keyItems);
    this.readPockets(d, B[BAG].at, this.pocketDefs);
    this.initLists(25);
    this.snapshot();
  }

  private boxName(box: number) {
    return this.L.blocks[LAYOUT_BLOCK].at + 4 + box * 0x28;
  }

  export(): Uint8Array {
    const B = this.L.blocks;
    const out = this.file.slice();
    const t = this.trainer;

    const T = B[TRAINER].at;
    if (t.name !== this.loaded.name) this.writeName(out, T + 0x04, 16, t.name, this.otLen);
    w16le(out, T + 0x14, t.tid);
    w16le(out, T + 0x16, t.sid);
    out[T + 0x21] = t.gender;
    w16le(out, T + 0x24, t.hours);
    out[T + 0x26] = t.minutes;
    out[T + 0x27] = t.seconds;
    w32le(out, B[MISC].at, t.money);

    if (!this.partySame) {
      const P = B[PARTY_BLOCK].at;
      out[P + 4] = this.party.length;
      this.writeParty(out, P + 8);
    }
    this.writePockets(out, B[BAG].at, this.pocketDefs);

    out[B[LAYOUT_BLOCK].at] = this.currentBox;
    this.boxes.forEach((box, b) => {
      if (box.name !== this.loaded.boxNames[b]) this.writeName(out, this.boxName(b), 0x14, box.name, this.boxNameLen);
      box.slots.forEach((m, i) => {
        if (!this.slotSame(b, i)) this.writeSlot(out, B[1 + b].at + i * BOX_SIZE, m);
      });
    });

    return this.seal(out);
  }

  private seal(out: Uint8Array) {
    const B = this.L.blocks;
    const table = B[B.length - 1];
    const span = (d: Uint8Array, b: Block) => d.subarray(b.at, b.at + b.length);
    B.forEach((block, i) => {
      if (block === table || same(span(out, block), span(this.file, block))) return;
      const crc = crc16ccitt(span(out, block));
      w16le(out, block.at + block.length + 2, crc);
      w16le(out, table.at + i * 2, crc);
    });
    if (!same(span(out, table), span(this.file, table))) w16le(out, table.at + table.length + 0x0e, crc16ccitt(span(out, table)));
    return out;
  }

  private raw: Uint8Array | null = null;

  override rawBlocks(): RawBlock[] {
    const work = (this.raw ??= this.file.slice());
    return this.L.blocks.slice(0, -1).map((b, i) => ({ id: String(i), label: `Block ${i}`, kind: `Block ${i}`, data: work.subarray(b.at, b.at + b.length) }));
  }

  override packRaw() {
    return this.seal((this.raw ?? this.file).slice());
  }
}

export function open(file: Uint8Array): SaveFile {
  return new SaveGen5(file);
}

export function reseal5(file: Uint8Array): { file: Uint8Array; sums: number } | null {
  const intact = (kind: Kind5) => {
    const B = LAYOUT[kind].blocks;
    const table = B[B.length - 1];
    if (table.at + table.length + 0x10 > file.length) return 0;
    const blocks = B.filter((b) => b !== table);
    const good = blocks.filter((b) => crc16ccitt(file.subarray(b.at, b.at + b.length)) === u16le(file, b.at + b.length + 2)).length;
    return good * 2 >= blocks.length ? good : 0;
  };
  const kinds = (["BW", "B2W2"] as Kind5[]).filter((k) => intact(k)).sort((a, b) => intact(b) - intact(a));
  for (const kind of kinds) {
    const B = LAYOUT[kind].blocks;
    const table = B[B.length - 1];
    const out = file.slice();
    let sums = 0;
    B.forEach((block, i) => {
      if (block === table) return;
      const crc = crc16ccitt(out.subarray(block.at, block.at + block.length));
      if (crc !== u16le(out, block.at + block.length + 2)) sums++;
      w16le(out, block.at + block.length + 2, crc);
      w16le(out, table.at + i * 2, crc);
    });
    const crc = crc16ccitt(out.subarray(table.at, table.at + table.length));
    if (crc !== u16le(out, table.at + table.length + 0x0e)) sums++;
    w16le(out, table.at + table.length + 0x0e, crc);
    if (kind5(out) === kind) return { file: out, sums };
  }
  return null;
}
