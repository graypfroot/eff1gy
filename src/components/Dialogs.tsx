import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useModal } from "../focus";
import { said, t } from "../lib/i18n";
import type { UpdateStatus } from "../desktop";
import { PARTY, type Loc, type Mon, type SaveFile } from "../lib";
import { applyBatch, type BatchOps } from "../lib/batch";
import type { DexOptions } from "../lib/livingdex";
import type { PokerusState } from "../lib/pokerus";
import { check, type Issue, type Learnsets } from "../lib/check";
import { Icon } from "./Icon";
import { Sprite } from "./Sprite";
import { boxLabel, formName, matches } from "./Storage";
import { Check, Num, Seg } from "./controls";

const stack: object[] = [];

export function useEscape(onClose: () => void) {
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    const me = {};
    stack.push(me);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || stack[stack.length - 1] !== me) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      stack.splice(stack.indexOf(me), 1);
    };
  }, []);
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEscape(onClose);
  const ref = useModal<HTMLDivElement>();
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} className={"sheet" + (wide ? " wide" : "")} role="dialog" aria-modal aria-label={title}>
        <header role="none">
          <h2>{title}</h2>
          <button className="btn ghost icon sm" aria-label={t("Close")} onClick={onClose}><Icon name="x" size={15} /></button>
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
    <Dialog title={t("Batch Edit")} onClose={onClose}>
      <div className="sheet-body">
        <Seg<Scope> label={t("Batch Edit")} value={scope} onChange={setScope} options={[
          { id: "box", label: t("This box") }, { id: "boxes", label: t("All boxes") }, { id: "party", label: t("Party") }, { id: "all", label: t("Everything") },
        ]} />
        {filter && <Check value={onlyMatches} onChange={setOnlyMatches}>{t("Only Pokémon matching “{filter}”", { filter })}</Check>}
        <div className="options">
          <Check value={!!on.maxIvs} onChange={flip("maxIvs")}>{gb ? t("Max DVs") : t("Max IVs")}</Check>
          <Check value={!!on.clearEvs} onChange={flip("clearEvs")}>{gb ? t("Clear stat experience") : t("Clear EVs")}</Check>
          <div className="row">
            <Check value={!!on.level} onChange={flip("level")}>{t("Set level")}</Check>
            <span style={{ flex: 1 }} />
            <Num label={t("Level")} className="narrow" value={level} min={1} max={100} disabled={!on.level} onChange={setLevel} />
          </div>
          {save.has("friendship") && (
            <div className="row">
              <Check value={!!on.friendship} onChange={flip("friendship")}>{t("Set friendship")}</Check>
              <span style={{ flex: 1 }} />
              <Num label={t("Friendship")} className="narrow" value={friendship} max={255} disabled={!on.friendship} onChange={setFriendship} />
            </div>
          )}
          {save.gen >= 2 && (
            <div className="row">
              <Check value={!!on.shiny} onChange={flip("shiny")}>{t("Shiny")}</Check>
              <span style={{ flex: 1 }} />
              <Seg label={t("Shiny")} value={shiny} onChange={setShiny} options={[{ id: "on", label: t("Make") }, { id: "off", label: t("Remove") }]} />
            </div>
          )}
          {save.has("pokerus") && (
            <div className="row">
              <Check value={!!on.pokerus} onChange={flip("pokerus")}>{t("Pokérus")}</Check>
              <span style={{ flex: 1 }} />
              <Seg<PokerusState> label={t("Pokérus")} value={rus} onChange={setRus} options={[{ id: "infected", label: t("Infect") }, { id: "cured", label: t("Cured") }, { id: "none", label: t("Remove") }]} />
            </div>
          )}
          <Check value={!!on.maxPP} onChange={flip("maxPP")}>{t("Max PP Ups")}</Check>
          {save.has("item") && <Check value={!!on.removeItems} onChange={flip("removeItems")}>{t("Remove held items")}</Check>}
          <Check value={!!on.claim} onChange={flip("claim")}>{t("Make {name} the original trainer", { name: save.trainer.name || t("me") })}</Check>
        </div>
      </div>
      <footer role="none">
        <span className="count">{mons.length} {t("Pokémon")}</span>
        <button className="btn" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn primary" disabled={!any || !mons.length} onClick={() => onApply(applyBatch(save, mons, ops))}>{t("Apply")}</button>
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
    <Dialog title={t("Legality Check")} onClose={onClose} wide>
      <div className={"verdict-line " + (rows.length ? "bad" : "ok")}>
        <Icon name={rows.length ? "alert" : "check"} size={16} />
        {rows.length ? t("{n} of {total} Pokémon have problems", { n: rows.length, total }) : t("No problems found in {total} Pokémon", { total })}
      </div>
      <div className="report">
        {rows.map(({ m, loc, issues }) => (
          <button key={`${loc.box}-${loc.index}`} className="report-row" onClick={() => onJump(loc)}>
            <Sprite species={m.species} form={formName(save, m)} shiny={!m.bad && save.isShiny(m)} egg={m.isEgg} bad={m.bad} />
            <span className="who">
              <b>{m.bad ? t("Unreadable") : m.nickname || save.data.species[m.species]?.n}</b>
              <small>{t("{box} · slot {n}", { box: loc.box === PARTY ? t("Party") : boxLabel(save, loc.box), n: loc.index + 1 })}</small>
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
  still: string[];
}

export interface Stuck {
  loc: Loc;
  mon: Mon;
  issues: string[];
}

interface LegalProps {
  save: SaveFile;
  fixes: LegalFix[];
  stuck: Stuck[];
  left: number;
  onRevert: (fix: LegalFix, undo: boolean) => void;
  onJump: (loc: Loc) => void;
  onClose: () => void;
}

export function LegalizeDialog({ save, fixes, stuck, left, onRevert, onJump, onClose }: LegalProps) {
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
  const where = (loc: Loc) => t("{box} · slot {n}", { box: loc.box === PARTY ? t("Party") : boxLabel(save, loc.box), n: loc.index + 1 });

  return (
    <Dialog title={t("Make Legal")} onClose={onClose} wide>
      {fixes.length ? (
        <div className="verdict-line ok">
          <Icon name="check" size={16} />
          {kept === fixes.length ? t("Fixed {n} Pokémon", { n: kept }) : t("Fixed {n} of {total} Pokémon", { n: kept, total: fixes.length })}
        </div>
      ) : (
        <div className="verdict-line bad">
          <Icon name="alert" size={16} />
          {t("{n} Pokémon can't be fixed automatically", { n: left })}
        </div>
      )}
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
                {fix.fixed.map((t) => <span key={t}><Icon name="check" size={12} />{t}</span>)}
                {fix.still.map((t) => <span key={t} className="still"><Icon name="alert" size={12} />{t}</span>)}
              </span>
              <button className="btn sm" aria-label={`${off ? t("Redo") : t("Undo")}: ${m.nickname || save.data.species[m.species]?.n}`} onClick={() => toggle(fix)}>{off ? t("Redo") : t("Undo")}</button>
            </div>
          );
        })}
        {stuck.map(({ loc, mon: m, issues }) => (
          <div key={`s${loc.box}-${loc.index}`} className="report-row fix-row">
            <button className="jump" onClick={() => onJump(loc)}>
              <Sprite species={m.species} form={formName(save, m)} shiny={save.isShiny(m)} egg={m.isEgg} />
              <span className="who">
                <b>{m.nickname || save.data.species[m.species]?.n}</b>
                <small>{where(loc)}</small>
              </span>
            </button>
            <span className="why">
              {issues.map((t) => <span key={t} className="still"><Icon name="alert" size={12} />{t}</span>)}
            </span>
            <span />
          </div>
        ))}
      </div>
      <footer role="none">
        <span className="count">{left > 0 && fixes.length ? t("{n} Pokémon can't be fixed automatically", { n: left }) : ""}</span>
        {undone.size < fixes.length && (
          <button className="btn" onClick={() => fixes.filter((f) => !undone.has(f)).forEach(toggle)}>{t("Undo all")}</button>
        )}
        <button className="btn primary" onClick={onClose}>{t("Done")}</button>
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

  useEscape(onClose);
  const ref = useModal<HTMLDivElement>();
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} className="dialog updater" role="dialog" aria-modal aria-label={t("Check for updates")}>
        <img src="./icon.png" alt="" />
        <h2>Eff<i>1</i>gy</h2>
        {version && <p>{t("Version {version}", { version })}</p>}
        <div className="update-state" role="status">
          {state === "checking" && (
            <>
              <svg className="spinner" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" /></svg>
              <span>{t("Checking for updates")}</span>
            </>
          )}
          {state === "downloading" && (
            <>
              <svg className="spinner" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" /></svg>
              <span>{t("Downloading {version}", { version: status?.version ?? t("update") })}{status?.percent ? ` · ${status.percent}%` : ""}</span>
              <div className="bar"><i style={{ width: `${status?.percent ?? 0}%` }} /></div>
            </>
          )}
          {state === "current" && <span className="good"><Icon name="check" size={18} />{t("You're up to date")}</span>}
          {state === "ready" && <span className="good"><Icon name="check" size={18} />{t("Version {version} is ready to install", { version: status?.version ?? "" })}</span>}
          {state === "available" && <span className="good"><Icon name="check" size={18} />{t("Version {version} is out", { version: status?.version ?? "" })}</span>}
          {state === "error" && <span className="bad"><Icon name="alert" size={18} />{status?.message ? said(status.message) : t("Couldn't check for updates")}</span>}
          {state === "unavailable" && <span>{t("Updates only work in the installed app")}</span>}
        </div>
        <div className="actions">
          {state === "ready" ? (
            <button className="btn primary" autoFocus onClick={onInstall}>{t("Restart and update")}</button>
          ) : state === "available" ? (
            <button className="btn primary" autoFocus onClick={onInstall}>{t("Download")}</button>
          ) : (
            <button className="btn primary" autoFocus disabled={state === "checking" || state === "downloading"} onClick={check}>
              {state === "current" || state === "error" ? t("Check again") : t("Check for updates")}
            </button>
          )}
          <button className="btn" onClick={onClose}>{t("Close")}</button>
        </div>
      </div>
    </div>
  );
}

export function ShowdownDialog({ onImport, onClose }: { onImport: (text: string, legal: boolean) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [legal, setLegal] = useState(true);
  return (
    <Dialog title={t("Import Showdown Sets")} onClose={onClose} wide>
      <div className="sheet-body">
        <textarea className="field showdown" aria-label={t("Paste one or more sets")} autoFocus spellCheck={false} value={text} placeholder={t("Paste one or more sets")} onChange={(e) => setText(e.target.value)} />
        <Check value={legal} onChange={setLegal}>{t("Make legal after importing")}</Check>
      </div>
      <footer role="none">
        <button className="btn" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn primary" disabled={!text.trim()} onClick={() => onImport(text, legal)}>{t("Import")}</button>
      </footer>
    </Dialog>
  );
}

export function LivingDexDialog({ onRun, onClose }: { onRun: (opts: DexOptions) => void; onClose: () => void }) {
  const [opts, setOpts] = useState<DexOptions>({ forms: false, shiny: false, missingOnly: true, keepIllegal: false, level: 50 });
  const flip = (k: keyof DexOptions) => (v: boolean) => setOpts((o) => ({ ...o, [k]: v }));
  return (
    <Dialog title={t("Fill Living Dex")} onClose={onClose}>
      <div className="sheet-body batch">
        <div className="options">
        <Check value={opts.missingOnly} onChange={flip("missingOnly")}>{t("Only ones I don't have")}</Check>
        <Check value={opts.forms} onChange={flip("forms")}>{t("Every form")}</Check>
        <Check value={opts.shiny} onChange={flip("shiny")}>{t("Shiny")}</Check>
        <Check value={opts.keepIllegal} onChange={flip("keepIllegal")}>{t("Keep ones that can't be made legal")}</Check>
        <div className="row">
          <span>{t("Level")}</span>
          <span style={{ flex: 1 }} />
          <Num label={t("Level")} className="narrow" value={opts.level} min={1} max={100} onChange={(level) => setOpts((o) => ({ ...o, level }))} />
        </div>
        </div>
      </div>
      <footer role="none">
        <button className="btn" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn primary" onClick={() => onRun(opts)}>{t("Fill")}</button>
      </footer>
    </Dialog>
  );
}
