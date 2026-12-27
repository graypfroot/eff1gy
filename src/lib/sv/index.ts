import raw from "../../data/sv.json";
import { u32le, w32le } from "../bytes";
import { loadData, type RawData } from "../data";
import type { SaveFile } from "../model";
import { ids, readIndexedBag, writeIndexedPocket, type IndexedPouch } from "../scblock/items";
import type { Closet } from "../scblock/clothes";
import { PK9 } from "../scblock/pkm";
import { SCSave, type SCConfig } from "../scblock/save";

const D = loadData(9, raw as unknown as RawData);

const K = {
  box: 0x0d66012c,
  party: 0x3aa1a9ad,
  boxNames: 0x19722c89,
  currentBox: 0x017c3cbb,
  status: 0xe3e89bd1,
  items: 0x21c9bd44,
  money: 0x4f35d0dd,
  playTime: 0xedaff794,
};

const CONFIG: SCConfig = {
  gen: 9,
  data: D,
  pk: PK9,
  keys: K,
  boxSlot: PK9.party,
  partySlot: PK9.party,
  boxStats: true,
  countByte: true,
  status: { id: 0x00, game: 0x04, gender: 0x05, language: 0x07, name: 0x10 },
  names: { 50: "Scarlet", 51: "Violet" },
  fallbackName: "Scarlet / Violet",
  version: 50,
  maxMoney: 9_999_999,
  maxBall: 37,
  maxGame: 51,
  features: ["ribbons", "item", "friendship", "pid", "ec", "sid", "trainerGender", "met", "metDate", "eggMet",
    "relearn", "egg", "fateful", "nicknamed", "statNature", "otGender", "language", "origin", "ball", "markings"],
  starter: 906,
  firstMove: 10,
  metLocation: 80,
};

const POUCHES: IndexedPouch[] = [
  { name: "Medicine", pouch: 0, maxQty: 999, items: ids("17-41,708-709") },
  { name: "Poké Balls", pouch: 1, maxQty: 999, items: ids("1-16,492-500,576,851,1785") },
  { name: "Battle Items", pouch: 2, maxQty: 999, items: ids("55-63") },
  { name: "Berries", pouch: 3, maxQty: 999, items: ids("149-163,169-174,184-212,686-688") },
  { name: "Other Items", pouch: 4, maxQty: 999, items: ids("45-53,80-85,107-112,135-136,213-214,217-225,228-253," +
    "265-273,275-313,321-327,485-491,537-547,564-570,639-640,644-645,648-650,795-796,846,849,853-856,879-884," +
    "1103-1104,1109-1128,1231-1251,1253-1254,1581-1582,1592,1606,1777-1779,1861-1886,2344-2345,2401-2404," +
    "2406-2408,2411-2416,2479,2482,2549") },
  { name: "TMs", pouch: 5, maxQty: 999, items: ids("328-419,618-620,690-693,1230,2160-2289") },
  { name: "Treasures", pouch: 6, maxQty: 999, items: ids("86-92,94,106,571,580-583,1842-1843") },
  { name: "Picnic", pouch: 7, maxQty: 999, items: ids("1888-1946,2311,2313-2327,2329-2342,2348-2400,2417-2437," +
    "2548,2551-2552") },
  { name: "Key Items", pouch: 8, maxQty: 1, items: ids("78,466,628-629,631-632,638,703,765,943-946,1267,1278," +
    "1587,1589-1591,1829-1836,1857-1858,2405,2409-2410,2480-2481,2483,2522-2547,2550,2553-2557") },
  { name: "Materials", pouch: 9, maxQty: 999, items: ids("1956-2099,2103-2123,2126-2137,2156-2159,2438-2478," +
    "2484-2521") },
];

const FLAG_OBTAINED = 4;

const KITAKAMI = 0x0623f549;
const BLUEBERRY = 0x0323f090;
const NARANJA = [2313, 2318, 2323, 2329, 2418];
const UVA = [2314, 2319, 2324, 2330, 2419];

const CLOTHES: Closet = [
  [0x0221a618, ids("4001-4185")],
  [0xcba20ed5, ids("1001-1164,1166-1223,1225-1228")],
  [0x581667b1, ids("2001-2151")],
  [0x5d6f8110, ids("3002-3141")],
  [0x860cd8fb, ids("5001-5504")],
  [0xd186222e, ids("6000-6122")],
  [0xed0ac675, ids("8000-8068")],
];

export class SaveSV extends SCSave {
  private readonly loadedGame: { money: number; hours: number; minutes: number; seconds: number };

  constructor(file: Uint8Array) {
    super(file, CONFIG);
    const t = this.trainer;
    t.money = u32le(this.blk(K.money).data, 0);
    const time = this.blk(K.playTime).data;
    t.hours = u32le(time, 0);
    t.minutes = u32le(time, 4);
    t.seconds = u32le(time, 8);
    this.loadedGame = { money: t.money, hours: t.hours, minutes: t.minutes, seconds: t.seconds };
    this.pockets = readIndexedBag(this.blk(K.items).data, POUCHES, (id) => this.lacks(id));
    this.snapshot();
  }

  override lacks(item: number) {
    if ((this.version === 51 ? NARANJA : UVA).includes(item)) return true;
    return item >= 2401 && !this.opt(item >= 2482 ? BLUEBERRY : KITAKAMI);
  }

  override hasClothes() {
    return true;
  }

  protected override closet() {
    return this.opt(KITAKAMI) ? CLOTHES : null;
  }

  protected writeGame() {
    const t = this.trainer;
    const was = this.loadedGame;
    if (t.money !== was.money) w32le(this.blk(K.money).data, 0, Math.min(t.money, this.maxMoney));
    const time = this.blk(K.playTime).data;
    if (t.hours !== was.hours) w32le(time, 0, t.hours);
    if (t.minutes !== was.minutes) w32le(time, 4, t.minutes);
    if (t.seconds !== was.seconds) w32le(time, 8, t.seconds);

    const bag = this.blk(K.items).data;
    this.pockets.forEach((pocket, p) => {
      if (!this.pocketChanged(p)) return;
      writeIndexedPocket(bag, pocket, (o, qty) => {
        w32le(bag, o + 8, (u32le(bag, o + 8) | FLAG_OBTAINED) >>> 0);
        if (qty > 0) w32le(bag, o, POUCHES[p].pouch);
      });
    });
  }
}

export function open(file: Uint8Array): SaveFile {
  return new SaveSV(file);
}
