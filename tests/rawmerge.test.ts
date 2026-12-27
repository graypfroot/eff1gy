import { describe, expect, it } from "vitest";
import { openSave, type SaveFile } from "../src/lib";
import { same } from "../src/lib/bytes";
import { mergeBlocks, snapshotBlocks } from "../src/lib/rawmerge";
import { BUILDERS } from "./all-fixtures";

const reopen = (s: SaveFile) => openSave(s.export(), s.fileName || "main");

describe("block edits on top of other edits", () => {
  it.each(Object.keys(BUILDERS))("never sees a clash that isn't there in %s", async (kind) => {
    const s = await openSave(BUILDERS[kind](), kind);
    const draft = await reopen(s);
    const base = snapshotBlocks(draft);
    const now = await reopen(s);
    expect(now.rawBlocks().filter((b) => !same(b.data, base.get(b.id)!.data) || b.flag !== base.get(b.id)!.flag).map((b) => b.label)).toEqual([]);
  });

  it.each(["e", "frlg", "pt", "bw", "oras", "sm", "swsh", "sv", "pla", "za"])("keeps a level change made next to a hex edit in %s", async (kind) => {
    const s = await openSave(BUILDERS[kind](), kind);
    const m = s.blank();
    s.set({ box: 0, index: 0 }, m);
    const draft = await reopen(s);
    const base = snapshotBlocks(draft);
    s.setLevel(s.get({ box: 0, index: 0 })!, 44);
    const now = await reopen(s);
    const untouched = now.rawBlocks().filter((b) => same(b.data, base.get(b.id)!.data) && b.data.length > 4);
    const pick = draft.rawBlocks().find((b) => b.id === untouched.at(-1)!.id)!;
    pick.data[pick.data.length - 1] ^= 1;
    expect(mergeBlocks(now, draft, base)).toEqual([]);
    const next = await openSave(now.packRaw() ?? now.export(), kind);
    expect(next.get({ box: 0, index: 0 })?.level).toBe(44);
    expect(next.rawBlocks().find((b) => b.id === pick.id)!.data.at(-1)).toBe(pick.data.at(-1));
  });

  it("applies nothing when the same block changed on both sides", async () => {
    const s = await openSave(BUILDERS.e(), "e");
    s.set({ box: 0, index: 0 }, s.blank());
    const draft = await reopen(s);
    const base = snapshotBlocks(draft);
    s.setLevel(s.get({ box: 0, index: 0 })!, 44);
    const now = await reopen(s);
    const moved = now.rawBlocks().find((b) => !same(b.data, base.get(b.id)!.data))!;
    const mine = draft.rawBlocks().find((b) => b.id === moved.id)!;
    mine.data[mine.data.length - 1] ^= 1;
    const before = now.export();
    expect(mergeBlocks(now, draft, base)).toEqual([moved.label]);
    expect(same(now.export(), before)).toBe(true);
  });
});
