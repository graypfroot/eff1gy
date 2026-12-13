import {
  assortedBlocks, blankSlot, buildSave, fill, noise, obj, SHAPE, sortBlocks, utf16, val, type FBlock,
} from "./fixtures-scblock";

export const SV = {
  box: 0x0d66012c,
  party: 0x3aa1a9ad,
  boxNames: 0x19722c89,
  currentBox: 0x017c3cbb,
  status: 0xe3e89bd1,
  items: 0x21c9bd44,
  money: 0x4f35d0dd,
  playTime: 0xedaff794,
  slot: 0x158,
  shape: SHAPE.pk9,
};

const le32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24];

export function indexedBag(extra = 0) {
  const items = new Uint8Array(3000 * 0x10 + extra);
  for (let i = 0; i < 3000; i++) items.set(le32(0xffffffff), i * 0x10);
  const put = (id: number, pocket: number, qty: number, flags: number) =>
    items.set([...le32(pocket), ...le32(qty), ...le32(flags), ...le32(0x11223344)], id * 0x10);
  put(17, 0, 5, 4);
  put(4, 1, 10, 4 | 2);
  put(18, 0, 0, 4);
  return items;
}

export function svBlocks(version = 50): FBlock[] {
  const empty = blankSlot(0x50, true);
  const box = new Uint8Array(32 * 30 * 0x158);
  fill(box, empty, 0x158, 32 * 30);
  const party = new Uint8Array(6 * 0x158 + 8);
  fill(party, empty, 0x158, 6);

  const status = noise(0x68, 31);
  status.fill(0, 0, 0x2c);
  status.set([0x39, 0x30, 0x31, 0xd4, version, 1, 0, 2]);
  status.set(utf16("Juliana", 0x1a), 0x10);

  const names = new Uint8Array(32 * 0x22);

  return sortBlocks([
    ...assortedBlocks(),
    obj(SV.box, box),
    obj(SV.party, party),
    obj(SV.status, status),
    obj(SV.boxNames, names),
    val(SV.currentBox, 8, [3]),
    obj(SV.items, indexedBag()),
    val(SV.money, 10, le32(3000)),
    obj(SV.playTime, Uint8Array.from([...le32(12), ...le32(34), ...le32(56)])),
  ]);
}

export const blankSV = (version = 50) => buildSave(svBlocks(version));
