const dgram = require("node:dgram");
const net = require("node:net");
const os = require("node:os");
const crypto = require("node:crypto");

const TCP_PORT = 48230;
const UDP_PORT = 48231;
const MAX_REPLY = 64 * 1024 * 1024;

function broadcasts() {
  const out = new Set(["255.255.255.255"]);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      const ip = a.address.split(".").map(Number);
      const mask = a.netmask.split(".").map(Number);
      out.add(ip.map((b, i) => (b & mask[i]) | (~mask[i] & 255)).join("."));
    }
  }
  return [...out];
}

function find({ hosts = [], wait = 1500, port = UDP_PORT } = {}) {
  return new Promise((resolve) => {
    const seen = new Map();
    const sock = dgram.createSocket("udp4");
    sock.on("error", () => {});
    sock.on("message", (msg, from) => {
      try {
        const j = JSON.parse(msg.toString());
        if (j.app === "eff1gy-link") seen.set(from.address, { host: from.address, port: j.port ?? TCP_PORT, console: j.console ?? "3DS" });
      } catch {}
    });
    sock.bind(0, () => {
      try {
        sock.setBroadcast(true);
      } catch {}
      const targets = hosts.length ? hosts : broadcasts();
      const ping = () => targets.forEach((t) => sock.send("EFF1GY?", port, t, () => {}));
      ping();
      setTimeout(ping, wait / 3);
      setTimeout(() => {
        sock.close();
        resolve([...seen.values()]);
      }, wait);
    });
  });
}

const LINK = { slow: "The console stopped answering", refused: "Eff1gy Link isn't open on the console", said: "The console said" };
const MGBA = { slow: "mGBA stopped answering, is the game paused?", refused: "The Eff1gy script isn't running in mGBA. Load eff1gy.lua from Tools > Scripting.", said: "mGBA said" };
const MGBA_PORT = 48232;

const OLD = "This Eff1gy Link is too old. Update it on your console.";
const GREETING = /^EFF1GY 2 ([0-9a-f]{32})$/;
const sum = (data) => crypto.createHash("sha256").update(data).digest("hex");

// link consoles open with a one-time nonce and we answer with an hmac of it, so the pairing code never goes over the wifi
function request(host, port, cmd, body, { wait = 15000, who = LINK, code = null } = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    let data = Buffer.alloc(0);
    let need = -1;
    let start = 0;
    let greeted = code === null;
    let greetTimer = null;
    const done = (err, value) => {
      clearTimeout(greetTimer);
      sock.destroy();
      if (err) reject(err);
      else resolve(value);
    };
    const send = (line) => {
      sock.write(`${line}\n`);
      if (body) sock.write(body);
    };
    sock.setTimeout(wait, () => done(new Error(who.slow)));
    sock.on("error", (e) => done(new Error(e.code === "ECONNREFUSED" ? who.refused : e.message)));
    sock.on("connect", () => {
      if (greeted) send(cmd);
      else greetTimer = setTimeout(() => done(new Error(OLD)), 4000);
    });
    sock.on("data", (chunk) => {
      data = Buffer.concat([data, chunk]);
      if (!greeted) {
        const nl = data.indexOf(10);
        if (nl < 0) return data.length > 128 ? done(new Error(OLD)) : undefined;
        const m = GREETING.exec(data.subarray(0, nl).toString());
        if (!m) return done(new Error(OLD));
        clearTimeout(greetTimer);
        greeted = true;
        data = data.subarray(nl + 1);
        send(`${crypto.createHmac("sha256", code).update(`${m[1]} ${cmd}`).digest("hex")} ${cmd}`);
        if (!data.length) return;
      }
      if (need < 0) {
        const nl = data.indexOf(10);
        if (nl < 0) return data.length > 512 ? done(new Error("The console sent something unexpected")) : undefined;
        const line = data.subarray(0, nl).toString();
        if (line.startsWith("ERR ")) return done(new Error(`${who.said}: ${line.slice(4)}`));
        const m = /^OK (\d+)$/.exec(line);
        if (!m) return done(new Error("The console sent something unexpected"));
        need = Number(m[1]);
        if (need > MAX_REPLY) return done(new Error("The console sent something too big to be a save"));
        start = nl + 1;
      }
      if (data.length - start > need) return done(new Error("The console sent something unexpected"));
      if (data.length - start === need) done(null, data.subarray(start, start + need));
    });
    sock.on("close", () => (need < 0 || data.length - start < need ? done(new Error("The connection dropped")) : null));
  });
}

const clean = (code) => String(code ?? "").replace(/\D/g, "").slice(0, 6) || "-";
const linkReq = (host, port, cmd, code, body = null, wait = 15000) => request(host, port, cmd, body, { wait, code: clean(code) });

async function list(host, port = TCP_PORT, code = "") {
  return JSON.parse((await linkReq(host, port, "LIST", code)).toString());
}

function get(host, port, id, media, code = "") {
  return linkReq(host, port, `GET ${id} ${media}`, code);
}

async function put(host, port, id, media, data, code = "", before = "") {
  await linkReq(host, port, `PUT ${id} ${media} ${data.length} ${sum(data)}${was(before)}`, code, data, 180000);
  return true;
}

async function game(host, port, code = "") {
  return JSON.parse((await linkReq(host, port, "GAME", code)).toString());
}

async function scan(host, port, stride, end, min, code = "") {
  const hex = (n) => (Number(n) >>> 0).toString(16);
  return JSON.parse((await linkReq(host, port, `SCAN ${hex(stride)} ${hex(end)} ${Number(min) >>> 0}`, code, null, 300000)).toString());
}

const addr = (a) => String(a).replace(/[^0-9a-fA-F]/g, "").slice(0, 16) || "0";
// the sum of what should be on the console now. older consoles just ignore it
const was = (s) => (/^[0-9a-f]{64}$/.test(String(s ?? "")) ? ` ${s}` : "");

function read(host, port, at, size, code = "") {
  return linkReq(host, port, `READ ${addr(at)} ${Number(size) >>> 0}`, code);
}

async function write(host, port, at, data, code = "", before = "") {
  await linkReq(host, port, `WRITE ${addr(at)} ${data.length} ${sum(data)}${was(before)}`, code, data);
  return true;
}

async function mgbaHello() {
  return JSON.parse((await request("127.0.0.1", MGBA_PORT, "HELLO", null, { wait: 5000, who: MGBA })).toString());
}

function mgbaRead(at, size) {
  return request("127.0.0.1", MGBA_PORT, `READ ${addr(at)} ${Number(size) >>> 0}`, null, { who: MGBA });
}

async function mgbaSwap(at, before, after) {
  if (before.length !== after.length) throw new Error("mismatched write");
  await request("127.0.0.1", MGBA_PORT, `SWAP ${addr(at)} ${after.length}`, Buffer.concat([before, after]), { who: MGBA });
  return true;
}

module.exports = { broadcasts, find, list, get, put, game, scan, read, write, mgbaHello, mgbaRead, mgbaSwap, TCP_PORT, UDP_PORT };
