import {
  arr, assortedBlocks, blankSlot, buildSave, fill, noise, obj, SHAPE, sortBlocks, utf16, val, type FBlock,
} from "./fixtures-scblock";

export const SWSH = {
  box: 0x0d66012c,
  party: 0x2985fe5d,
  boxNames: 0x19722c89,
  currentBox: 0x017c3cbb,
  status: 0xf25c070e,
  items: 0x1177c2c4,
  misc: 0x1b882b09,
  playTime: 0x8cbbfd90,
  slot: 0x158,
  shape: SHAPE.pk8,
};

export function swshBlocks(version = 44): FBlock[] {
  const empty = blankSlot(0x50, true);

  const box = new Uint8Array(32 * 30 * 0x158);
  fill(box, empty, 0x158, 32 * 30);

  const party = new Uint8Array(6 * 0x158 + 8);
  fill(party, empty, 0x158, 6);

  const status = noise(0x110, 77);
  status.fill(0, 0xa0, 0xd4);
  status[0xa0] = 0x39; status[0xa1] = 0x30;
  status[0xa2] = 0x31; status[0xa3] = 0xd4;
  status[0xa4] = version;
  status[0xa5] = 1;
  status[0xa7] = 2;
  status.set(utf16("Gloria", 0x1a), 0xb0);

  const names = new Uint8Array(32 * 0x22);
  for (let b = 0; b < 32; b++) names.set(utf16(`Box ${b + 1}`, 0x22), b * 0x22);

  const misc = noise(0x120, 5);
  misc.set([0xb8, 0x0b, 0, 0], 4);

  const time = new Uint8Array(8);
  time.set([12, 0, 34, 56]);

  const items = new Uint8Array(0x12f8);
  const slot = (o: number, item: number, qty: number, flags = 0) => {
    const v = (item | (qty << 15) | flags) >>> 0;
    items.set([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24], o);
  };
  slot(0x0000, 17, 5);
  slot(0x0004, 23, 2, 0x80000000);
  slot(0x00f0, 4, 10);
  slot(0x11f8, 78, 1);

  return sortBlocks([
    ...assortedBlocks(),
    obj(SWSH.box, box),
    obj(SWSH.party, party),
    obj(SWSH.status, status),
    arr(SWSH.boxNames, 8, names),
    val(SWSH.currentBox, 8, [3]),
    obj(SWSH.items, items),
    obj(SWSH.misc, misc),
    obj(SWSH.playTime, time),
  ]);
}

export const blankSwSh = (version = 44) => buildSave(swshBlocks(version));
