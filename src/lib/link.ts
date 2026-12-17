import { desktop, type LinkConsole, type LinkSave } from "../desktop";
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

export const links = {
  canUse: (c: Target) => isRemote(c) || !!desktop?.linkGet,
  canLive: (c: Target) => isRemote(c) || !!desktop?.linkScan,
  list: (c: Target): Promise<LinkSave[]> => (isRemote(c) ? remote.list(sessionOf(c)) : desktop!.linkList!(c.host, c.port, c.code)),
  get: (t: Target & { id: string; media: number }): Promise<Uint8Array> => (isRemote(t) ? remote.get(sessionOf(t), t.id, t.media) : desktop!.linkGet!(t.host, t.port, t.id, t.media, t.code)),
  put: (t: Target & { id: string; media: number }, data: Uint8Array): Promise<boolean> =>
    putSure(() => (isRemote(t) ? remote.put(sessionOf(t), t.id, t.media, data) : desktop!.linkPut!(t.host, t.port, t.id, t.media, data, t.code)), () => links.get(t), data),
  game: (c: Target) => (isRemote(c) ? remote.game(sessionOf(c)) : desktop!.linkGame!(c.host, c.port, c.code)),
  scan: (c: Target, stride: number, end: number, min: number) =>
    isRemote(c) ? remote.scan(sessionOf(c), stride, end, min) : desktop!.linkScan!(c.host, c.port, stride, end, min, c.code),
  read: (c: Target, at: string, size: number) => (isRemote(c) ? remote.read(sessionOf(c), at, size) : desktop!.linkRead!(c.host, c.port, at, size, c.code)),
  write: (c: Target, at: string, data: Uint8Array) => (isRemote(c) ? remote.write(sessionOf(c), at, data) : desktop!.linkWrite!(c.host, c.port, at, data, c.code)),
};
