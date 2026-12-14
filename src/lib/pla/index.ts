import raw from "../../data/pla.json";
import { u16le, u32le, w16le, w32le } from "../bytes";
import { loadData, type RawData } from "../data";
import type { Pocket, SaveFile } from "../model";
import { ids } from "../scblock/items";
import { PA8 } from "../scblock/pkm";
import { SCSave, type SCConfig } from "../scblock/save";

const D = loadData(8, raw as unknown as RawData);

const K = {
  box: 0x47e1ceab,
  party: 0x2985fe5d,
  boxNames: 0x19722c89,
  currentBox: 0x017c3cbb,
  status: 0xf25c070e,
  money: 0x3279d927,
  playTime: 0xc4fa7c8c,
  satchelUpgrades: 0x75ce2cf6,
  itemRegular: 0x9fe2790a,
  itemKey: 0x59a4d0c3,
  itemStored: 0x8e434f0d,
  itemRecipe: 0xf5d9f4a5,
};

const CONFIG: SCConfig = {
  gen: 8,
  data: D,
  pk: PA8,
  keys: K,
  boxSlot: PA8.stored,
  partySlot: PA8.party,
  boxStats: false,
  countByte: true,
  status: { id: 0x10, game: 0x14, gender: 0x15, language: 0x17, name: 0x20 },
  names: { 47: "Legends: Arceus" },
  fallbackName: "Legends: Arceus",
  version: 47,
  maxMoney: 9_999_999,
  maxBall: 37,
  maxGame: 51,
  features: ["item", "friendship", "pid", "ec", "sid", "trainerGender", "met", "metDate", "eggMet",
    "relearn", "fateful", "nicknamed", "statNature", "otGender", "language", "origin", "ball", "markings"],
  metLocation: 0,
  starter: 399,
};

const GENERAL = "17,23-29,39,41,50,54,72-73,75,80-85,90-92,107-110,149-155,157-164,166,168,233,252,321-327,583,849," +
  "1125-1128,1231-1251,1611,1613-1621,1628,1630-1638,1651,1679,1681-1682,1684,1686-1696,1699-1713,1716-1717,1720," +
  "1724-1728,1732-1736,1738-1742,1746-1750,1754-1762,1764,1785";
const KEY_ITEMS = "111,298-313,441,455,466,632,638,644,1608-1610,1612,1622,1624-1627,1629,1639,1678,1721-1723,1737," +
  "1743-1745,1763,1765-1769,1771,1776-1780,1782,1786-1790,1792-1807,1828";
const RECIPES = "1640-1644,1646-1650,1652-1671,1673-1677,1729-1731,1751-1753,1783-1784";

const POUCHES: [name: string, key: number, slots: number, maxQty: number, items: string][] = [
  ["Satchel", K.itemRegular, 675, 999, GENERAL],
  ["Key Items", K.itemKey, 100, 1, KEY_ITEMS],
  ["Item Storage", K.itemStored, 180, 999, GENERAL],
  ["Recipes", K.itemRecipe, 70, 1, RECIPES],
];

export class SaveLA extends SCSave {
  private readonly loadedGame: { money: number; hours: number; minutes: number; seconds: number };

  constructor(file: Uint8Array) {
    super(file, CONFIG);
    const t = this.trainer;
    t.money = u32le(this.blk(K.money).data, 0);
    const time = this.blk(K.playTime).data;
    t.hours = u16le(time, 0);
    t.minutes = time[2];
    t.seconds = time[3];
    this.loadedGame = { money: t.money, hours: t.hours, minutes: t.minutes, seconds: t.seconds };

    const upgrades = this.opt(K.satchelUpgrades);
    const satchel = Math.min(675, 20 + (upgrades ? u32le(upgrades.data, 0) : 0));
    POUCHES.forEach(([name, key, max, maxQty, list], p) => {
      const data = this.blk(key).data;
      const n = Math.min(p === 0 ? satchel : max, data.length >> 2);
      const pocket: Pocket = { name, maxQty, items: ids(list), slots: [] };
      for (let i = 0; i < n; i++) {
        const item = u16le(data, i * 4);
        pocket.slots.push({ item, qty: item ? u16le(data, i * 4 + 2) : 0 });
      }
      this.pockets.push(pocket);
    });
    this.snapshot();
  }

  protected writeGame() {
    const t = this.trainer;
    const was = this.loadedGame;
    if (t.money !== was.money) w32le(this.blk(K.money).data, 0, Math.min(t.money, this.maxMoney));
    const time = this.blk(K.playTime).data;
    if (t.hours !== was.hours) w16le(time, 0, t.hours);
    if (t.minutes !== was.minutes) time[2] = t.minutes;
    if (t.seconds !== was.seconds) time[3] = t.seconds;

    this.pockets.forEach((pocket, p) => {
      if (!this.pocketChanged(p)) return;
      const data = this.blk(POUCHES[p][1]).data;
      const filled = pocket.slots.filter((s) => s.item && s.qty);
      pocket.slots.forEach((_, i) => {
        w16le(data, i * 4, filled[i]?.item ?? 0);
        w16le(data, i * 4 + 2, Math.min(filled[i]?.qty ?? 0, pocket.maxQty));
      });
    });
  }
}

export function open(file: Uint8Array): SaveFile {
  return new SaveLA(file);
}
