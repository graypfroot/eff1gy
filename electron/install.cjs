const crypto = require("node:crypto");
const dgram = require("node:dgram");
const net = require("node:net");
const zlib = require("node:zlib");
const { broadcasts } = require("./link.cjs");

// pressing y in the homebrew menu makes the switch wait for one file over the wifi. it goes in the switch folder and opens right away
const MENU_PORT = 28280;
const REPLY_PORT = 28771;
const CHUNK = 16 * 1024;
const NAME = "Eff1gy-Link.nro";
const SITE = "https://graypfroot.github.io/eff1gy/link/";
const MAX = 16 * 1024 * 1024;

class Trouble extends Error {
  constructor(why) {
    super(why);
    this.why = why;
  }
}

async function latest(get) {
  try {
    const note = await (await ok(get(`${SITE}switch.txt`, { cache: "no-store" }))).text();
    const m = /^(\d+\.\d+\.\d+) (\d+) ([0-9a-f]{64})\s*$/.exec(note);
    if (!m || Number(m[2]) > MAX) throw new Error("that note makes no sense");
    const data = Buffer.from(await (await ok(get(`${SITE}Eff1gy-Link-${m[1]}.nro`))).arrayBuffer());
    if (data.length !== Number(m[2]) || crypto.createHash("sha256").update(data).digest("hex") !== m[3]) throw new Error("that isn't the right file");
    if (data.toString("latin1", 16, 20) !== "NRO0") throw new Error("that isn't a switch app");
    return { version: m[1], data };
  } catch {
    throw new Trouble("download");
  }
}

async function ok(asked) {
  const r = await asked;
  if (!r.ok) throw new Error(`got a ${r.status}`);
  return r;
}

// the first switch that says it's waiting, or null
function ask({ hosts, wait = 1500, port = MENU_PORT, reply = REPLY_PORT }) {
  return new Promise((resolve) => {
    const sock = dgram.createSocket({ type: "udp4", reuseAddr: true });
    const done = (host) => {
      clearTimeout(timer);
      sock.removeAllListeners();
      sock.on("error", () => {});
      try {
        sock.close();
      } catch {}
      resolve(host);
    };
    const timer = setTimeout(() => done(null), wait);
    sock.on("error", () => {});
    sock.on("message", (msg, from) => msg.toString().startsWith("bootnx") && done(from.address));
    sock.bind(reply, () => {
      try {
        sock.setBroadcast(true);
      } catch {}
      for (const h of new Set(hosts)) sock.send("nxboot", port, h, () => {});
    });
  });
}

const int = (n) => {
  const b = Buffer.alloc(4);
  b.writeInt32LE(n);
  return b;
};

// name, size, then the file squeezed and cut into pieces. the switch says 0 once before the file and once after
function send(host, data, { port = MENU_PORT, signal, tell = () => {}, wait = 30000 } = {}) {
  const squeezed = zlib.deflateSync(data);
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host, port });
    let got = Buffer.alloc(0);
    let step = "connect";
    const end = (err) => {
      signal?.removeEventListener("abort", stop);
      sock.removeAllListeners();
      sock.on("error", () => {});
      if (err) {
        sock.destroy();
        reject(err);
      } else sock.end(() => resolve());
    };
    const stop = () => end(new Trouble("stopped"));
    const lost = () => end(new Trouble(step === "connect" ? "nobody" : "lost"));
    signal?.addEventListener("abort", stop);
    sock.setTimeout(5000, lost);
    sock.on("error", lost);
    sock.on("close", lost);
    sock.on("connect", () => {
      step = "name";
      sock.setTimeout(wait);
      sock.write(Buffer.concat([int(NAME.length), Buffer.from(NAME), int(data.length)]));
    });
    const push = (at) => {
      for (;;) {
        if (at >= squeezed.length) return void (step = "file");
        const piece = squeezed.subarray(at, at + CHUNK);
        at += piece.length;
        tell({ stage: "sending", percent: Math.floor((at / squeezed.length) * 100) });
        const room = sock.write(Buffer.concat([int(piece.length), piece]));
        if (!room) return void sock.once("drain", () => push(at));
      }
    };
    sock.on("data", (chunk) => {
      got = Buffer.concat([got, chunk]);
      if (got.length < 4) return;
      const said = got.readInt32LE(0);
      got = got.subarray(4);
      if (said) return end(new Trouble(said === -2 ? "full" : "refused"));
      if (step === "name") {
        step = "sending";
        push(0);
      } else {
        // nothing to say to it when it opens
        sock.write(int(0));
        end(null);
      }
    });
  });
}

async function install({ hosts = [], typed = "", get = fetch, signal, tell = () => {}, patience = 180000, ports = {} }) {
  const gone = () => {
    if (signal?.aborted) throw new Trouble("stopped");
  };
  tell({ stage: "getting" });
  const { version, data } = await latest(get);
  gone();
  tell({ stage: "waiting" });
  const until = Date.now() + patience;
  while (Date.now() < until) {
    const host = await ask({ hosts: [...(ports.only ? [] : broadcasts()), ...hosts, ...(typed ? [typed] : [])], port: ports.menu, reply: ports.reply });
    gone();
    try {
      // some routers swallow the question, so a typed address gets the file without asking
      if (host || typed) {
        await send(host ?? typed, data, { port: ports.menu, signal, tell });
        return { host: host ?? typed, version };
      }
    } catch (e) {
      if (e.why !== "nobody") throw e;
    }
    gone();
  }
  throw new Trouble("nobody");
}

// the window's side of it, the same in eff1gy, arca and bytte. a new one takes over from one that's still going
function answerInstalls(ipcMain, electronNet) {
  let installing = null;
  ipcMain.handle("link:install", async (e, hosts, typed) => {
    installing?.abort();
    const mine = (installing = new AbortController());
    const tell = (s) => mine.signal.aborted || e.sender.isDestroyed() || e.sender.send("link:installing", s);
    try {
      const done = await install({
        hosts: Array.isArray(hosts) ? hosts.map(String).slice(0, 8) : [],
        typed: String(typed ?? ""),
        get: (url, o) => electronNet.fetch(url, o),
        signal: mine.signal,
        tell,
      });
      return { ok: true, ...done };
    } catch (err) {
      return { ok: false, why: err.why ?? "lost" };
    } finally {
      if (installing === mine) installing = null;
    }
  });
  ipcMain.handle("link:stopInstall", () => installing?.abort());
}

module.exports = { install, answerInstalls, latest, ask, send, NAME };
