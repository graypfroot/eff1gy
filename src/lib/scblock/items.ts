import { u32le, w32le } from "../bytes";
import type { Pocket } from "../model";

export function ids(ranges: string): number[] {
  const out: number[] = [];
  for (const part of ranges.split(",")) {
    const [a, b = a] = part.split("-").map(Number);
    for (let i = a; i <= b; i++) out.push(i);
  }
  return out;
}

export interface IndexedPouch {
  name: string;
  pouch: number;
  maxQty: number;
  items: number[];
}

export const RECORD = 0x10;
export const NO_POUCH = 0xffffffff;

// lacks is for items this version of the game doesn't have. one that's already in the bag stays though
export function readIndexedBag(bag: Uint8Array, pouches: IndexedPouch[], lacks: (item: number) => boolean = () => false): Pocket[] {
  return pouches.map(({ name, maxQty, items }) => {
    const known = items.filter((id) => (id + 1) * RECORD <= bag.length && (!lacks(id) || u32le(bag, id * RECORD + 4) > 0));
    const held = known.map((item) => ({ item, qty: u32le(bag, item * RECORD + 4) })).filter((s) => s.qty > 0);
    const slots = [...held, ...known.slice(held.length).map(() => ({ item: 0, qty: 0 }))];
    return { name, maxQty, items: known, slots };
  });
}

export function writeIndexedPocket(
  bag: Uint8Array, pocket: Pocket, mark: (o: number, qty: number) => void,
) {
  const want = new Map<number, number>();
  for (const s of pocket.slots) if (s.item && s.qty > 0) want.set(s.item, s.qty);
  for (const item of pocket.items) {
    const o = item * RECORD;
    const qty = want.get(item) ?? 0;
    if (u32le(bag, o + 4) === qty) continue;
    w32le(bag, o + 4, qty);
    mark(o, qty);
  }
}
