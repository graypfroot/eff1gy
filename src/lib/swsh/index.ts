import raw from "../../data/swsh.json";
import { u16le, u32le, w16le, w32le } from "../bytes";
import { loadData, type RawData } from "../data";
import type { Pocket, SaveFile } from "../model";
import { ids } from "../scblock/items";
import { PK8 } from "../scblock/pkm";
import { SCSave, type SCConfig } from "../scblock/save";

const D = loadData(8, raw as unknown as RawData);

const K = {
  box: 0x0d66012c,
  party: 0x2985fe5d,
  boxNames: 0x19722c89,
  currentBox: 0x017c3cbb,
  status: 0xf25c070e,
  items: 0x1177c2c4,
  misc: 0x1b882b09,
  playTime: 0x8cbbfd90,
};

const CONFIG: SCConfig = {
  gen: 8,
  data: D,
  pk: PK8,
  keys: K,
  boxSlot: PK8.party,
  partySlot: PK8.party,
  boxStats: true,
  countByte: true,
  status: { id: 0xa0, game: 0xa4, gender: 0xa5, language: 0xa7, name: 0xb0 },
  names: { 44: "Sword", 45: "Shield" },
  fallbackName: "Sword / Shield",
  version: 44,
  maxMoney: 9_999_999,
  maxBall: 26,
  maxGame: 45,
  features: ["ribbons", "item", "friendship", "pokerus", "pid", "ec", "sid", "trainerGender", "met", "metDate", "eggMet",
    "relearn", "egg", "fateful", "nicknamed", "statNature", "otGender", "language", "origin", "ball", "markings"],
  metLocation: 12,
};

const POUCHES: [name: string, ofs: number, slots: number, maxQty: number, items: string][] = [
  ["Medicine", 0x0000, 60, 999, "17-43,54,134,504,591,708-709,852,903,1579"],
  ["Poké Balls", 0x00f0, 30, 999, "1-16,492-500,576,851"],
  ["Battle Items", 0x0168, 20, 999, "55-63,1580"],
  ["Berries", 0x01b8, 80, 999, "149-163,169-174,184-212,686-688"],
  ["Other Items", 0x02f8, 550, 999, "45-53,76-77,79-85,107-110,112,116-119,135-136,213-215,217-225,228-255,257-259," +
    "265-326,485-491,537-547,564-570,639-640,644-650,846,849,879-884,904-920,1103-1104,1109-1129,1231-1254," +
    "1279-1578,1581-1582,1588,1592,1604,1606"],
  ["TMs & TRs", 0x0b90, 210, 999, "328-419,618-620,690-693,1130-1230"],
  ["Treasures", 0x0ed8, 100, 999, "86-92,94,106,571,580-583,795-796,1105-1108"],
  ["Ingredients", 0x1068, 100, 999, "1084-1099,1256-1264"],
  ["Key Items", 0x11f8, 64, 1, "78,628-629,631-632,638,703,847,943-946,1074-1077,1080-1081,1100,1255,1266-1267," +
    "1269-1271,1278,1583-1587,1589-1591,1593-1603,1605,1607"],
];

const ITEM_MASK = 0x7ff;
const QTY_MASK = 0x3ff;
const KEEP = ~(ITEM_MASK | (QTY_MASK << 15)) >>> 0;

export class SaveSwSh extends SCSave {
  private readonly loadedGame: { money: number; hours: number; minutes: number; seconds: number };

  constructor(file: Uint8Array) {
    super(file, CONFIG);
    const t = this.trainer;
    t.money = u32le(this.blk(K.misc).data, 4);
    const time = this.blk(K.playTime).data;
    t.hours = u16le(time, 0);
    t.minutes = time[2];
    t.seconds = time[3];
    this.loadedGame = { money: t.money, hours: t.hours, minutes: t.minutes, seconds: t.seconds };

    const bag = this.blk(K.items).data;
    for (const [name, ofs, n, maxQty, list] of POUCHES) {
      const pocket: Pocket = { name, maxQty, items: ids(list), slots: [] };
      for (let i = 0; i < n && ofs + i * 4 + 4 <= bag.length; i++) {
        const v = u32le(bag, ofs + i * 4);
        const item = v & ITEM_MASK;
        pocket.slots.push({ item, qty: item ? (v >>> 15) & QTY_MASK : 0 });
      }
      this.pockets.push(pocket);
    }
    this.snapshot();
  }

  protected writeGame() {
    const t = this.trainer;
    const was = this.loadedGame;
    if (t.money !== was.money) w32le(this.blk(K.misc).data, 4, Math.min(t.money, this.maxMoney));
    const time = this.blk(K.playTime).data;
    if (t.hours !== was.hours) w16le(time, 0, t.hours);
    if (t.minutes !== was.minutes) time[2] = t.minutes;
    if (t.seconds !== was.seconds) time[3] = t.seconds;

    const bag = this.blk(K.items).data;
    this.pockets.forEach((pocket, p) => {
      if (!this.pocketChanged(p)) return;
      const ofs = POUCHES[p][1];
      const flags = new Map<number, number>();
      pocket.slots.forEach((_, i) => {
        const v = u32le(bag, ofs + i * 4);
        if ((v & ITEM_MASK) && !flags.has(v & ITEM_MASK)) flags.set(v & ITEM_MASK, v & KEEP);
      });
      const filled = pocket.slots.filter((s) => s.item && s.qty);
      pocket.slots.forEach((_, i) => {
        const s = filled[i];
        const v = s ? ((flags.get(s.item) ?? 0) | (s.item & ITEM_MASK) | ((Math.min(s.qty, QTY_MASK) & QTY_MASK) << 15)) >>> 0 : 0;
        w32le(bag, ofs + i * 4, v);
      });
    });
  }
}

export function open(file: Uint8Array): SaveFile {
  return new SaveSwSh(file);
}
