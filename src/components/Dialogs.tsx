import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { UpdateStatus } from "../desktop";
import { PARTY, type Loc, type Mon, type SaveFile } from "../lib";
import { applyBatch, type BatchOps } from "../lib/batch";
import type { PokerusState } from "../lib/pokerus";
import { check, type Issue, type Learnsets } from "../lib/check";
import { Icon } from "./Icon";
import { Sprite } from "./Sprite";
import { formName, matches } from "./Storage";
import { Check, Num, Seg } from "./controls";

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className={"sheet" + (wide ? " wide" : "")} role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="btn ghost icon sm" onClick={onClose}><Icon name="x" size={15} /></button>
        </header>
        {children}
      </div>
    </div>
  );
}

type Scope = "box" | "boxes" | "party" | "all";

interface BatchProps {
  save: SaveFile;
  box: number;
  filter: string;
  onApply: (count: number) => void;
  onClose: () => void;
}

export function BatchDialog({ save, box, filter, onApply, onClose }: BatchProps) {
  const [scope, setScope] = useState<Scope>("box");
  const [onlyMatches, setOnlyMatches] = useState(!!filter);
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [level, setLevel] = useState(100);
  const [friendship, setFriendship] = useState(255);
  const [shiny, setShiny] = useState<"on" | "off">("on");
  const [rus, setRus] = useState<PokerusState>("infected");
  const flip = (k: string) => (v: boolean) => setOn((o) => ({ ...o, [k]: v }));

  const mons = useMemo(() => {
    const list: Mon[] = [];
    if (scope === "party" || scope === "all") list.push(...save.party);
    const boxes = scope === "box" ? [save.boxes[box]] : scope === "party" ? [] : save.boxes;
    for (const b of boxes) for (const m of b.slots) if (m) list.push(m);
    return list.filter((m) => !m.bad && !m.isEgg && (!onlyMatches || matches(save, m, filter)));
  }, [save, scope, box, onlyMatches, filter]);

  const ops: BatchOps = {
    maxIvs: on.maxIvs, clearEvs: on.clearEvs, maxPP: on.maxPP, removeItems: on.removeItems, claim: on.claim,
    level: on.level ? level : undefined,
    friendship: on.friendship ? friendship : undefined,
    shiny: on.shiny ? shiny === "on" : undefined,
    pokerus: on.pokerus ? rus : undefined,
  };
  const any = Object.values(on).some(Boolean);
  const gb = save.has("gbStats");

  return (
    <Dialog title="Batch Edit" onClose={onClose}>
      <div className="sheet-body">
        <Seg<Scope> value={scope} onChange={setScope} options={[
          { id: "box", label: "This box" }, { id: "boxes", label: "All boxes" }, { id: "party", label: "Party" }, { id: "all", label: "Everything" },
        ]} />
        {filter && <Check value={onlyMatches} onChange={setOnlyMatches}>Only Pokémon matching “{filter}”</Check>}
        <div className="options">
          <Check value={!!on.maxIvs} onChange={flip("maxIvs")}>Max {gb ? "DVs" : "IVs"}</Check>
          <Check value={!!on.clearEvs} onChange={flip("clearEvs")}>Clear {gb ? "stat experience" : "EVs"}</Check>
          <div className="row">
            <Check value={!!on.level} onChange={flip("level")}>Set level</Check>
            <span style={{ flex: 1 }} />
            <Num className="narrow" value={level} min={1} max={100} disabled={!on.level} onChange={setLevel} />
          </div>
          {save.has("friendship") && (
            <div className="row">
              <Check value={!!on.friendship} onChange={flip("friendship")}>Set friendship</Check>
              <span style={{ flex: 1 }} />
              <Num className="narrow" value={friendship} max={255} disabled={!on.friendship} onChange={setFriendship} />
            </div>
          )}
          {save.gen >= 2 && (
            <div className="row">
              <Check value={!!on.shiny} onChange={flip("shiny")}>Shiny</Check>
              <span style={{ flex: 1 }} />
              <Seg value={shiny} onChange={setShiny} options={[{ id: "on", label: "Make" }, { id: "off", label: "Remove" }]} />
            </div>
          )}
          {save.has("pokerus") && (
            <div className="row">
              <Check value={!!on.pokerus} onChange={flip("pokerus")}>Pokérus</Check>
              <span style={{ flex: 1 }} />
              <Seg<PokerusState> value={rus} onChange={setRus} options={[{ id: "infected", label: "Infect" }, { id: "cured", label: "Cured" }, { id: "none", label: "Remove" }]} />
            </div>
          )}
          <Check value={!!on.maxPP} onChange={flip("maxPP")}>Max PP Ups</Check>
          {save.has("item") && <Check value={!!on.removeItems} onChange={flip("removeItems")}>Remove held items</Check>}
          <Check value={!!on.claim} onChange={flip("claim")}>Make {save.trainer.name || "me"} the original trainer</Check>
        </div>
      </div>
      <footer>
        <span className="count">{mons.length} Pokémon</span>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!any || !mons.length} onClick={() => onApply(applyBatch(save, mons, ops))}>Apply</button>
      </footer>
    </Dialog>
  );
}

interface CheckProps {
  save: SaveFile;
  learn: Learnsets | null;
  onJump: (loc: Loc) => void;
  onClose: () => void;
  seriousOnly?: boolean;
}

export function CheckDialog({ save, learn, onJump, onClose, seriousOnly }: CheckProps) {
  const { total, rows } = useMemo(() => {
    const found: { m: Mon; loc: Loc; issues: Issue[] }[] = [];
    let n = 0;
    for (const [m, loc] of save.all()) {
      n++;
      const issues = check(save, m, learn).filter((i) => i.severe || !seriousOnly);
      if (issues.length) found.push({ m, loc, issues });
    }
    return { total: n, rows: found };
  }, [save, learn, seriousOnly]);

  return (
    <Dialog title="Legality Check" onClose={onClose} wide>
      <div className={"verdict-line " + (rows.length ? "bad" : "ok")}>
        <Icon name={rows.length ? "alert" : "check"} size={16} />
        {rows.length ? `${rows.length} of ${total} Pokémon have problems` : `No problems found in ${total} Pokémon`}
      </div>
      <div className="report">
        {rows.map(({ m, loc, issues }) => (
          <button key={`${loc.box}-${loc.index}`} className="report-row" onClick={() => onJump(loc)}>
            <Sprite species={m.species} form={formName(save, m)} shiny={!m.bad && save.isShiny(m)} egg={m.isEgg} bad={m.bad} />
            <span className="who">
              <b>{m.bad ? "Unreadable" : m.nickname || save.data.species[m.species]?.n}</b>
              <small>{loc.box === PARTY ? "Party" : save.boxes[loc.box].name.trim() || `Box ${loc.box + 1}`} · slot {loc.index + 1}</small>
            </span>
            <span className="why">
              {issues.map((i) => <span key={i.text} className={i.severe ? "sev" : ""}>{i.text}</span>)}
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

export interface LegalFix {
  loc: Loc;
  before: Mon;
  after: Mon;
  fixed: string[];
}

interface LegalProps {
  save: SaveFile;
  fixes: LegalFix[];
  left: number;
  onRevert: (fix: LegalFix, undo: boolean) => void;
  onJump: (loc: Loc) => void;
  onClose: () => void;
}

export function LegalizeDialog({ save, fixes, left, onRevert, onJump, onClose }: LegalProps) {
  const [undone, setUndone] = useState<Set<LegalFix>>(new Set());
  const toggle = (fix: LegalFix) => {
    const undo = !undone.has(fix);
    onRevert(fix, undo);
    setUndone((s) => {
      const next = new Set(s);
      if (undo) next.add(fix);
      else next.delete(fix);
      return next;
    });
  };
  const kept = fixes.length - undone.size;
  const where = (loc: Loc) => `${loc.box === PARTY ? "Party" : save.boxes[loc.box].name.trim() || `Box ${loc.box + 1}`} · slot ${loc.index + 1}`;

  return (
    <Dialog title="Make Legal" onClose={onClose} wide>
      <div className="verdict-line ok">
        <Icon name="check" size={16} />
        {kept === fixes.length ? `Fixed ${kept} Pokémon` : `Fixed ${kept} of ${fixes.length} Pokémon`}
      </div>
      <div className="report">
        {fixes.map((fix) => {
          const m = fix.after;
          const off = undone.has(fix);
          return (
            <div key={`${fix.loc.box}-${fix.loc.index}`} className={"report-row fix-row" + (off ? " off" : "")}>
              <button className="jump" onClick={() => onJump(fix.loc)}>
                <Sprite species={m.species} form={formName(save, m)} shiny={save.isShiny(m)} egg={m.isEgg} />
                <span className="who">
                  <b>{m.nickname || save.data.species[m.species]?.n}</b>
                  <small>{where(fix.loc)}</small>
                </span>
              </button>
              <span className="why">
                {fix.fixed.map((t) => <span key={t}>{t}</span>)}
              </span>
              <button className="btn sm" onClick={() => toggle(fix)}>{off ? "Redo" : "Undo"}</button>
            </div>
          );
        })}
      </div>
      <footer>
        <span className="count">{left > 0 ? `${left} couldn't be fixed automatically` : ""}</span>
        {undone.size < fixes.length && (
          <button className="btn" onClick={() => fixes.filter((f) => !undone.has(f)).forEach(toggle)}>Undo all</button>
        )}
        <button className="btn primary" onClick={onClose}>Done</button>
      </footer>
    </Dialog>
  );
}

interface UpdateProps {
  status: UpdateStatus | null;
  version: string;
  onCheck: () => void;
  onInstall: () => void;
  onClose: () => void;
}

export function UpdateDialog({ status, version, onCheck, onInstall, onClose }: UpdateProps) {
  const [spin, setSpin] = useState(false);
  useEffect(() => {
    if (!spin) return;
    const t = setTimeout(() => setSpin(false), 1200);
    return () => clearTimeout(t);
  }, [spin]);

  const state = spin && status?.state !== "downloading" && status?.state !== "ready" ? "checking" : status?.state ?? "idle";
  const check = () => {
    setSpin(true);
    onCheck();
  };

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog updater">
        <img src="./icon.png" alt="" />
        <h2>Eff<i>1</i>gy</h2>
        {version && <p>Version {version}</p>}
        <div className="update-state">
          {state === "checking" && (
            <>
              <svg className="spinner" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" /></svg>
              <span>Checking for updates</span>
            </>
          )}
          {state === "downloading" && (
            <>
              <svg className="spinner" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" /></svg>
              <span>Downloading {status?.version ?? "update"}{status?.percent ? ` · ${status.percent}%` : ""}</span>
              <div className="bar"><i style={{ width: `${status?.percent ?? 0}%` }} /></div>
            </>
          )}
          {state === "current" && <span className="good"><Icon name="check" size={18} />You're up to date</span>}
          {state === "ready" && <span className="good"><Icon name="check" size={18} />Version {status?.version} is ready to install</span>}
          {state === "available" && <span className="good"><Icon name="check" size={18} />Version {status?.version} is out</span>}
          {state === "error" && <span className="bad"><Icon name="alert" size={18} />{status?.message || "Couldn't check for updates"}</span>}
          {state === "unavailable" && <span>Updates only work in the installed app</span>}
        </div>
        <div className="actions">
          {state === "ready" ? (
            <button className="btn primary" autoFocus onClick={onInstall}>Restart and update</button>
          ) : state === "available" ? (
            <button className="btn primary" autoFocus onClick={onInstall}>Download</button>
          ) : (
            <button className="btn primary" autoFocus disabled={state === "checking" || state === "downloading"} onClick={check}>
              {state === "current" || state === "error" ? "Check again" : "Check for updates"}
            </button>
          )}
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
