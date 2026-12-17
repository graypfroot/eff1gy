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
});
