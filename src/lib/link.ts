import { desktop, type LinkConsole, type LinkSave } from "../desktop";
import { sha256 } from "./hash";
import { putSure } from "./put-sure";
import { connect, remote, status, type Remote } from "./remote-link";

// every eff1gy link call goes through here. a console on the same wifi goes through the desktop app like always, one
// connected over the internet goes through the relay. the rest of the app can't tell them apart

const sessions = new Map<string, Remote>();
const KEPT = "linkRemote";
const PREFIX = "relay:";

export const isRemote = (c: { host: string }) => c.host.startsWith(PREFIX);

function sessionOf(c: { host: string }) {
  const r = sessions.get(c.host.slice(PREFIX.length));
  if (!r) throw new Error("The console isn't connected anymore. Open Eff1gy Link again and scan the new code");
  return r;
}

// the code only lives as long as this tab, the console makes a new one every time link starts anyway
export async function addRemote(code: string): Promise<LinkConsole> {
  const r = await connect(code);
  sessions.set(r.room, r);
  sessionStorage.setItem(KEPT, r.code);
  const s = await status(r);
  return { host: PREFIX + r.room, port: 0, console: s.kind };
}

export const keptRemote = () => sessionStorage.getItem(KEPT);

export function dropRemote(c?: { host: string }) {
  if (c) sessions.delete(c.host.slice(PREFIX.length));
  sessionStorage.removeItem(KEPT);
}

export async function remoteOnline(c: { host: string }) {
  return (await status(sessionOf(c))).online;
}

type Target = LinkConsole & { code?: string };
type SaveTarget = Target & { id: string; media: number };

const sumOf = (d: Uint8Array) => Array.from(sha256(d), (x) => x.toString(16).padStart(2, "0")).join("");

// the sum of each save as it was opened, so the console can turn down a write over progress made since
const opened = new Map<string, string>();
const saveKey = (t: SaveTarget) => `${t.host} ${t.port} ${t.id} ${t.media}`;

// what the game held where link last read or wrote, so a live write can say what it expects to replace
const seen = new Map<string, { at: bigint; bytes: Uint8Array }[]>();
const gameKey = (c: Target) => `${c.host} ${c.port}`;
const where = (at: string) => BigInt(`0x${String(at).replace(/[^0-9a-fA-F]/g, "").slice(0, 16) || "0"}`);

function remember(c: Target, at: string, bytes: Uint8Array) {
  const from = where(at), to = from + BigInt(bytes.length);
  const kept = (seen.get(gameKey(c)) ?? []).filter((s) => s.at + BigInt(s.bytes.length) <= from || s.at >= to);
  seen.set(gameKey(c), [...kept, { at: from, bytes: bytes.slice() }]);
}

function spot(c: Target, at: string, size: number) {
  const from = where(at);
  for (const s of seen.get(gameKey(c)) ?? []) {
    const off = from - s.at;
    if (off >= 0n && off + BigInt(size) <= BigInt(s.bytes.length)) return { bytes: s.bytes, off: Number(off) };
  }
  return null;
}

const fetchSave = (t: SaveTarget): Promise<Uint8Array> => (isRemote(t) ? remote.get(sessionOf(t), t.id, t.media) : desktop!.linkGet!(t.host, t.port, t.id, t.media, t.code));

export const links = {
  canUse: (c: Target) => isRemote(c) || !!desktop?.linkGet,
  canLive: (c: Target) => isRemote(c) || !!desktop?.linkScan,
  list: (c: Target): Promise<LinkSave[]> => (isRemote(c) ? remote.list(sessionOf(c)) : desktop!.linkList!(c.host, c.port, c.code)),
  get: async (t: SaveTarget): Promise<Uint8Array> => {
    const data = await fetchSave(t);
    opened.set(saveKey(t), sumOf(data));
    return data;
  },
  put: async (t: SaveTarget, data: Uint8Array): Promise<boolean> => {
    const was = opened.get(saveKey(t));
    const send = () => (isRemote(t) ? remote.put(sessionOf(t), t.id, t.media, data, was) : desktop!.linkPut!(t.host, t.port, t.id, t.media, data, t.code, was));
    await putSure(send, () => fetchSave(t), data, undefined, was ? (now) => sumOf(now) === was : undefined);
    opened.set(saveKey(t), sumOf(data));
    return true;
  },
  game: (c: Target) => (isRemote(c) ? remote.game(sessionOf(c)) : desktop!.linkGame!(c.host, c.port, c.code)),
  scan: (c: Target, stride: number, end: number, min: number) =>
    isRemote(c) ? remote.scan(sessionOf(c), stride, end, min) : desktop!.linkScan!(c.host, c.port, stride, end, min, c.code),
  read: async (c: Target, at: string, size: number): Promise<Uint8Array> => {
    const bytes = await (isRemote(c) ? remote.read(sessionOf(c), at, size) : desktop!.linkRead!(c.host, c.port, at, size, c.code));
    remember(c, at, bytes);
    return bytes;
  },
  write: async (c: Target, at: string, data: Uint8Array): Promise<boolean> => {
    const hit = spot(c, at, data.length);
    const was = hit ? sumOf(hit.bytes.subarray(hit.off, hit.off + data.length)) : undefined;
    await (isRemote(c) ? remote.write(sessionOf(c), at, data, was) : desktop!.linkWrite!(c.host, c.port, at, data, c.code, was));
    hit?.bytes.set(data, hit.off);
    return true;
  },
};
