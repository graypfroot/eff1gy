import {
  assortedBlocks, blankSlot, buildSave, noise, obj, SHAPE, sortBlocks, utf16, val, type FBlock,
} from "./fixtures-scblock";
import { indexedBag } from "./fixtures-sv";

export const ZA = {
  box: 0x0d66012c,
  party: 0x3aa1a9ad,
  boxNames: 0x19722c89,
  currentBox: 0x017c3cbb,
  status: 0xe3e89bd1,
  items: 0x21c9bd44,
  money: 0x4f35d0dd,
  playedSeconds: 0xce3af8f2,
  revision: 0x0926555a,
  pokedex: 0x2d87be5c,
  boxSlot: 0x198,
  partySlot: 0x1e0,
  shape: SHAPE.pk9,
};

const le32 = (v: number) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24];

export function zaBlocks(revision?: number): FBlock[] {
  const empty = blankSlot(0x50, true);
  const box = noise(32 * 30 * ZA.boxSlot, 41);
  for (let i = 0; i < 32 * 30; i++) box.set(empty, i * ZA.boxSlot);
  const party = noise(6 * ZA.partySlot, 42);
  for (let i = 0; i < 6; i++) party.set(empty, i * ZA.partySlot);

  const status = noise(0x78, 31);
  status.fill(0, 0, 0x2c);
  status.set([0x39, 0x30, 0x31, 0xd4, 52, 1, 0, 2]);
  status.set(utf16("Paxton", 0x1a), 0x10);

  const seconds = new Uint8Array(8);
  new DataView(seconds.buffer).setFloat64(0, 12 * 3600 + 34 * 60 + 56 + 0.25, true);

  const blocks = [
    ...assortedBlocks(),
    obj(ZA.box, box),
    obj(ZA.party, party),
    obj(ZA.status, status),
    obj(ZA.boxNames, new Uint8Array(32 * 0x22)),
    val(ZA.currentBox, 8, [3]),
    obj(ZA.items, indexedBag(8)),
    val(ZA.money, 10, le32(3000)),
    val(ZA.playedSeconds, 17, seconds),
    obj(ZA.pokedex, noise(0x400, 6)),
  ];
  if (revision !== undefined) blocks.push(val(ZA.revision, 11, [...le32(revision), 0, 0, 0, 0]));
  return sortBlocks(blocks);
}

export const blankZA = (revision?: number) => buildSave(zaBlocks(revision));
