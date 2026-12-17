import { createHash, randomBytes } from "node:crypto";
import { createSocket } from "node:dgram";
import { createRequire } from "node:module";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { createInflate } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";

type Said = { stage: string; percent?: number };
const { install } = createRequire(import.meta.url)("../electron/install.cjs") as {
  install(o: { hosts?: string[]; typed?: string; get: typeof fetch; signal?: AbortSignal; tell?: (s: Said) => void; patience?: number; ports: { only: boolean; menu: number; reply: number } }): Promise<{ host: string; version: string }>;
};

const nro = Buffer.concat([Buffer.alloc(16), Buffer.from("NRO0"), randomBytes(900_000), Buffer.alloc(400_000, 7)]);
const note = (data = nro, size = data.length) => `1.0.12 ${size} ${createHash("sha256").update(data).digest("hex")}\n`;
const site = (text = note(), file = nro) =>
  (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith("/link/switch.txt")) return new Response(text);
    if (u.endsWith("/link/Eff1gy-Link-1.0.12.nro")) return new Response(new Uint8Array(file));
    return new Response("nope", { status: 404 });
  }) as typeof fetch;

const open: (() => void)[] = [];
afterEach(() => open.splice(0).forEach((f) => f()));

// does what the homebrew menu does after y: one question over udp, then one file over tcp
async function menu({ quiet = false, first = 0, hangUpAt = Infinity, reply = 0 } = {}) {
  const got: { name: string; size: number; data: Buffer; args: number }[] = [];
  let connections = 0;
  const tcp = createServer((sock: Socket) => {
    connections++;
    const int = (n: number) => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; };
    let buf = Buffer.alloc(0), name = "", size = -1, seen = 0, biggest = 0;
    const out: Buffer[] = [];
    const inflate = createInflate();
    let finished = false;
    let whole = 0;
    inflate.on("data", (d: Buffer) => {
      out.push(d);
      if ((whole += d.length) === size) inflate.end();
    });
    inflate.on("end", () => { finished = true; sock.write(int(0)); });
    sock.on("error", () => {});
    sock.on("data", (d: Buffer) => {
      seen += d.length;
      if (seen > hangUpAt) return void sock.destroy();
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 4) return;
        const n = buf.readInt32LE(0);
        if (finished) { got.push({ name, size, data: Buffer.concat(out), args: n }); return; }
        if (!name) {
          if (buf.length < 8 + n) return;
          name = buf.toString("utf8", 4, 4 + n);
          size = buf.readInt32LE(4 + n);
          buf = buf.subarray(8 + n);
          sock.write(int(first));
          if (first) return void sock.end();
          continue;
        }
        if (buf.length < 4 + n) return;
        biggest = Math.max(biggest, n);
        if (biggest > 16384) return void sock.destroy();
        inflate.write(buf.subarray(4, 4 + n));
        buf = buf.subarray(4 + n);
      }
    });
  });
  await new Promise<void>((r) => tcp.listen(0, "127.0.0.1", r));
  const port = (tcp.address() as AddressInfo).port;
  const udp = createSocket("udp4");
  udp.on("message", (m, from) => { if (!quiet && m.toString().startsWith("nxboot")) udp.send("bootnx", reply, from.address); });
  await new Promise<void>((r) => udp.bind(port, "127.0.0.1", r));
  open.push(() => { tcp.close(); udp.close(); });
  return { got, ports: { only: true, menu: port, reply }, connections: () => connections };
}

const why = (p: Promise<unknown>) => p.then(() => "fine", (e: { why?: string }) => e.why);

describe("installing link on a switch", () => {
  it("finds the menu, sends the file and it arrives whole", async () => {
    const sw = await menu({ reply: 38771 });
    const said: Said[] = [];
    const done = await install({ hosts: ["127.0.0.1"], get: site(), ports: sw.ports, tell: (s) => said.push(s) });
    await new Promise((r) => setTimeout(r, 100));
    expect(done).toEqual({ host: "127.0.0.1", version: "1.0.12" });
    expect(sw.got.length).toBe(1);
    expect([sw.got[0].name, sw.got[0].size, sw.got[0].args]).toEqual(["Eff1gy-Link.nro", nro.length, 0]);
    expect(sw.got[0].data.equals(nro)).toBe(true);
    expect(said.map((s) => s.stage).filter((s, i, a) => s !== a[i - 1])).toEqual(["getting", "waiting", "sending"]);
    expect(said.at(-1)?.percent).toBe(100);
  });

  it("goes straight to a typed address when the question gets no answer", async () => {
    const sw = await menu({ quiet: true });
    expect(await why(install({ typed: "127.0.0.1", get: site(), ports: { ...sw.ports, reply: 38772 } }))).toBe("fine");
    await new Promise((r) => setTimeout(r, 100));
    expect(sw.got[0].data.equals(nro)).toBe(true);
  });

  it("never sends anything but the real file", async () => {
    const sw = await menu({ reply: 38773 });
    const go = (get: typeof fetch) => why(install({ hosts: ["127.0.0.1"], get, ports: sw.ports }));
    const changed = Buffer.from(nro);
    changed[500_000] ^= 1;
    expect(await go(site(note(), changed))).toBe("download");
    expect(await go(site(note(), nro.subarray(0, 5000)))).toBe("download");
    const page = Buffer.from("<!DOCTYPE html>".repeat(200));
    expect(await go(site(note(page), page))).toBe("download");
    expect(await go(site("<!DOCTYPE html>"))).toBe("download");
    expect(await go((async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toBe("download");
    expect(sw.connections()).toBe(0);
  });

  it("says what went wrong on the switch", async () => {
    for (const [o, want] of [[{ first: -2 }, "full"], [{ first: -1 }, "refused"], [{ hangUpAt: 200_000 }, "lost"]] as const) {
      const sw = await menu({ ...o, reply: 38774 });
      expect(await why(install({ hosts: ["127.0.0.1"], get: site(), ports: sw.ports }))).toBe(want);
    }
  });

  it("gives up when there's no switch, and right away when told to stop", async () => {
    const ports = { only: true, menu: 9, reply: 38775 };
    expect(await why(install({ hosts: ["127.0.0.1"], get: site(), ports, patience: 1000 }))).toBe("nobody");
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 200);
    const t0 = Date.now();
    expect(await why(install({ hosts: ["127.0.0.1"], get: site(), ports, signal: stop.signal }))).toBe("stopped");
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});
