import { describe, expect, it } from "vitest";
import { putSure } from "../src/lib/put-sure";

const old = new Uint8Array([1, 2, 3]), next = new Uint8Array([1, 2, 4]);
const lost = () => Promise.reject(new Error("The connection dropped"));
const how = (p: Promise<unknown>) => p.then(() => "saved", (e: Error & { unsure?: boolean }) => (e.unsure ? "unsure" : e.message));

describe("saving to a console", () => {
  it("knows it landed when only the answer got lost", async () => {
    let on = old;
    expect(await how(putSure(() => { on = next; return lost(); }, async () => on, next, [0]))).toBe("saved");
  });

  it("says no when the old save is still there", async () => {
    expect(await how(putSure(lost, async () => old, next, [0]))).toBe("The connection dropped");
  });

  it("keeps looking while the console is away for a moment", async () => {
    let tries = 0;
    expect(await how(putSure(lost, async () => { if (++tries < 3) throw new Error("gone"); return next; }, next, [0, 0, 0]))).toBe("saved");
    expect(tries).toBe(3);
  });

  it("doesn't guess when the console never comes back", async () => {
    expect(await how(putSure(lost, lost, next, [0, 0]))).toBe("unsure");
  });

  it("leaves a save that worked alone", async () => {
    let looked = 0;
    expect(await how(putSure(async () => true, async () => { looked++; return next; }, next))).toBe("saved");
    expect(looked).toBe(0);
  });

  it("takes the console's word when it says nothing was written", async () => {
    let looked = 0;
    const no = () => Promise.reject(new Error("The console said: the save changed since Eff1gy opened it, nothing was written"));
    expect(await how(putSure(no, async () => { looked++; return new Uint8Array([9, 9, 9]); }, next, [0], () => false))).toMatch(/changed since/);
    expect(looked).toBe(0);
  });

  it("checks a console that says the old save is back", async () => {
    const back = () => Promise.reject(new Error("The console said: couldn't write the save, the old one was put back"));
    const isOld = (now: Uint8Array) => now.length === old.length && now.every((v, i) => v === old[i]);
    expect(await how(putSure(back, async () => old, next, [0], isOld))).toMatch(/put back/);
    expect(await how(putSure(back, async () => new Uint8Array([1, 2]), next, [0], isOld))).toMatch(/isn't the old one or yours/);
  });

  it("says so when the console ends up with something else", async () => {
    expect(await how(putSure(lost, async () => new Uint8Array([7]), next, [0], () => false))).toMatch(/isn't the old one or yours/);
  });

  it("doesn't promise a backup it never saw", async () => {
    const e = await putSure(lost, lost, next, [0]).catch((x: Error) => x);
    expect(String(e)).not.toMatch(/The old save is in/);
    expect(String(e)).toMatch(/look for the old save/);
  });
});
