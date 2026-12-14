import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const { createGrants } = createRequire(import.meta.url)("../electron/grants.cjs") as {
  createGrants(store: string): { file(p: string): void; dir(p: string): void; hasFile(p: unknown): boolean; hasDir(p: unknown): boolean };
};

const root = mkdtempSync(join(tmpdir(), "eff1gy-grants-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("files you picked", () => {
  it("only knows files and folders that were handed to it, and remembers them", () => {
    const store = join(root, "granted.json");
    const g = createGrants(store);
    const save = join(root, "saves", "emerald.sav");
    expect(g.hasFile(save)).toBe(false);
    g.file(save);
    g.dir(join(root, "roms"));
    expect(g.hasFile(save)).toBe(true);
    expect(g.hasFile(join(root, "saves", "..", "saves", "emerald.sav"))).toBe(true);
    expect(g.hasFile(join(root, "secret.txt"))).toBe(false);
    expect(g.hasFile(undefined)).toBe(false);
    expect(g.hasDir(join(root, "roms"))).toBe(true);
    const again = createGrants(store);
    expect(again.hasFile(save)).toBe(true);
    expect(again.hasDir(join(root, "roms"))).toBe(true);
  });
});
