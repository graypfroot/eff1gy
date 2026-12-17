import { useCallback, useEffect, useState } from "react";
import { t } from "../lib/i18n";
import { desktop, type Installing, type InstallTrouble, type LinkConsole, type LinkSave } from "../desktop";
import { addRemote, dropRemote, keptRemote, links } from "../lib/link";
import { cleanCode } from "../lib/remote-link";
import { Icon } from "./Icon";

export interface LinkTarget extends LinkConsole {
  id: string;
  media: number;
  game: string;
  file?: string;
  code?: string;
}

const GAMES: Record<string, string> = {
  "0004000000055D00": "X",
  "0004000000055E00": "Y",
  "000400000011C400": "Omega Ruby",
  "000400000011C500": "Alpha Sapphire",
  "0004000000164800": "Sun",
  "0004000000175E00": "Moon",
  "00040000001B5000": "Ultra Sun",
  "00040000001B5100": "Ultra Moon",
};

const DS: Record<string, string> = { ADA: "Diamond", APA: "Pearl", CPU: "Platinum" };
const KEY = "linkHosts";
const CODES = "linkCodes";
const codes = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(CODES) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
};
const nameOf = (s: LinkSave) => (s.media === 3 ? DS[s.id.slice(0, 3)] : GAMES[s.id.toUpperCase()]) ?? s.name.replace(/^Pok[eé]mon:? /, "");
const mediaOf = (s: LinkSave) => (s.media === 4 ? s.user || t("save") : s.media === 3 ? t("DS game card") : s.media === 2 ? t("game card") : t("SD card"));

// a console on the internet goes through the link relay, with the code it shows after y
function useRemote() {
  const [con, setCon] = useState<LinkConsole | null>(null);
  const [saves, setSaves] = useState<LinkSave[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [waiting, setWaiting] = useState<string | null>(null);

  const go = useCallback(async (typed: string) => {
    setBusy(true);
    setError("");
    try {
      const c = await addRemote(typed);
      setCon(c);
      // the console asks before letting a new one in, so say so if the answer takes more than a moment
      const hint = setTimeout(() => setWaiting(c.console), 800);
      try {
        setSaves(await links.list(c));
      } finally {
        clearTimeout(hint);
        setWaiting(null);
      }
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setCon(null);
      setSaves(null);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  const drop = () => {
    if (con) dropRemote(con);
    setCon(null);
    setSaves(null);
    setError("");
  };
  const again = () => con && links.list(con).then(setSaves).catch((e: unknown) => setError(String(e instanceof Error ? e.message : e)));

  return { con, saves, busy, error, waiting, go, drop, again };
}

function SaveRow({ title, about, onClick }: { title: string; about: string; onClick: () => void }) {
  return (
    <button className="emu-row" onClick={onClick}>
      <span className="emu-lead"><Icon name="box" size={18} /></span>
      <span className="emu-name">
        <b>{title}</b>
        <span>{about}</span>
      </span>
    </button>
  );
}

const overNet = (c: LinkConsole, s: LinkSave) => `${c.console} · ${mediaOf(s)} · ${t("over the internet")}`;

// the browser version can't reach a console on the wifi, so there it's always the code
function RemoteSaves({ onOpen }: { onOpen: (target: LinkTarget) => void }) {
  const { con, saves, busy, error, waiting, go, drop, again } = useRemote();
  const [code, setCode] = useState("");

  // scanning the qr code on the console opens this page with the code after the #, which never gets sent anywhere
  useEffect(() => {
    const m = /[#&]link=([0-9A-Za-z-]+)/.exec(location.hash);
    if (m) {
      history.replaceState(null, "", location.pathname + location.search);
      void go(m[1]);
      return;
    }
    const kept = keptRemote();
    if (kept) void go(kept);
  }, [go]);

  return (
    <section className="emu" aria-label={t("Console")}>
      <div className="emu-head">
        <span>{t("Console")}</span>
        {con && (
          <span className="emu-actions">
            <button className="btn ghost sm" disabled={busy} onClick={drop}>{t("Disconnect")}</button>
            <button className="btn ghost sm" disabled={busy} onClick={() => void again()}>{busy ? t("Looking…") : t("Search again")}</button>
          </span>
        )}
      </div>
      {con && saves ? (
        saves.length ? (
          <div className="emu-list">
            {saves.map((s) => (
              <SaveRow key={`${s.id}-${s.media}`} title={nameOf(s)} about={overNet(con, s)} onClick={() => onOpen({ ...con, id: s.id, media: s.media, game: nameOf(s), file: s.file })} />
            ))}
          </div>
        ) : (
          <div className="emu-empty">{t("No saves on the {console}.", { console: con.console })}</div>
        )
      ) : (
        <form className="link-ip" onSubmit={(e) => {
          e.preventDefault();
          void go(code).then((ok) => ok && setCode(""));
        }}>
          <input className="field" value={code} spellCheck={false} autoCapitalize="characters" placeholder={t("Code from Eff1gy Link (press Y on the console)")} aria-label={t("Code from Eff1gy Link (press Y on the console)")} onChange={(e) => setCode(e.target.value)} />
          <button className="btn sm" disabled={busy || !code.trim()}>{busy ? t("Connecting…") : t("Connect")}</button>
        </form>
      )}
      {waiting && <div className="emu-empty" role="status"><b>{t("Press A on your {console} to let this browser in.", { console: waiting })}</b></div>}
      {error && <div className="emu-empty" role="alert" style={{ color: "var(--bad)" }}>{error}</div>}
    </section>
  );
}

const TROUBLE: Record<InstallTrouble, () => string> = {
  download: () => t("Couldn't download Eff1gy Link. Are you online?"),
  nobody: () => t("Couldn't find your Switch. Press Y in the Homebrew Menu, or type its IP below."),
  lost: () => t("The Switch stopped answering. Press Y there again, then try once more."),
  full: () => t("The Switch's SD card is full."),
  refused: () => t("The Switch couldn't save the file."),
  stopped: () => "",
};

// the homebrew menu on a switch takes an app over the wifi while it waits after pressing y
function InstallSwitch({ typed, onDone }: { typed: string; onDone: (host: string) => void }) {
  const [at, setAt] = useState<Installing | null>(null);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);

  useEffect(() => desktop?.onLinkInstalling?.(setAt), []);
  useEffect(() => () => void desktop?.linkStopInstall?.(), []);

  const go = async () => {
    setNote(null);
    setAt({ stage: "getting" });
    const r = await desktop!.linkInstall!(JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[], typed);
    setAt(null);
    setNote(r.ok ? { text: t("Installed. It's opening on your Switch."), bad: false } : { text: TROUBLE[r.why](), bad: true });
    if (r.ok) onDone(r.host);
  };
  const doing = at && (at.stage === "getting" ? t("Downloading…") : at.stage === "waiting" ? t("Waiting for your Switch…") : t("Sending… {percent}%", { percent: at.percent ?? 0 }));

  return (
    <div className="link-send">
      {at ? (
        <button className="btn ghost sm" onClick={() => void desktop?.linkStopInstall?.()}>{t("Cancel")}</button>
      ) : (
        <button className="btn sm" onClick={() => void go()}>{t("Install on Switch")}</button>
      )}
      <span role="status" className={note?.bad ? "bad" : undefined}>{doing ?? note?.text}</span>
    </div>
  );
}

export function ConsoleSaves({ onOpen }: { onOpen: (target: LinkTarget) => void }) {
  const [found, setFound] = useState<{ console: LinkConsole; saves: LinkSave[] }[] | null>(null);
  const [ip, setIp] = useState("");
  const [busy, setBusy] = useState(false);
  const [install, setInstall] = useState(false);
  const [locked, setLocked] = useState<LinkConsole[]>([]);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [trouble, setTrouble] = useState("");
  const net = useRemote();
  const reach = net.go;

  const search = useCallback(async (extra: string[] = []) => {
    if (!desktop?.linkFind) return;
    setBusy(true);
    try {
      const remembered = JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[];
      const direct = [...remembered, ...extra];
      const lists = await Promise.all([desktop.linkFind(), direct.length ? desktop.linkFind(direct) : []]);
      const consoles = lists.flat();
      const unique = consoles.filter((c, i) => consoles.findIndex((d) => d.host === c.host) === i);
      const out: { console: LinkConsole; saves: LinkSave[] }[] = [];
      const needCode: LinkConsole[] = [];
      let wrong = "";
      for (const c of unique) {
        // asking without a code counts as a wrong guess over there, and five of those lock it
        if (!codes()[c.host]) {
          needCode.push(c);
          continue;
        }
        const saves = await desktop.linkList!(c.host, c.port, codes()[c.host]).catch((e: unknown) => {
          if (String(e).includes("wrong code")) needCode.push(c);
          if (String(e).includes("too many")) wrong = t("Too many wrong codes. Wait 5 minutes, then try again.");
          if (String(e).includes("too old")) wrong = t("The Eff1gy Link on your {console} is too old. Click Get Link to install the new one.", { console: c.console });
          return null;
        });
        if (saves) out.push({ console: c, saves });
      }
      setLocked(needCode);
      setTrouble(wrong);
      for (const host of extra) {
        if (!out.some((o) => o.console.host === host) && !needCode.some((c) => c.host === host)) continue;
        localStorage.setItem(KEY, JSON.stringify([host, ...remembered.filter((h) => h !== host)].slice(0, 4)));
      }
      setFound(out);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void search();
    const kept = desktop?.linkFind && keptRemote();
    if (kept) void reach(kept);
  }, [search, reach]);

  // an ip always has dots in it, a code never does
  const connect = () => {
    const at = ip.trim();
    const code = /link=([0-9a-z]+)/i.exec(at)?.[1] ?? (at.includes(".") ? null : cleanCode(at));
    if (code) void net.go(code).then((ok) => ok && setIp(""));
    else if (at) void search([at]);
  };

  if (!desktop?.linkFind) return <RemoteSaves onOpen={onOpen} />;
  const rows = (found ?? []).flatMap(({ console: c, saves }) => saves.map((s) => ({ c, s })));

  return (
    <section className="emu" aria-label={t("Consoles")}>
      <div className="emu-head">
        <span>{t("Consoles")}</span>
        <span className="emu-actions">
          <button className="btn ghost sm" aria-expanded={install} onClick={() => setInstall(!install)}>{t("Get Link")}</button>
          {net.con && <button className="btn ghost sm" disabled={net.busy} onClick={net.drop}>{t("Disconnect")}</button>}
          <button className="btn ghost sm" disabled={busy} onClick={() => {
            void search();
            void net.again();
          }}>{busy ? t("Looking…") : t("Search again")}</button>
        </span>
      </div>
      {install && (
        <div className="link-install">
          <img src="./link-qr.png" alt={t("QR code that installs Eff1gy Link")} />
          <div>
            <b>{t("Install Eff1gy Link")}</b>
            <p>{t("3DS: open FBI, then Remote Install, then Scan QR Code.")}</p>
            <p>{t("Switch: open the Homebrew Menu and press Y, then click Install on Switch.")}</p>
            {desktop.linkInstall && <InstallSwitch typed={ip.includes(".") ? ip.trim() : ""} onDone={(host) => setTimeout(() => void search([host]), 6000)} />}
            <p className="muted">{t("Needs custom firmware on the console.")}</p>
          </div>
        </div>
      )}
      {locked.map((c) => (
        <form key={c.host} className="link-ip" onSubmit={(e) => {
          e.preventDefault();
          localStorage.setItem(CODES, JSON.stringify({ ...codes(), [c.host]: (typed[c.host] ?? "").trim() }));
          void search([c.host]);
        }}>
          <input className="field" inputMode="numeric" maxLength={6} value={typed[c.host] ?? ""} spellCheck={false}
            placeholder={t("Code shown on the {console} at {host}", { console: c.console, host: c.host })} aria-label={t("Code shown on the {console} at {host}", { console: c.console, host: c.host })} onChange={(e) => setTyped({ ...typed, [c.host]: e.target.value })} />
          <button className="btn sm" disabled={busy || (typed[c.host] ?? "").trim().length !== 6}>{t("Pair")}</button>
        </form>
      ))}
      {net.con && net.saves && (net.saves.length ? (
        <div className="emu-list">
          {net.saves.map((s) => (
            <SaveRow key={`${s.id}-${s.media}`} title={nameOf(s)} about={overNet(net.con!, s)} onClick={() => onOpen({ ...net.con!, id: s.id, media: s.media, game: nameOf(s), file: s.file })} />
          ))}
        </div>
      ) : (
        <div className="emu-empty">{t("No saves on the {console}.", { console: net.con.console })}</div>
      ))}
      {found === null ? (
        <div className="emu-empty">{t("Looking…")}</div>
      ) : !rows.length ? (
        locked.length || net.con || trouble ? null : <div className="emu-empty">{t("None found. Open Eff1gy Link on your 3DS or Switch.")}</div>
      ) : (
        <div className="emu-list">
          {rows.map(({ c, s }) => (
            <SaveRow key={`${c.host}-${s.id}-${s.media}`} title={nameOf(s)} about={`${c.console} · ${mediaOf(s)} · ${c.host}`} onClick={() => onOpen({ ...c, id: s.id, media: s.media, game: nameOf(s), file: s.file, code: codes()[c.host] })} />
          ))}
        </div>
      )}
      {trouble && <div className="emu-empty" role="alert" style={{ color: "var(--bad)" }}>{trouble}</div>}
      {net.waiting && <div className="emu-empty" role="status"><b>{t("Press A on your {console} to let this PC in.", { console: net.waiting })}</b></div>}
      {net.error && <div className="emu-empty" role="alert" style={{ color: "var(--bad)" }}>{net.error}</div>}
      <form className="link-ip" onSubmit={(e) => { e.preventDefault(); connect(); }}>
        <input className="field" value={ip} placeholder={t("IP or internet code shown on your 3DS or Switch")} aria-label={t("IP or internet code shown on your 3DS or Switch")} spellCheck={false} onChange={(e) => setIp(e.target.value)} />
        <button className="btn sm" disabled={busy || net.busy || !ip.trim()}>{net.busy ? t("Connecting…") : t("Connect")}</button>
      </form>
    </section>
  );
}
