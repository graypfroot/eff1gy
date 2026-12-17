import { describe, expect, it } from "vitest";
import { allAtOnce, currentJob, paced, watchJob, type Job, type Step } from "../src/lib/pace";

const spin = (ms: number) => { const t = performance.now(); while (performance.now() - t < ms); };
function* job(n: number, ms: number, after?: (finished: boolean) => void): Generator<Step, string> {
  let finished = false;
  try {
    for (let i = 1; i <= n; i++) {
      yield { at: i, total: n, name: `#${i}` };
      spin(ms);
    }
    finished = true;
    return "done";
  } finally {
    after?.(finished);
  }
}

describe("long jobs", () => {
  it("lets everything else run in between, and says how far it is", async () => {
    const seen: (Job | null)[] = [];
    const off = watchJob(() => seen.push(currentJob()));
    let ticks = 0;
    const timer = setInterval(() => ticks++, 1);
    expect(await paced("Test", job(60, 8))).toBe("done");
    clearInterval(timer);
    off();
    expect(ticks).toBeGreaterThan(10);
    const shown = seen.filter((j) => j !== null);
    expect(shown.length).toBeGreaterThan(5);
    expect(shown[0]).toMatchObject({ title: "Test", total: 60 });
    expect(shown.map((j) => j.at)).toEqual([...shown.map((j) => j.at)].sort((a, b) => a - b));
    expect(seen.at(-1)).toBeNull();
  });

  it("doesn't flash a window for quick ones", async () => {
    let shown = 0;
    const off = watchJob(() => shown++);
    expect(await paced("Test", job(5, 2))).toBe("done");
    off();
    expect(shown).toBe(0);
  });

  it("stops when told to, cleans up, and only does one at a time", async () => {
    let finished: boolean | null = null;
    const off = watchJob(() => { if ((currentJob()?.at ?? 0) > 30) currentJob()!.cancel(); });
    const first = paced("Test", job(1000, 8, (f) => { finished = f; }));
    expect(await paced("Other", job(1, 1))).toBeNull();
    expect(await first).toBeNull();
    off();
    expect(finished).toBe(false);
    expect(currentJob()).toBeNull();
    expect(await paced("Test", job(1, 1))).toBe("done");
  });

  it("gets out of the way when something breaks", async () => {
    function* bad(): Generator<Step, void> { yield { at: 1, total: 1 }; throw new Error("oops"); }
    await expect(paced("Test", bad())).rejects.toThrow("oops");
    expect(await paced("Test", job(1, 1))).toBe("done");
    expect(allAtOnce(job(3, 0))).toBe("done");
  });
});
