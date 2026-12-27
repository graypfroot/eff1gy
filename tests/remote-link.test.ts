import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanCode, connect, derive, remote } from "../src/lib/remote-link";

// the console side written straight from the protocol with node's own crypto, and a relay that just holds messages, so
// this checks the browser code against the same rules the console app follows
const CODE = "7K2M9QXH";
const mac = (label: string) => createHmac("sha256", CODE).update(label).digest();
const room = mac("eff1gy link room").toString("hex").slice(0, 32);
const key = mac("eff1gy link key");
const phone = mac("eff1gy link phone").toString("hex");

function fakeRelay(console: (plain: Buffer) => Buffer, kind = "3DS") {
  const answers = new Map<string, Buffer>();
  let ids = 0;
  let lastSeq = 0n;
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+/, "");
    if ((init.headers as Record<string, string>).authorization !== `Bearer ${phone}`) return new Response("{}", { status: 404 });
    if (path === `/v1/link/${room}`) return Response.json({ online: true, kind });
    if (path === `/v1/link/${room}/ask`) {
      const box = Buffer.from(init.body as Uint8Array);
      const d = createDecipheriv("aes-256-gcm", key, box.subarray(0, 12));
      d.setAAD(Buffer.from(`eff1gy link ${room} ask`));
      d.setAuthTag(box.subarray(box.length - 16));
      const plain = Buffer.concat([d.update(box.subarray(12, box.length - 16)), d.final()]);
      const seq = BigInt(plain.subarray(0, plain.indexOf(32)).toString());
      expect(seq > lastSeq).toBe(true);
      lastSeq = seq;
      const nonce = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", key, nonce);
      c.setAAD(Buffer.from(`eff1gy link ${room} answer`));
      const id = String(++ids);
      answers.set(id, Buffer.concat([nonce, c.update(console(plain)), c.final(), c.getAuthTag()]));
      return Response.json({ id });
    }
    const m = new RegExp(`^/v1/link/${room}/answer/(\\d+)$`).exec(path);
    if (m && answers.has(m[1])) return new Response(new Uint8Array(answers.get(m[1])!), { status: 200 });
    return new Response("{}", { status: 404 });
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("remote link", () => {
  it("reads codes the way people type them", () => {
    expect(cleanCode("7k2m-9qxh")).toBe(CODE);
    expect(cleanCode("O0O0 IlL1")).toBe("00001111");
    expect(cleanCode("short")).toBeNull();
    expect(cleanCode("7K2M-9QXH-4TVB")).toBeNull();
  });

  it("derives the same room and pass the console does", async () => {
    const d = await derive(CODE);
    expect(d.room).toBe(room);
    expect(d.pass).toBe(phone);
  });

  it("lists and writes through sealed messages, and checks what it gets back", async () => {
    const save = randomBytes(4096);
    let written: Buffer | null = null;
    vi.stubGlobal("fetch", fakeRelay((plain) => {
      const nl = plain.indexOf(10);
      const [seq, cmd, id, , size, sum] = plain.subarray(0, nl).toString().split(" ");
      if (cmd === "LIST") {
        const list = JSON.stringify([{ id: "0004000000055D00", media: 1, size: save.length, name: "Pokemon X" }]);
        return Buffer.from(`${seq} OK ${list.length}\n${list}`);
      }
      if (cmd === "GET") return Buffer.concat([Buffer.from(`${seq} OK ${save.length}\n`), save]);
      const body = plain.subarray(nl + 1);
      if (cmd === "PUT" && id && Number(size) === body.length && createHash("sha256").update(body).digest("hex") === sum) {
        written = Buffer.from(body);
        return Buffer.from(`${seq} OK 0\n`);
      }
      return Buffer.from(`${seq} ERR unknown request\n`);
    }));
    const r = await connect(CODE, "https://relay.test");
    expect((await remote.list(r))[0].name).toBe("Pokemon X");
    expect(Buffer.from(await remote.get(r, "0004000000055D00", 1)).equals(save)).toBe(true);
    await remote.put(r, "0004000000055D00", 1, new Uint8Array(save));
    expect(written!.equals(save)).toBe(true);
  });

  it("refuses an answer meant for some other request", async () => {
    vi.stubGlobal("fetch", fakeRelay(() => Buffer.from("1 OK 2\n[]")));
    const r = await connect(CODE, "https://relay.test");
    await expect(remote.list(r)).rejects.toThrow(/answered something else/);
  });

  it("passes on what the console says went wrong", async () => {
    vi.stubGlobal("fetch", fakeRelay((plain) => Buffer.from(`${plain.subarray(0, plain.indexOf(32))} ERR can't read that save\n`)));
    const r = await connect(CODE, "https://relay.test");
    await expect(remote.get(r, "0004000000055D00", 1)).rejects.toThrow("Can't read that save");
  });

  // a switch takes a save in pieces and only writes when the whole thing adds up
  function fakeSwitch(save: Buffer, harm: (cmd: string, part: Buffer<ArrayBuffer>) => Buffer<ArrayBuffer> = (_c, p) => p) {
    const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
    const w = { save, sizes: [] as number[] };
    let staged: Buffer | null = null;
    let have = 0;
    const relay = fakeRelay((plain) => {
      w.sizes.push(plain.length);
      const nl = plain.indexOf(10);
      const [seq, cmd, ...a] = plain.subarray(0, nl).toString().split(" ");
      const body = plain.subarray(nl + 1);
      const ok = (b = Buffer.alloc(0)) => Buffer.concat([Buffer.from(`${seq} OK ${b.length}\n`), b]);
      const no = Buffer.from(`${seq} ERR part of the save went missing, nothing was written\n`);
      if (cmd === "OPEN") return ok(Buffer.from(`${w.save.length} ${sha(w.save)}`));
      if (cmd === "PIECE") return ok(harm(cmd, Buffer.from(w.save.subarray(Number(a[0]), Number(a[0]) + Number(a[1])))));
      if (cmd === "STAGE") {
        staged = Buffer.alloc(Number(a[0]));
        have = 0;
        return ok();
      }
      if (cmd === "FILL" && staged && Number(a[0]) <= have) {
        harm(cmd, Buffer.from(body)).copy(staged, Number(a[0]));
        have = Number(a[0]) + body.length;
        return ok();
      }
      if (cmd === "PUTS" && a[4] && a[4] !== sha(w.save)) return Buffer.from(`${seq} ERR the save changed since Eff1gy opened it, nothing was written\n`);
      if (cmd === "PUTS" && staged && have === Number(a[2]) && sha(staged) === a[3]) {
        w.save = staged;
        return ok();
      }
      return no;
    }, "Switch");
    vi.stubGlobal("fetch", relay);
    return w;
  }

  it("moves a big switch save in pieces the relay will pass along", async () => {
    const save = randomBytes(4435308);
    const w = fakeSwitch(save);
    const r = await connect(CODE, "https://relay.test");
    const got = Buffer.from(await remote.get(r, "id", 4));
    expect(got.equals(save)).toBe(true);
    got[4000000] ^= 1;
    await remote.put(r, "id", 4, new Uint8Array(got));
    expect(w.save.equals(got)).toBe(true);
    expect(Math.max(...w.sizes)).toBeLessThan(2 * 1024 * 1024);
  });

  it("won't write over a switch save that changed since it was opened", async () => {
    const save = randomBytes(2_000_000);
    const w = fakeSwitch(save);
    const r = await connect(CODE, "https://relay.test");
    const opened = createHash("sha256").update(await remote.get(r, "id", 4)).digest("hex");
    w.save = randomBytes(2_000_000);
    const newer = Buffer.from(w.save);
    await expect(remote.put(r, "id", 4, new Uint8Array(save), opened)).rejects.toThrow(/changed since Eff1gy opened it/);
    expect(w.save.equals(newer)).toBe(true);
    await remote.put(r, "id", 4, new Uint8Array(save), createHash("sha256").update(newer).digest("hex"));
    expect(w.save.equals(save)).toBe(true);
  });

  it("won't open or write a switch save that changed on the way", async () => {
    const save = randomBytes(2_000_000);
    const w = fakeSwitch(save, (_cmd, part) => {
      part[0] ^= 1;
      return part;
    });
    const r = await connect(CODE, "https://relay.test");
    await expect(remote.get(r, "id", 4)).rejects.toThrow(/changed on the way/);
    await expect(remote.put(r, "id", 4, new Uint8Array(save))).rejects.toThrow(/nothing was written/);
    expect(w.save.equals(save)).toBe(true);
  });
});
