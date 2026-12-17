import { useRef, useState } from "react";
import { HeldItem } from "./ItemIcon";
import { t } from "../lib/i18n";
import { PARTY, type Loc, type Mon, type SaveFile } from "../lib";
import { Icon } from "./Icon";
import { Sprite } from "./Sprite";

interface Props {
  save: SaveFile;
  box: number;
  setBox: (b: number) => void;
  sel: Loc | null;
  filter: string;
  onSelect: (loc: Loc) => void;
  onOpen?: (loc: Loc) => void;
  onMove: (from: Loc, to: Loc, copy: boolean) => void;
  onChange: () => void;
  onHover: (m: Mon | null) => void;
  flagged: (m: Mon) => boolean;
  onContext: (loc: Loc, x: number, y: number, byKeys: boolean) => void;
  lifted: Mon | null;
  onLetGo: () => void;
}

const DRAG = "application/x-eff1gy-slot";
const same = (a: Loc | null, b: Loc) => !!a && a.box === b.box && a.index === b.index;

const plainName = (name: string, i: number) => !name.trim() || name.trim() === `Box ${i + 1}`;
export const boxLabel = (save: SaveFile, i: number) => (plainName(save.boxes[i]?.name ?? "", i) ? t("Box {n}", { n: i + 1 }) : save.boxes[i].name.trim());
export const formName = (save: SaveFile, m: Mon) => (m.form && !m.bad ? save.info(m)?.n : undefined);

const IllegalMark = () => (
  <span className="flag" title={t("ILLEGAL")} aria-hidden>
    <span className="flag-dot">!</span>
    <small>{t("ILLEGAL")}</small>
  </span>
);

// what a screen reader says for a slot
export function slotName(save: SaveFile, m: Mon | null, flagged = false) {
  if (!m) return t("Empty");
  if (m.bad) return t("Unreadable");
  const name = save.info(m)?.n ?? save.data.species[m.species]?.n ?? `#${m.species}`;
  const shown = m.isEgg ? t("Egg") : m.nickname || name;
  const g = save.gender(m);
  return [
    shown, t("Lv. {level}", { level: m.level }), shown.toLowerCase() === name.toLowerCase() ? "" : name,
    g === "M" ? t("Male") : g === "F" ? t("Female") : "", save.isShiny(m) ? t("Shiny") : "",
    m.item > 0 && save.has("item") ? save.data.items.get(m.item) : "", flagged ? t("ILLEGAL") : "",
  ].filter(Boolean).join(", ");
}

export function matches(save: SaveFile, m: Mon | null, filter: string) {
  if (!filter) return true;
  if (!m || m.bad) return false;
  const q = filter.toLowerCase();
  return m.nickname.toLowerCase().includes(q) || (save.data.species[m.species]?.n ?? "").toLowerCase().includes(q);
}

export function Storage({ save, box, setBox, sel, filter, onSelect, onOpen, onMove, onChange, onHover, flagged, onContext, lifted, onLetGo }: Props) {
  const [over, setOver] = useState<Loc | null>(null);
  const count = save.boxes.length;
  const current = save.boxes[box];
  const cols = current.slots.length % 6 === 0 ? 6 : 5;
  const filled = current.slots.filter(Boolean).length;

  const wall = useRef<HTMLDivElement>(null);
  const party = useRef<HTMLDivElement>(null);
  const menuKey = useRef(false);
  const spot = sel?.box === box ? sel.index : 0;
  const partySpot = sel?.box === PARTY ? Math.min(sel.index, save.party.length) : 0;

  const slotProps = (loc: Loc, m: Mon | null) => ({
    "data-i": loc.index,
    "aria-label": slotName(save, m, !!m && flagged(m)) + (m && m === lifted ? `, ${t("Cut")}` : ""),
    tabIndex: loc.index === (loc.box === PARTY ? partySpot : spot) ? 0 : -1,
    draggable: !!m,
    onFocus: () => onHover(m),
    onBlur: () => onHover(null),
    onPointerDown: () => void (menuKey.current = false),
    onClick: () => {
      onSelect(loc);
      if (m) onOpen?.(loc);
    },
    onMouseEnter: () => onHover(m),
    onMouseLeave: () => onHover(null),
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      onSelect(loc);
      const r = e.currentTarget.getBoundingClientRect();
      const byKeys = menuKey.current;
      menuKey.current = false;
      onContext(loc, byKeys ? r.left + r.width / 2 : e.clientX, byKeys ? r.bottom : e.clientY, byKeys);
    },
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(DRAG, JSON.stringify(loc));
      e.dataTransfer.effectAllowed = "copyMove";
    },
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = e.ctrlKey || e.altKey ? "copy" : "move";
      if (!same(over, loc)) setOver(loc);
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => {
      setOver(null);
      const data = e.dataTransfer.getData(DRAG);
      if (!data) return;
      e.preventDefault();
      onMove(JSON.parse(data) as Loc, loc, e.ctrlKey || e.altKey);
    },
  });

  const arrows = (e: React.KeyboardEvent, where: number, wide: number, size: number, host: React.RefObject<HTMLDivElement | null>) => {
    menuKey.current = e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey);
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape" && lifted) return onLetGo();
    const turn = where === PARTY ? 0 : e.key === "PageDown" ? 1 : e.key === "PageUp" ? -1 : 0;
    const at = Number((e.target as HTMLElement).dataset.i ?? 0);
    const next = turn ? at : { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowUp: at - wide, ArrowDown: at + wide, Home: 0, End: size - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    if (next < 0 || next >= size) return;
    const to = where === PARTY ? PARTY : (box + turn + count) % count;
    if (turn) setBox(to);
    onSelect({ box: to, index: next });
    host.current?.querySelector<HTMLElement>(`[data-i="${next}"]`)?.focus();
  };

  const along = (e: React.KeyboardEvent<HTMLElement>) => {
    const to = { ArrowLeft: box - 1, ArrowRight: box + 1, Home: 0, End: count - 1 }[e.key];
    if (to === undefined || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    if (to < 0 || to >= count) return;
    setBox(to);
    (e.currentTarget.children[to] as HTMLElement).focus();
  };

  return (
    <div className="storage">
      <div className="party" role="group" aria-label={t("Party")} ref={party}
        onKeyDown={(e) => arrows(e, PARTY, 1, Math.min(6, save.party.length + 1), party)}>
        <div className="cap" aria-hidden><span>{t("Party")}</span><span>{save.party.length} / 6</span></div>
        {Array.from({ length: 6 }, (_, i) => {
          const loc = { box: PARTY, index: i };
          const m = save.party[i] ?? null;
          const info = m && !m.bad ? save.data.species[m.species] : null;
          const cls = "member" + (same(sel, loc) ? " sel" : "") + (same(over, loc) ? " drop" : "") + (m && m === lifted ? " lifted" : "");
          if (!m) {
            return i === save.party.length ? (
              <button key={i} className={cls + " empty"} aria-pressed={same(sel, loc)} {...slotProps(loc, null)}><Icon name="plus" size={15} /></button>
            ) : null;
          }
          const g = m.bad ? "-" : save.gender(m);
          return (
            <button key={i} className={cls + (matches(save, m, filter) ? "" : " dim")} aria-pressed={same(sel, loc)} {...slotProps(loc, m)}>
              <Sprite species={m.species} form={formName(save, m)} shiny={!m.bad && save.isShiny(m)} egg={m.isEgg} bad={m.bad} />
              {flagged(m) && <IllegalMark />}
              <span className="who">
                <span className="nm">{m.bad ? t("Unreadable") : m.isEgg ? t("Egg") : m.nickname || info?.n}</span>{" "}
                <span className="lv">
                  {!m.bad && <>{t("Lv. {level}", { level: m.level })}{g !== "-" && <span aria-hidden className={g === "M" ? "male" : "female"}> {g === "M" ? "♂" : "♀"}</span>}</>}
                </span>
              </span>
              {!m.bad && m.item > 0 && save.has("item") && <HeldItem name={save.data.items.get(m.item)} />}
            </button>
          );
        })}
      </div>

      <div className="boxes">
        <div className="box-head">
          <button className="btn ghost icon" title={t("Previous Box")} aria-label={t("Previous Box")} onClick={() => setBox((box + count - 1) % count)}><Icon name="chevronLeft" /></button>
          <div className="box-name">
            <input aria-label={t("Box {n}", { n: box + 1 })} value={save.boxNameLen && !plainName(current.name, box) ? current.name.trimEnd() : save.boxNameLen ? "" : t("Box {n}", { n: box + 1 })} placeholder={t("Box {n}", { n: box + 1 })} readOnly={!save.boxNameLen}
              maxLength={save.boxNameLen || undefined} spellCheck={false}
              onChange={(e) => { current.name = save.cleanText(e.target.value, save.boxNameLen); onChange(); }} />
          </div>
          <span className="box-count">{filled} / {current.slots.length}</span>
          <button className="btn ghost icon" title={t("Next Box")} aria-label={t("Next Box")} onClick={() => setBox((box + 1) % count)}><Icon name="chevronRight" /></button>
        </div>

        <div className="wall" style={{ "--cols": cols } as React.CSSProperties}>
          <div className="grid" role="grid" aria-label={boxLabel(save, box)} ref={wall} onKeyDown={(e) => arrows(e, box, cols, current.slots.length, wall)}>
            {Array.from({ length: Math.ceil(current.slots.length / cols) }, (_, r) => (
              <div key={r} role="row" className="grid-row">
                {current.slots.slice(r * cols, (r + 1) * cols).map((m, c) => {
                  const i = r * cols + c;
                  const loc = { box, index: i };
                  const cls = "slot" + (m ? " filled" : "") + (same(sel, loc) ? " sel" : "") + (same(over, loc) ? " drop" : "")
                    + (m && !matches(save, m, filter) ? " dim" : "") + (m && m === lifted ? " lifted" : "");
                  return (
                    <button key={i} className={cls} role="gridcell" aria-selected={same(sel, loc)} {...slotProps(loc, m)}>
                      {m && (
                        <>
                          <Sprite species={m.species} form={formName(save, m)} shiny={!m.bad && save.isShiny(m)} egg={m.isEgg} bad={m.bad} />
                          {!m.bad && save.isShiny(m) && <span className="badge"><Icon name="sparkle" size={12} /></span>}
                          {!m.bad && m.item > 0 && save.has("item") && <HeldItem name={save.data.items.get(m.item)} />}
                          {flagged(m) && <IllegalMark />}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <div className="strip" role="group" aria-label={t("Boxes")} onKeyDown={along}>
          {save.boxes.map((b, i) => {
            const n = b.slots.filter(Boolean).length;
            const hit = !!filter && b.slots.some((m) => m && matches(save, m, filter));
            return (
              <button key={i} className={"pip" + (i === box ? " on" : "") + (hit ? " hit" : "")} title={boxLabel(save, i)}
                aria-label={`${boxLabel(save, i)}, ${n} ${t("Pokémon")}`} aria-current={i === box || undefined} tabIndex={i === box ? 0 : -1}
                onClick={() => setBox(i)}
                onDragOver={(e) => { if (e.dataTransfer.types.includes(DRAG)) { e.preventDefault(); if (i !== box) setBox(i); } }}>
                {i + 1}
                <i style={{ width: `${(n / b.slots.length) * 100}%` }} />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
