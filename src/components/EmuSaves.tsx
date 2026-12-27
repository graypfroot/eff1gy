import { useEffect, useState } from "react";
import { t } from "../lib/i18n";
import { desktop, type EmuSave } from "../desktop";
import { FORMATS, openSave } from "../lib";
import { Icon } from "./Icon";
import { Sprite } from "./Sprite";
import { stash } from "../stash";

interface Found extends EmuSave {
  game: string;
  trainer: string;
  lead: number;
}

const KEY = "emuFolders";
const SHOW = 8;

function ago(ms: number) {
  const min = Math.round((Date.now() - ms) / 60000);
  if (min < 1) return t("just now");
  if (min < 60) return t("{n} min ago", { n: min });
  if (min < 60 * 24) return t("{n} h ago", { n: Math.round(min / 60) });
  return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: min > 60 * 24 * 300 ? "numeric" : undefined });
}

const tail = (p: string) => p.split(/[\\/]/).slice(-2).join("/");

export function EmuSaves({ onOpen }: { onOpen: (path: string, emulator: string) => void }) {
  const [folders, setFolders] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const [found, setFound] = useState<Found[] | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    if (!desktop?.scanEmulators) return;
    let live = true;
    void (async () => {
      const out: Found[] = [];
      for (const c of await desktop.scanEmulators!(folders)) {
        if (!live) return;
        try {
          const f = await desktop.read(c.path);
          if (!FORMATS.some((x) => x.test(f.data))) continue;
          const s = await openSave(f.data, f.name);
          const lead = s.party.find((m) => !m.bad && !m.isEgg)?.species ?? 0;
          out.push({ ...c, game: s.game, trainer: s.trainer.name.trim(), lead });
        } catch {
          continue;
        }
        if (out.length >= 30) break;
      }
      if (live) setFound(out);
    })();
    return () => {
      live = false;
    };
  }, [folders]);

  if (!desktop?.scanEmulators) return null;

  const keep = (next: string[]) => {
    stash(KEY, JSON.stringify(next));
    setFolders(next);
  };
  const addFolder = async () => {
    const dir = await desktop!.pickFolder!();
    if (dir && !folders.includes(dir)) keep([...folders, dir]);
  };
  const shown = found && !all ? found.slice(0, SHOW) : found ?? [];

  return (
    <section className="emu" aria-label={t("Emulator saves")}>
      <div className="emu-head">
        <span>{t("Emulator saves")}</span>
        <button className="btn ghost sm" onClick={() => void addFolder()}><Icon name="plus" size={13} />{t("Add folder")}</button>
      </div>
      {found === null ? (
        <div className="emu-empty">{t("Looking…")}</div>
      ) : !found.length ? (
        <div className="emu-empty">{t("None found")}</div>
      ) : (
        <div className="emu-list">
          {shown.map((f) => (
            <button key={f.path} className="emu-row" title={f.path} onClick={() => onOpen(f.path, f.emulator)}>
              <span className="emu-lead">{f.lead ? <Sprite species={f.lead} /> : <Icon name="folder" size={16} />}</span>
              <span className="emu-name">
                <b>{f.game}</b>
                <span>{[f.trainer, f.emulator || tail(f.path)].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="emu-when">{ago(f.mtime)}</span>
            </button>
          ))}
          {found.length > SHOW && (
            <button className="emu-more" onClick={() => setAll(!all)}>{all ? t("Show fewer") : t("Show all {n}", { n: found.length })}</button>
          )}
        </div>
      )}
      {folders.length > 0 && (
        <div className="emu-folders">
          {folders.map((d) => (
            <span key={d} title={d}>
              {tail(d)}
              <button onClick={() => keep(folders.filter((x) => x !== d))} aria-label={`${t("Remove folder")}: ${tail(d)}`}><Icon name="x" size={11} /></button>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
