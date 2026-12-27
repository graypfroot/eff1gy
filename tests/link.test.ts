import { createHash, createHmac, randomBytes } from "node:crypto";
import { createSocket } from "node:dgram";
import { createRequire } from "node:module";
import { createServer, type AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BUILDERS } from "./all-fixtures";

type Console = { host: string; port: number; console: string };
const link = createRequire(import.meta.url)("../electron/link.cjs") as {
  find(o: { hosts?: string[]; wait?: number; port?: number }): Promise<Console[]>;
  list(host: string, port: number, code?: string): Promise<{ id: string; media: number; size: number; name: string }[]>;
  get(host: string, port: number, id: string, media: number, code?: string): Promise<Buffer>;
  put(host: string, port: number, id: string, media: number, data: Buffer, code?: string, was?: string): Promise<boolean>;
  write(host: string, port: number, at: string, data: Buffer, code?: string, was?: string): Promise<boolean>;
};

const ID = "00040000001B5000";
const CODE = "482913";
let save = Buffer.from(BUILDERS.usum());
let lastAsked = "";
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const tcp = createServer((sock) => {
  const nonce = randomBytes(16).toString("hex");
  sock.write(`EFF1GY 2 ${nonce}\n`);
  let buf = Buffer.alloc(0);
  let head: string | null = null;
  sock.on("data", (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    if (head === null) {
      const nl = buf.indexOf(10);
      if (nl < 0) return;
      head = buf.subarray(0, nl).toString();
      buf = buf.subarray(nl + 1);
    }
    const [mac, cmd, id, , size, sum, was] = head.split(" ");
    if (mac !== createHmac("sha256", CODE).update(`${nonce} ${head.slice(65)}`).digest("hex")) return void sock.end("ERR wrong code\n");
    lastAsked = head.slice(65);
    if (cmd === "HUGE") return void sock.end("OK 999999999999\n");
    if (cmd === "LIST") {
      const json = JSON.stringify([{ id: ID, media: 2, size: save.length, name: "Pokemon Ultra Sun" }]);
      sock.end(`OK ${json.length}\n${json}`);
    } else if (cmd === "GET") {
      sock.end(id === ID ? Buffer.concat([Buffer.from(`OK ${save.length}\n`), save]) : "ERR can't read that save\n");
    } else if (cmd === "PUT") {
      if (buf.length < Number(size)) return;
      if (createHash("sha256").update(buf.subarray(0, Number(size))).digest("hex") !== sum) return void sock.end("ERR the upload got changed on the way, nothing was written\n");
      if (Number(size) !== save.length) return void sock.end("ERR that save is the wrong size for this game\n");
      if (was && was !== sha(save)) return void sock.end("ERR the save changed since Eff1gy opened it, nothing was written\n");
      save = Buffer.from(buf.subarray(0, Number(size)));
      sock.end("OK 0\n");
    } else if (cmd === "WRITE") {
      if (buf.length < Number(head.split(" ")[3])) return;
      sock.end("OK 0\n");
    } else sock.end("ERR unknown request\n");
  });
});
const udp = createSocket("udp4");
let tcpPort = 0;
let udpPort = 0;

beforeAll(async () => {
  await new Promise<void>((r) => tcp.listen(0, "127.0.0.1", r));
  tcpPort = (tcp.address() as AddressInfo).port;
  udp.on("message", (msg, from) => {
    if (msg.toString().startsWith("EFF1GY?")) udp.send(JSON.stringify({ app: "eff1gy-link", v: 1, console: "3DS", port: tcpPort }), from.port, from.address);
  });
  await new Promise<void>((r) => udp.bind(0, "127.0.0.1", r));
  udpPort = udp.address().port;
});
afterAll(() => {
  tcp.close();
  udp.close();
});

describe("eff1gy link", () => {
  it("finds the console, lists, pulls and pushes a save", async () => {
    const [c] = await link.find({ hosts: ["127.0.0.1"], port: udpPort, wait: 400 });
    expect(c).toEqual({ host: "127.0.0.1", port: tcpPort, console: "3DS" });
    const saves = await link.list(c.host, c.port, CODE);
    expect(saves).toEqual([{ id: ID, media: 2, size: save.length, name: "Pokemon Ultra Sun" }]);
    const got = await link.get(c.host, c.port, ID, 2, CODE);
    expect(got.equals(save)).toBe(true);
    const edited = Buffer.from(got);
    edited[0x100] ^= 0xff;
    await link.put(c.host, c.port, ID, 2, edited, CODE);
    expect(save.equals(edited)).toBe(true);
  });

  it("passes the console's refusals along", async () => {
    await expect(link.put("127.0.0.1", tcpPort, ID, 2, Buffer.alloc(16), CODE)).rejects.toThrow("The console said: that save is the wrong size for this game");
    await expect(link.get("127.0.0.1", tcpPort, "0004000000055D00", 1, CODE)).rejects.toThrow("The console said: can't read that save");
    await expect(link.list("127.0.0.1", tcpPort, "000000")).rejects.toThrow("The console said: wrong code");
    await expect(link.list("127.0.0.1", tcpPort)).rejects.toThrow("The console said: wrong code");
    await expect(link.list("127.0.0.1", 1)).rejects.toThrow("Eff1gy Link isn't open on the console");
  });
});

describe("saves that changed", () => {
  it("won't write over a save that changed since it was opened", async () => {
    const opened = sha(save);
    const edited = Buffer.from(save);
    edited[0x200] ^= 1;
    await expect(link.put("127.0.0.1", tcpPort, ID, 2, edited, CODE, sha(Buffer.from("something newer")))).rejects.toThrow("The console said: the save changed since Eff1gy opened it, nothing was written");
    expect(save.equals(edited)).toBe(false);
    await link.put("127.0.0.1", tcpPort, ID, 2, edited, CODE, opened);
    expect(save.equals(edited)).toBe(true);
  });

  it("only sends a sum that looks like one", async () => {
    await link.put("127.0.0.1", tcpPort, ID, 2, Buffer.from(save), CODE, "nope nope");
    expect(lastAsked.split(" ")).toHaveLength(5);
    const was = sha(Buffer.from("slot"));
    await link.write("127.0.0.1", tcpPort, "1000ABC0", Buffer.alloc(8), CODE, was);
    expect(lastAsked).toBe(`WRITE 1000ABC0 8 ${sha(Buffer.alloc(8))} ${was}`);
  });
});

describe("replies", () => {
  it("won't take a reply too big to be a save", async () => {
    const big = createServer((sock) => sock.end(`EFF1GY 2 ${"ab".repeat(16)}\nOK 999999999999\n`));
    await new Promise<void>((r) => big.listen(0, "127.0.0.1", r));
    await expect(link.list("127.0.0.1", (big.address() as AddressInfo).port, CODE)).rejects.toThrow("too big to be a save");
    big.close();
  });
});
