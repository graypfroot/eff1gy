import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

// the console gets told what the pc thinks is there, so it can turn down a write over something newer
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const calls: { put: (string | undefined)[]; write: (string | undefined)[] } = { put: [], write: [] };
let onConsole = new Uint8Array([1, 2, 3, 4]);
let refuse = "";
let ram = new Uint8Array(0x158 * 4);

const fake = {
  linkGet: async () => onConsole.slice(),
  linkPut: async (_h: string, _p: number, _i: string, _m: number, data: Uint8Array, _c?: string, was?: string) => {
    calls.put.push(was);
    if (refuse) throw new Error(refuse);
    onConsole = data.slice();
    return true;
  },
  linkRead: async (_h: string, _p: number, at: string, size: number) => {
    const off = parseInt(at, 16) - 0x10000000;
    return ram.slice(off, off + size);
  },
  linkWrite: async (_h: string, _p: number, at: string, data: Uint8Array, _c?: string, was?: string) => {
    calls.write.push(was);
    const off = parseInt(at, 16) - 0x10000000;
    if (off >= 0 && off + data.length <= ram.length) ram.set(data, off);
    return true;
  },
};

let links: typeof import("../src/lib/link").links;
const t = { host: "192.168.1.9", port: 48230, console: "Switch", id: "0100A3D008C5C000-1", media: 4 };

beforeAll(async () => {
  vi.stubGlobal("window", { desktop: fake });
  ({ links } = await import("../src/lib/link"));
});

describe("link remembers what it saw", () => {
  it("sends the sum of the save it opened, then of the one it wrote", async () => {
    const first = onConsole.slice();
    await links.get(t);
    const edited = new Uint8Array([1, 2, 3, 5]);
    await links.put(t, edited);
    expect(calls.put.at(-1)).toBe(sha(first));
    await links.put(t, new Uint8Array([1, 2, 3, 6]));
    expect(calls.put.at(-1)).toBe(sha(edited));
  });

  it("leaves it off for a save it never opened", async () => {
    await links.put({ ...t, id: "somewhere-else" }, new Uint8Array([8]));
    expect(calls.put.at(-1)).toBeUndefined();
  });

  it("keeps the opened sum after the console says no", async () => {
    await links.get(t);
    const want = sha(onConsole);
    refuse = "The console said: the save changed since Eff1gy opened it, nothing was written";
    await expect(links.put(t, new Uint8Array([4, 4]))).rejects.toThrow(/changed since/);
    refuse = "";
    await links.put(t, new Uint8Array([4, 4]));
    expect(calls.put.at(-2)).toBe(want);
    expect(calls.put.at(-1)).toBe(want);
  });

  it("tells a live write what it expects to replace", async () => {
    ram = Uint8Array.from({ length: 0x158 * 4 }, (_, i) => i & 0xff);
    await links.read(t, "10000000", ram.length);
    const slot = new Uint8Array(0x158).fill(0x42);
    const before = ram.slice(0x158, 0x158 * 2);
    await links.write(t, "10000158", slot);
    expect(calls.write.at(-1)).toBe(sha(before));
    await links.write(t, "10000158", new Uint8Array(0x158).fill(0x43));
    expect(calls.write.at(-1)).toBe(sha(slot));
  });

  it("leaves it off for a spot it never read", async () => {
    await links.write(t, "20000000", new Uint8Array(8));
    expect(calls.write.at(-1)).toBeUndefined();
  });
});
