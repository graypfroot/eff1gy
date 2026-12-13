import {
  arr, assortedBlocks, blankSlot, buildSave, fill, noise, obj, SHAPE, sortBlocks, utf16, val, type FBlock,
} from "./fixtures-scblock";

export const PLA = {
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
  itemFavorite: 0x00ef4bae,
  shape: SHAPE.pa8,
};

const le32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24];

export function plaBlocks(): FBlock[] {
  const box = new Uint8Array(32 * 30 * 0x168);
  fill(box, blankSlot(0x58, false), 0x168, 32 * 30);
  const party = new Uint8Array(6 * 0x178 + 8);
  fill(party, blankSlot(0x58, true), 0x178, 6);

  const status = noise(0x80, 21);
  status.fill(0, 0x10, 0x3c);
  status.set([0x39, 0x30, 0x31, 0xd4, 47, 1, 0, 2], 0x10);
  status.set(utf16("Akari", 0x1a), 0x20);

  const names = new Uint8Array(32 * 0x22);
  for (let b = 0; b < 32; b++) names.set(utf16(`Box ${b + 1}`, 0x22), b * 0x22);

  const regular = new Uint8Array(675 * 4);
  regular.set([17, 0, 5, 0, 0x4b, 0x06, 10, 0]);
  const key = new Uint8Array(100 * 4);
  key.set([0x78, 0x02, 1, 0]);
  const stored = new Uint8Array(180 * 4);
  const recipe = new Uint8Array(70 * 4);

  return sortBlocks([
    ...assortedBlocks(),
    obj(PLA.box, box),
    obj(PLA.party, party),
    obj(PLA.status, status),
    arr(PLA.boxNames, 8, names),
    val(PLA.currentBox, 8, [3]),
    val(PLA.money, 10, le32(3000)),
    obj(PLA.playTime, Uint8Array.from([12, 0, 34, 56])),
    val(PLA.satchelUpgrades, 10, le32(4)),
    obj(PLA.itemRegular, regular),
    obj(PLA.itemKey, key),
    obj(PLA.itemStored, stored),
    obj(PLA.itemRecipe, recipe),
    obj(PLA.itemFavorite, noise(0x100, 8)),
  ]);
}

export const blankPLA = () => buildSave(plaBlocks());
