import { describe, expect, it } from "vitest";
import { openSave } from "../src/lib";
import { BUILDERS } from "./all-fixtures";

const KINDS = ["r", "c", "e", "hgss", "b2w2", "oras", "usum", "lgpe", "bdsp", "swsh", "sv", "pla", "za"];

describe("raw save blocks", () => {
  it.each(KINDS)("%s: an untouched pack matches a normal save", async (kind) => {
    const s = await openSave(await openSave(BUILDERS[kind](), "x").then((x) => x.export()), "x");
    expect(s.rawBlocks().length).toBeGreaterThan(0);
    expect(Buffer.from(s.packRaw()!).equals(Buffer.from(s.export()))).toBe(true);
  });

  it.each(KINDS)("%s: an edited byte survives with checksums fixed", async (kind) => {
    const s = await openSave(BUILDERS[kind](), "x");
    const blocks = s.rawBlocks();
    const target = blocks.filter((b) => b.data.length > 64 && !/box|party|storage|save data|trainer|status/i.test(b.label)).at(-1) ?? blocks.at(-1)!;
    const at = Math.floor(target.data.length / 2);
    const want = target.data[at] ^ 0x5a;
    target.data[at] = want;
    const next = await openSave(s.packRaw()!, "x");
    expect(next.checks.filter((c) => !c.ok).map((c) => c.name)).toEqual([]);
    expect(next.rawBlocks().find((b) => b.id === target.id)!.data[at]).toBe(want);
  });

  it("flips switch bool blocks", async () => {
    const s = await openSave(BUILDERS.sv(), "x");
    const bool = s.rawBlocks().find((b) => b.flag !== undefined);
    if (!bool) return;
    s.setRawFlag(bool.id, !bool.flag);
    const next = await openSave(s.packRaw()!, "x");
    expect(next.rawBlocks().find((b) => b.id === bool.id)!.flag).toBe(!bool.flag);
  });
});
