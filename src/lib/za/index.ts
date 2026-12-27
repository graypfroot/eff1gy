import raw from "../../data/za.json";
import { u32le, w32le } from "../bytes";
import { loadData, type RawData } from "../data";
import type { SaveFile } from "../model";
import { ids, NO_POUCH, readIndexedBag, writeIndexedPocket, type IndexedPouch } from "../scblock/items";
import { PA9 } from "../scblock/pkm";
import { SCSave, type SCConfig } from "../scblock/save";
import { CLOTHES } from "./clothes";

const D = loadData(9, raw as unknown as RawData);

const K = {
  box: 0x0d66012c,
  party: 0x3aa1a9ad,
  boxNames: 0x19722c89,
  currentBox: 0x017c3cbb,
  status: 0xe3e89bd1,
  items: 0x21c9bd44,
  money: 0x4f35d0dd,
  playedSeconds: 0xce3af8f2,
  revision: 0x0926555a,
};

const BOX_SLOT = PA9.party + 0x40;
const PARTY_SLOT = PA9.party + 0x88;
const SLOT_WRITTEN = PA9.party;
const PARTY_WRITTEN = PA9.party + 0x48;

const CONFIG: SCConfig = {
  gen: 9,
  data: D,
  pk: PA9,
  keys: K,
  boxSlot: BOX_SLOT,
  partySlot: PARTY_SLOT,
  boxStats: true,
  countByte: false,
  status: { id: 0x00, game: 0x04, gender: 0x05, language: 0x07, name: 0x10 },
  names: { 52: "Legends: Z-A" },
  fallbackName: "Legends: Z-A",
  version: 52,
  maxMoney: 9_999_999,
  maxBall: 37,
  maxGame: 52,
  features: ["ribbons", "item", "friendship", "pid", "ec", "sid", "trainerGender", "met", "metDate", "eggMet",
    "relearn", "fateful", "nicknamed", "statNature", "otGender", "language", "origin", "ball", "markings"],
  metLocation: 6,
  // bulbasaur is only ever a gift here, pidgey is out in vert district from the start
  starter: 16,
  languages: [[1, "JPN"], [2, "ENG"], [3, "FRE"], [4, "ITA"], [5, "GER"], [7, "SPA"], [8, "KOR"], [9, "CHS"],
    [10, "CHT"], [11, "SPA (Latin America)"]],
};

const POUCHES: IndexedPouch[] = [
  { name: "Medicine", pouch: 0, maxQty: 999, items: ids("17-33,708,2684") },
  { name: "Poké Balls", pouch: 1, maxQty: 999, items: ids("1-16,492-499,576,851") },
  { name: "Berries", pouch: 5, maxQty: 999, items: ids("149-153,155-158,169-174,184-200,686,2651-2683") },
  { name: "Other Items", pouch: 2, maxQty: 999, items: ids("45-50,52,80-85,103,107-109,116-119,214,217-218," +
    "221-222,230-234,236-253,258-259,266-268,270,275,289-294,296,324,534-535,537-538,540,564-570,639-640,646-647," +
    "710-711,795-796,849,1124-1128,1231-1251,1582,1592,1691,1861,2137,2344,2401,2558,2618-2619") },
  { name: "TMs", pouch: 6, maxQty: 1, items: ids("328-419,618-620,690-693,2160,2162-2221") },
  { name: "Mega Stones", pouch: 7, maxQty: 1, items: ids("656-685,752-764,767-770,2559-2587,2635-2650") },
  { name: "Treasures", pouch: 3, maxQty: 999, items: ids("86,88-89,92,571,581-582") },
  { name: "Key Items", pouch: 4, maxQty: 1, items: ids("632,700,765,847,1278,2588-2592,2595-2613,2620-2634") },
];

const HYPERSPACE = new Set(ids("5,116-119,258-259,499,534-535,576,851,1582,1592,1691,1861,2137,2344,2558,2651-2684"));

const FLAG_NOTIFY = 4;
const FLAGS_FRESH = 0b1101;

export class SaveZA extends SCSave {
  readonly revision: number;
  private readonly loadedGame: { money: number; hours: number; minutes: number; seconds: number };

  constructor(file: Uint8Array) {
    super(file, CONFIG);
    this.revision = u32le(this.opt(K.revision)?.data ?? new Uint8Array(8), 0);
    const t = this.trainer;
    t.money = u32le(this.blk(K.money).data, 0);
    const played = this.playedSeconds();
    t.hours = Math.floor(played / 3600);
    t.minutes = Math.floor((played % 3600) / 60);
    t.seconds = Math.floor(played % 60);
    this.loadedGame = { money: t.money, hours: t.hours, minutes: t.minutes, seconds: t.seconds };
    this.pockets = readIndexedBag(this.blk(K.items).data.subarray(0, 3000 * 0x10), POUCHES, (id) => this.lacks(id));
    this.snapshot();
  }

  private timeView() {
    const b = this.opt(K.playedSeconds);
    return b && b.data.length >= 8 ? new DataView(b.data.buffer, b.data.byteOffset, 8) : null;
  }

  private playedSeconds() {
    const v = this.timeView()?.getFloat64(0, true) ?? 0;
    return Number.isFinite(v) && v > 0 ? v : 0;
  }

  protected override sealBoxSlot(slot: Uint8Array) {
    if (this.revision !== 0) slot[SLOT_WRITTEN] = 1;
  }

  protected override sealPartySlot(slot: Uint8Array) {
    if (this.revision !== 0) slot[SLOT_WRITTEN] = 1;
    slot[PARTY_WRITTEN] = 1;
  }

  override lacks(item: number) {
    return !this.revision && HYPERSPACE.has(item);
  }

  override hasClothes() {
    return true;
  }

  protected override readonly ownedFlag = 0x10;

  protected override closet() {
    return this.revision ? CLOTHES : null;
  }

  protected writeGame() {
    const t = this.trainer;
    const was = this.loadedGame;
    if (t.money !== was.money) w32le(this.blk(K.money).data, 0, Math.min(t.money, this.maxMoney));
    if (t.hours !== was.hours || t.minutes !== was.minutes || t.seconds !== was.seconds) {
      const old = this.playedSeconds();
      this.timeView()?.setFloat64(0, t.hours * 3600 + t.minutes * 60 + t.seconds + (old - Math.floor(old)), true);
    }

    const bag = this.blk(K.items).data;
    this.pockets.forEach((pocket, p) => {
      if (!this.pocketChanged(p)) return;
      writeIndexedPocket(bag, pocket, (o, qty) => {
        const flags = u32le(bag, o + 8);
        if (qty > 0) {
          w32le(bag, o, POUCHES[p].pouch);
          w32le(bag, o + 8, (flags & ~FLAG_NOTIFY) >>> 0);
        } else if (u32le(bag, o) !== NO_POUCH) {
          w32le(bag, o + 8, (flags & ~FLAG_NOTIFY) >>> 0);
        } else {
          w32le(bag, o + 8, FLAGS_FRESH);
        }
      });
    });
  }
}

export function open(file: Uint8Array): SaveFile {
  return new SaveZA(file);
}
