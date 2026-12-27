// eff1gy link over the internet, for the browser version. the console shows an 8 character code (and a qr code with it), and
// everything here comes from that code: which room on the relay, the key that seals every message, and the pass that lets
// this side in. the relay only ever sees sealed bytes, it limits wrong guesses, and the console asks before letting a phone in

export const RELAY = "https://arca.hourofjoy.wiki";
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const enc = new TextEncoder();
const dec = new TextDecoder();

export interface Remote {
  code: string;
  room: string;
  key: CryptoKey;
  pass: string;
  seq: number;
  base: string;
  kind: string;
}

export function cleanCode(input: string): string | null {
  const c = input.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return c.length === 8 && [...c].every((x) => ALPHABET.includes(x)) ? c : null;
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

async function mac(code: string, label: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode(code), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(label)));
}

export async function derive(code: string) {
  const raw = await mac(code, "eff1gy link key");
  return {
    room: hex(await mac(code, "eff1gy link room")).slice(0, 32),
    key: await crypto.subtle.importKey("raw", raw as Uint8Array<ArrayBuffer>, "AES-GCM", false, ["encrypt", "decrypt"]),
    pass: hex(await mac(code, "eff1gy link phone")),
  };
}

const aad = (r: Remote, dir: string) => enc.encode(`eff1gy link ${r.room} ${dir}`);

async function seal(r: Remote, data: Uint8Array) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: aad(r, "ask") }, r.key, data as Uint8Array<ArrayBuffer>));
  const out = new Uint8Array(12 + box.length);
  out.set(nonce);
  out.set(box, 12);
  return out;
}

async function unseal(r: Remote, box: Uint8Array) {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: box.slice(0, 12), additionalData: aad(r, "answer") }, r.key, box.slice(12)));
  } catch {
    throw new Error("The answer from the console didn't check out, so Eff1gy ignored it");
  }
}

async function http(r: Remote, path: string, init: RequestInit = {}) {
  let res: Response;
  try {
    res = await fetch(r.base + path, { ...init, headers: { authorization: `Bearer ${r.pass}`, ...(init.headers ?? {}) } });
  } catch {
    throw new Error("Couldn't reach the link relay");
  }
  if (res.status === 404 || res.status === 410) throw new Gone("The console isn't connected anymore. Open Eff1gy Link again and scan the new code");
  if (!res.ok && res.status !== 204) {
    const why = ((await res.json().catch(() => ({}))) as { error?: string }).error;
    throw new Error(why ? why.charAt(0).toUpperCase() + why.slice(1) : `The link relay said ${res.status}`);
  }
  return res;
}

class Gone extends Error {}

export async function connect(code: string, base = RELAY): Promise<Remote> {
  const clean = cleanCode(code);
  if (!clean) throw new Error("That isn't a link code. It's the 8 letters and numbers under the QR code on the console");
  const r: Remote = { code: clean, ...(await derive(clean)), seq: 0, base, kind: "" };
  try {
    r.kind = (await status(r)).kind;
  } catch (e) {
    throw e instanceof Gone ? new Error("No console is using that code. Check it against the one on the console") : e;
  }
  return r;
}

export async function status(r: Remote): Promise<{ online: boolean; kind: string }> {
  return (await http(r, `/v1/link/${r.room}`)).json();
}

// one request to the console and its answer. the sequence number only ever goes up, so an old request can't be replayed
async function ask(r: Remote, cmd: string, body?: Uint8Array, wait = 10 * 60_000): Promise<Uint8Array> {
  r.seq = Math.max(r.seq + 1, Date.now() * 1000);
  const seq = r.seq;
  const head = enc.encode(`${seq} ${cmd}\n`);
  const plain = new Uint8Array(head.length + (body?.length ?? 0));
  plain.set(head);
  if (body) plain.set(body, head.length);
  const { id } = (await (await http(r, `/v1/link/${r.room}/ask`, { method: "POST", body: (await seal(r, plain)) as Uint8Array<ArrayBuffer> })).json()) as { id: string };
  const until = Date.now() + wait;
  for (;;) {
    const res = await http(r, `/v1/link/${r.room}/answer/${id}`);
    if (res.status === 200) {
      const out = await unseal(r, new Uint8Array(await res.arrayBuffer()));
      const nl = out.indexOf(10);
      const line = dec.decode(out.subarray(0, nl < 0 ? out.length : nl));
      const m = /^(\d+) (OK (\d+)|ERR (.*))$/.exec(line);
      if (!m || m[1] !== String(seq)) throw new Error("The console answered something else, try again");
      if (m[4] !== undefined) throw new Error(m[4].charAt(0).toUpperCase() + m[4].slice(1));
      return out.subarray(nl + 1, nl + 1 + Number(m[3]));
    }
    if (Date.now() > until) throw new Error("The console didn't answer in time");
  }
}

const addr = (a: string) => String(a).replace(/[^0-9a-fA-F]/g, "").slice(0, 16) || "0";
const sum = async (data: Uint8Array) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>)));
const json = <T>(b: Uint8Array) => JSON.parse(dec.decode(b)) as T;
// the sum of what should be on the console now. older consoles just ignore it
const was = (sum?: string) => (sum && /^[0-9a-f]{64}$/.test(sum) ? ` ${sum}` : "");

// switch saves can be bigger than the relay passes along at once, so they go in pieces. the console only writes once it
// has all of them and the checksum over the whole save fits, and the same goes for reading one here
const PIECE = 1536 * 1024;
const MAX_SAVE = 32 * 1024 * 1024;

async function getPieces(r: Remote, id: string, media: number) {
  const [size, want] = dec.decode(await ask(r, `OPEN ${id} ${media}`)).split(" ");
  const total = Number(size);
  if (!Number.isInteger(total) || total <= 0 || total > MAX_SAVE) throw new Error("The console sent a save Eff1gy can't make sense of");
  const out = new Uint8Array(total);
  for (let at = 0; at < total; at += PIECE) {
    const len = Math.min(PIECE, total - at);
    const part = await ask(r, `PIECE ${at} ${len}`);
    if (part.length !== len) throw new Error("Part of the save went missing, try again");
    out.set(part, at);
  }
  if ((await sum(out)) !== want) throw new Error("The save got changed on the way, try again");
  return out;
}

async function putPieces(r: Remote, id: string, media: number, data: Uint8Array, before?: string) {
  await ask(r, `STAGE ${data.length}`);
  for (let at = 0; at < data.length; at += PIECE) await ask(r, `FILL ${at}`, data.subarray(at, at + PIECE));
  await ask(r, `PUTS ${id} ${media} ${data.length} ${await sum(data)}${was(before)}`);
  return true;
}

export const remote = {
  list: async (r: Remote) => json<{ id: string; media: number; size: number; name: string; user?: string; file?: string }[]>(await ask(r, "LIST")),
  get: (r: Remote, id: string, media: number) => (r.kind === "Switch" ? getPieces(r, id, media) : ask(r, `GET ${id} ${media}`)),
  put: async (r: Remote, id: string, media: number, data: Uint8Array, before?: string) => {
    if (r.kind === "Switch") return putPieces(r, id, media, data, before);
    await ask(r, `PUT ${id} ${media} ${data.length} ${await sum(data)}${was(before)}`, data);
    return true;
  },
  game: async (r: Remote) => json<{ app: string; name: string }>(await ask(r, "GAME")),
  scan: async (r: Remote, stride: number, end: number, min: number) =>
    json<{ addr: string; count: number }[]>(await ask(r, `SCAN ${(stride >>> 0).toString(16)} ${(end >>> 0).toString(16)} ${min >>> 0}`)),
  read: (r: Remote, at: string, size: number) => ask(r, `READ ${addr(at)} ${size >>> 0}`),
  write: async (r: Remote, at: string, data: Uint8Array, before?: string) => {
    await ask(r, `WRITE ${addr(at)} ${data.length} ${await sum(data)}${was(before)}`, data);
    return true;
  },
};
