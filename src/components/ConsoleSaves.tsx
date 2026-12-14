import { useCallback, useEffect, useState } from "react";
import { desktop, type LinkConsole, type LinkSave } from "../desktop";
import { Icon } from "./Icon";

export interface LinkTarget extends LinkConsole {
  id: string;
  media: number;
  game: string;
  file?: string;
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
const nameOf = (s: LinkSave) => (s.media === 3 ? DS[s.id.slice(0, 3)] : GAMES[s.id.toUpperCase()]) ?? s.name.replace(/^Pok[eé]mon:? /, "");
const mediaOf = (s: LinkSave) => (s.media === 4 ? s.user || "save" : s.media === 3 ? "DS game card" : s.media === 2 ? "game card" : "SD card");

export function ConsoleSaves({ onOpen }: { onOpen: (target: LinkTarget) => void }) {
  const [found, setFound] = useState<{ console: LinkConsole; saves: LinkSave[] }[] | null>(null);
  const [ip, setIp] = useState("");
  const [busy, setBusy] = useState(false);
  const [install, setInstall] = useState(false);

  const search = useCallback(async (extra: string[] = []) => {
    if (!desktop?.linkFind) return;
    setBusy(true);
    const remembered = JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[];
    const direct = [...remembered, ...extra];
    const lists = await Promise.all([desktop.linkFind(), direct.length ? desktop.linkFind(direct) : []]);
    const consoles = lists.flat();
    const unique = consoles.filter((c, i) => consoles.findIndex((d) => d.host === c.host) === i);
    const out: { console: LinkConsole; saves: LinkSave[] }[] = [];
    for (const c of unique) {
      const saves = await desktop.linkList!(c.host, c.port).catch(() => null);
      if (saves) out.push({ console: c, saves });
    }
    for (const host of extra) {
      if (!out.some((o) => o.console.host === host)) continue;
      localStorage.setItem(KEY, JSON.stringify([host, ...remembered.filter((h) => h !== host)].slice(0, 4)));
    }
    setFound(out);
    setBusy(false);
  }, []);

  useEffect(() => {
    void search();
  }, [search]);

  if (!desktop?.linkFind) return null;
  const rows = (found ?? []).flatMap(({ console: c, saves }) => saves.map((s) => ({ c, s })));

  return (
    <section className="emu">
      <div className="emu-head">
        <span>Consoles</span>
        <span className="emu-actions">
          <button className="btn ghost sm" onClick={() => setInstall(!install)}>Get Link</button>
          <button className="btn ghost sm" disabled={busy} onClick={() => void search()}>{busy ? "Looking…" : "Search again"}</button>
        </span>
      </div>
      {install && (
        <div className="link-install">
          <img src="./link-qr.png" alt="QR code that installs Eff1gy Link" />
          <div>
            <b>Install Eff1gy Link</b>
            <p>3DS: open FBI, then Remote Install, then Scan QR Code.</p>
            <p>Switch: put Eff1gy-Link.nro from the latest release in the switch folder on your SD card.</p>
            <p className="muted">Needs custom firmware on the console.</p>
          </div>
        </div>
      )}
      {found === null ? (
        <div className="emu-empty">Looking…</div>
      ) : !rows.length ? (
        <div className="emu-empty">None found. Open Eff1gy Link on your 3DS or Switch.</div>
      ) : (
        <div className="emu-list">
          {rows.map(({ c, s }) => (
            <button key={`${c.host}-${s.id}-${s.media}`} className="emu-row" onClick={() => onOpen({ ...c, id: s.id, media: s.media, game: nameOf(s), file: s.file })}>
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
        <input className="field" value={ip} placeholder="IP shown on your 3DS or Switch" spellCheck={false} onChange={(e) => setIp(e.target.value)} />
        <button className="btn sm" disabled={busy || !ip.trim()}>Connect</button>
      </form>
    </section>
  );
}
