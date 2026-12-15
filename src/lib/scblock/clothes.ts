import { u32le, w32le } from "../bytes";

const NOTHING = 0xffff;

export type Closet = [key: number, ids: number[]][];

export function addClothes(d: Uint8Array, ids: number[], owned: number) {
  const at = new Map<number, number>();
  const free: number[] = [];
  for (let o = 0; o + 8 <= d.length; o += 8) {
    const id = u32le(d, o);
    if (id === NOTHING) free.push(o);
    else if (!at.has(id)) at.set(id, o);
  }
  let added = 0;
  let next = 0;
  for (const id of ids) {
    const o = at.get(id);
    if (o === undefined) {
      if (next >= free.length) continue;
      w32le(d, free[next], id);
      w32le(d, free[next++] + 4, owned);
    } else {
      const flags = u32le(d, o + 4);
      if ((flags & owned) === owned) continue;
      w32le(d, o + 4, (flags | owned) >>> 0);
    }
    added++;
  }
  return added;
}
