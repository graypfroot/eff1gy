import { useCallback, useEffect, useState } from "react";
import { t } from "../lib/i18n";
import { desktop, type LinkConsole, type LinkSave } from "../desktop";
import { addRemote, dropRemote, keptRemote, links } from "../lib/link";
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

// the browser version can't reach a console on the wifi, so it goes through the link relay with the code the console shows
function RemoteSaves({ onOpen }: { onOpen: (target: LinkTarget) => void }) {
  const [con, setCon] = useState<LinkConsole | null>(null);
  const [saves, setSaves] = useState<LinkSave[] | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [waiting, setWaiting] = useState<string | null>(null);

  const go = useCallback(async (typed: string) => {
    setBusy(true);
    setError("");
    try {
      const c = await addRemote(typed);
      setCon(c);
      // the console asks before letting a new browser in, so say so if the answer takes more than a moment
      const hint = setTimeout(() => setWaiting(c.console), 800);
      try {
        setSaves(await links.list(c));
      } finally {
        clearTimeout(hint);
        setWaiting(null);
      }
      setCode("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setCon(null);
      setSaves(null);
    } finally {
      setBusy(false);
    }
  }, []);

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
    <section className="emu">
      <div className="emu-head">
        <span>{t("Console")}</span>
        {con && (
          <span className="emu-actions">
            <button className="btn ghost sm" disabled={busy} onClick={() => {
              dropRemote(con);
              setCon(null);
              setSaves(null);
            }}>{t("Disconnect")}</button>
            <button className="btn ghost sm" disabled={busy} onClick={() => void links.list(con).then(setSaves).catch((e: unknown) => setError(String(e instanceof Error ? e.message : e)))}>{busy ? t("Looking…") : t("Search again")}</button>
          </span>
        )}
      </div>
      {con && saves ? (
        saves.length ? (
          <div className="emu-list">
            {saves.map((s) => (
              <button key={`${s.id}-${s.media}`} className="emu-row" onClick={() => onOpen({ ...con, id: s.id, media: s.media, game: nameOf(s), file: s.file })}>
                <span className="emu-lead"><Icon name="box" size={18} /></span>
                <span className="emu-name">
                  <b>{nameOf(s)}</b>
                  <span>{con.console} · {mediaOf(s)} · {t("over the internet")}</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="emu-empty">{t("No saves on the {console}.", { console: con.console })}</div>
        )
      ) : (
        <form className="link-ip" onSubmit={(e) => {
          e.preventDefault();
          void go(code);
        }}>
          <input className="field" value={code} spellCheck={false} autoCapitalize="characters" placeholder={t("Code from Eff1gy Link (press Y on the console)")} onChange={(e) => setCode(e.target.value)} />
          <button className="btn sm" disabled={busy || !code.trim()}>{busy ? t("Connecting…") : t("Connect")}</button>
        </form>
      )}
      {waiting && <div className="emu-empty"><b>{t("Press A on your {console} to let this browser in.", { console: waiting })}</b></div>}
      {error && <div className="emu-empty" style={{ color: "var(--bad)" }}>{error}</div>}
    </section>
  );
}

export function ConsoleSaves({ onOpen }: { onOpen: (target: LinkTarget) => void }) {
  const [found, setFound] = useState<{ console: LinkConsole; saves: LinkSave[] }[] | null>(null);
  const [ip, setIp] = useState("");
  const [busy, setBusy] = useState(false);
  const [install, setInstall] = useState(false);
  const [locked, setLocked] = useState<LinkConsole[]>([]);
  const [typed, setTyped] = useState<Record<string, string>>({});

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
      for (const c of unique) {
        const saves = await desktop.linkList!(c.host, c.port, codes()[c.host]).catch((e: unknown) => {
          if (String(e).includes("wrong code")) needCode.push(c);
          return null;
        });
        if (saves) out.push({ console: c, saves });
      }
      setLocked(needCode);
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
  }, [search]);

  if (!desktop?.linkFind) return <RemoteSaves onOpen={onOpen} />;
  const rows = (found ?? []).flatMap(({ console: c, saves }) => saves.map((s) => ({ c, s })));

  return (
    <section className="emu">
      <div className="emu-head">
        <span>{t("Consoles")}</span>
        <span className="emu-actions">
          <button className="btn ghost sm" onClick={() => setInstall(!install)}>{t("Get Link")}</button>
          <button className="btn ghost sm" disabled={busy} onClick={() => void search()}>{busy ? t("Looking…") : t("Search again")}</button>
        </span>
      </div>
      {install && (
        <div className="link-install">
          <img src="./link-qr.png" alt={t("QR code that installs Eff1gy Link")} />
          <div>
            <b>{t("Install Eff1gy Link")}</b>
            <p>{t("3DS: open FBI, then Remote Install, then Scan QR Code.")}</p>
            <p>{t("Switch: put Eff1gy-Link.nro from the latest release in the switch folder on your SD card.")}</p>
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
            placeholder={t("Code shown on the {console} at {host}", { console: c.console, host: c.host })} onChange={(e) => setTyped({ ...typed, [c.host]: e.target.value })} />
          <button className="btn sm" disabled={busy || (typed[c.host] ?? "").trim().length !== 6}>{t("Pair")}</button>
        </form>
      ))}
      {found === null ? (
        <div className="emu-empty">{t("Looking…")}</div>
      ) : !rows.length ? (
        locked.length ? null : <div className="emu-empty">{t("None found. Open Eff1gy Link on your 3DS or Switch.")}</div>
      ) : (
        <div className="emu-list">
          {rows.map(({ c, s }) => (
            <button key={`${c.host}-${s.id}-${s.media}`} className="emu-row" onClick={() => onOpen({ ...c, id: s.id, media: s.media, game: nameOf(s), file: s.file, code: codes()[c.host] })}>
              <span className="emu-lead"><Icon name="box" size={18} /></span>
              <span className="emu-name">
                <b>{nameOf(s)}</b>
                <span>{c.console} · {mediaOf(s)} · {c.host}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      <form className="link-ip" onSubmit={(e) => { e.preventDefault(); if (ip.trim()) void search([ip.trim()]); }}>
        <input className="field" value={ip} placeholder={t("IP shown on your 3DS or Switch")} spellCheck={false} onChange={(e) => setIp(e.target.value)} />
        <button className="btn sm" disabled={busy || !ip.trim()}>{t("Connect")}</button>
      </form>
    </section>
  );
}
