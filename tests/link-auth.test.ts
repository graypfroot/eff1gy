import { createHash, createHmac, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { afterAll, describe, expect, it } from "vitest";

const link = createRequire(import.meta.url)("../electron/link.cjs") as {
  list(host: string, port: number, code: string): Promise<unknown>;
  put(host: string, port: number, id: string, media: number, data: Uint8Array, code: string): Promise<boolean>;
};

// a stand-in console that speaks the same protocol as link/3ds and link/switch
function fakeConsole({ code = "123456", old = false } = {}) {
  let strikes = 0;
  let lockedUntil = 0;
  const seen: string[] = [];
  const stored: Buffer[] = [];
  const server = createServer((sock: Socket) => {
    const nonce = randomBytes(16).toString("hex");
    if (!old) sock.write(`EFF1GY 2 ${nonce}\n`);
    let buf = Buffer.alloc(0);
    let line: string | null = null;
    sock.on("data", (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      if (line === null) {
        const nl = buf.indexOf(10);
        if (nl < 0) return;
        line = buf.subarray(0, nl).toString();
        buf = buf.subarray(nl + 1);
        seen.push(line);
        if (Date.now() < lockedUntil) return sock.end("ERR too many wrong codes, wait a few minutes\n");
        const cmd = line.slice(65);
        const mac = createHmac("sha256", code).update(`${nonce} ${cmd}`).digest("hex");
        if (line[64] !== " " || line.slice(0, 64) !== mac) {
          if (++strikes >= 5) lockedUntil = Date.now() + 60_000;
          return sock.end("ERR wrong code\n");
        }
        if (cmd === "LIST") return sock.end('OK 2\n[]');
      }
      const m = /^PUT \S+ \d+ (\d+) ([0-9a-f]{64})$/.exec(line.slice(65));
      if (!m) return sock.end("ERR unknown request\n");
      if (buf.length < Number(m[1])) return;
      if (createHash("sha256").update(buf.subarray(0, Number(m[1]))).digest("hex") !== m[2]) return sock.end("ERR the upload got changed on the way, nothing was written\n");
      stored.push(buf.subarray(0, Number(m[1])));
      sock.end("OK 0\n");
    });
  });
  return new Promise<{ port: number; seen: string[]; stored: Buffer[]; close: () => void }>((r) =>
    server.listen(0, "127.0.0.1", () => r({ port: (server.address() as AddressInfo).port, seen, stored, close: () => server.close() })),
  );
}

const open: { close: () => void }[] = [];
afterAll(() => open.forEach((c) => c.close()));

describe("link pairing", () => {
  it("works with the right code and never sends the code itself", async () => {
    const c = await fakeConsole();
    open.push(c);
    expect(await link.list("127.0.0.1", c.port, "123456")).toEqual([]);
    expect(c.seen.join("\n")).not.toContain("123456");
    await link.put("127.0.0.1", c.port, "0004000000055D00", 1, new Uint8Array([1, 2, 3]), "123456");
    expect([...c.stored[0]]).toEqual([1, 2, 3]);
  });

  it("refuses a wrong code and a replayed request", async () => {
    const c = await fakeConsole();
    open.push(c);
    await expect(link.list("127.0.0.1", c.port, "654321")).rejects.toThrow(/wrong code/);
    await link.list("127.0.0.1", c.port, "123456");
    const captured = c.seen.at(-1)!;
    const replay = await new Promise<string>((resolve) => {
      const s = connect(c.port, "127.0.0.1");
      let got = "";
      s.on("data", (d: Buffer) => {
        got += d.toString();
        if (got.split("\n").length === 2 && got.startsWith("EFF1GY")) s.write(`${captured}\n`);
      });
      s.on("close", () => resolve(got));
    });
    expect(replay).toMatch(/ERR wrong code/);
  });

  it("catches an upload that was swapped on the way", async () => {
    const c = await fakeConsole();
    open.push(c);
    const answer = await new Promise<string>((resolve) => {
      const s = connect(c.port, "127.0.0.1");
      let got = "";
      s.on("data", (d: Buffer) => {
        got += d.toString();
        const m = /^EFF1GY 2 ([0-9a-f]{32})\n$/.exec(got);
        if (!m) return;
        const real = Buffer.from([1, 2, 3]);
        const cmd = `PUT 0004000000055D00 1 3 ${createHash("sha256").update(real).digest("hex")}`;
        s.write(`${createHmac("sha256", "123456").update(`${m[1]} ${cmd}`).digest("hex")} ${cmd}\n`);
        s.write(Buffer.from([6, 6, 6]));
        got = "";
      });
      s.on("close", () => resolve(got));
    });
    expect(answer).toMatch(/changed on the way/);
    expect(c.stored).toEqual([]);
  });

  it("tells you to update an old link app", async () => {
    const c = await fakeConsole({ old: true });
    open.push(c);
    await expect(link.list("127.0.0.1", c.port, "123456")).rejects.toThrow(/too old/);
  }, 10000);

  it("locks out guessers", async () => {
    const c = await fakeConsole();
    open.push(c);
    for (let i = 0; i < 5; i++) await expect(link.list("127.0.0.1", c.port, String(100000 + i))).rejects.toThrow(/wrong code/);
    await expect(link.list("127.0.0.1", c.port, "123456")).rejects.toThrow(/too many wrong codes/);
  });
});
