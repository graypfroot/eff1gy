import { same } from "./bytes";
import type { RawBlock, SaveFile } from "./model";

export const snapshotBlocks = (save: SaveFile) => new Map(save.rawBlocks().map((b): [string, RawBlock] => [b.id, { ...b, data: b.data.slice() }]));

// puts only the blocks changed in the draft on top of the save as it is now. gives back the labels that changed on both sides, and then touches nothing
export function mergeBlocks(now: SaveFile, draft: SaveFile, base: Map<string, RawBlock>): string[] {
  const mine = new Map(draft.rawBlocks().map((b) => [b.id, b]));
  const both: string[] = [];
  const writes: (() => void)[] = [];
  for (const b of now.rawBlocks()) {
    const w = mine.get(b.id), was = base.get(b.id);
    if (!w || !was) continue;
    if (w.flag !== was.flag) {
      if (b.flag !== was.flag && b.flag !== w.flag) both.push(b.label);
      else writes.push(() => now.setRawFlag(b.id, !!w.flag));
    }
    if (same(w.data, was.data)) continue;
    if (b.data.length !== w.data.length || !same(b.data, was.data)) both.push(b.label);
    else writes.push(() => b.data.set(w.data));
  }
  if (!both.length) writes.forEach((f) => f());
  return both;
}
