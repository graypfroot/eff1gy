import { useState } from "react";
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
  onContext: (loc: Loc, x: number, y: number) => void;
}

const DRAG = "application/x-eff1gy-slot";
const same = (a: Loc | null, b: Loc) => !!a && a.box === b.box && a.index === b.index;

const plainName = (name: string, i: number) => !name.trim() || name.trim() === `Box ${i + 1}`;
export const boxLabel = (save: SaveFile, i: number) => (plainName(save.boxes[i]?.name ?? "", i) ? t("Box {n}", { n: i + 1 }) : save.boxes[i].name.trim());
export const formName = (save: SaveFile, m: Mon) => (m.form && !m.bad ? save.info(m)?.n : undefined);

const IllegalMark = () => (
  <span className="flag" title={t("ILLEGAL")}>
    <span className="flag-dot">!</span>
    <small>{t("ILLEGAL")}</small>
  </span>
);

export function matches(save: SaveFile, m: Mon | null, filter: string) {
  if (!filter) return true;
  if (!m || m.bad) return false;
  const q = filter.toLowerCase();
  return m.nickname.toLowerCase().includes(q) || (save.data.species[m.species]?.n ?? "").toLowerCase().includes(q);
}

export function Storage({ save, box, setBox, sel, filter, onSelect, onOpen, onMove, onChange, onHover, flagged, onContext }: Props) {
  const [over, setOver] = useState<Loc | null>(null);
  const count = save.boxes.length;
  const current = save.boxes[box];
  const cols = current.slots.length % 6 === 0 ? 6 : 5;
  const filled = current.slots.filter(Boolean).length;

  const slotProps = (loc: Loc, m: Mon | null) => ({
    draggable: !!m,
    onClick: () => {
      onSelect(loc);
      if (m) onOpen?.(loc);
    },
    onMouseEnter: () => onHover(m),
    onMouseLeave: () => onHover(null),
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      onSelect(loc);
      onContext(loc, e.clientX, e.clientY);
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

  const arrows = (e: React.KeyboardEvent) => {
    if (!sel || sel.box !== box) return;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
    if (!step) return;
    const next = sel.index + step;
    if (next < 0 || next >= current.slots.length) return;
    e.preventDefault();
    onSelect({ box, index: next });
  };

  return (
    <div className="storage">
      <div className="party">
        <div className="cap"><span>{t("Party")}</span><span>{save.party.length} / 6</span></div>
        {Array.from({ length: 6 }, (_, i) => {
          const loc = { box: PARTY, index: i };
          const m = save.party[i] ?? null;
          const info = m && !m.bad ? save.data.species[m.species] : null;
          const cls = "member" + (same(sel, loc) ? " sel" : "") + (same(over, loc) ? " drop" : "");
          if (!m) {
            return i === save.party.length ? (
              <button key={i} className={cls + " empty"} {...slotProps(loc, null)}><Icon name="plus" size={15} /></button>
            ) : null;
          }
          const g = m.bad ? "-" : save.gender(m);
          return (
            <button key={i} className={cls + (matches(save, m, filter) ? "" : " dim")} {...slotProps(loc, m)}>
              <Sprite species={m.species} form={formName(save, m)} shiny={!m.bad && save.isShiny(m)} egg={m.isEgg} bad={m.bad} />
              {flagged(m) && <IllegalMark />}
              <span className="who">
                <span className="nm">{m.bad ? t("Unreadable") : m.isEgg ? t("Egg") : m.nickname || info?.n}</span>
                <span className="lv">
                  {!m.bad && <>{t("Lv. {level}", { level: m.level })}{g !== "-" && <span className={g === "M" ? "male" : "female"}> {g === "M" ? "♂" : "♀"}</span>}</>}
                </span>
              </span>
              {!m.bad && m.item > 0 && save.has("item") && <HeldItem name={save.data.items.get(m.item)} />}
            </button>
          );
        })}
      </div>

      <div className="boxes">
        <div className="box-head">
          <button className="btn ghost icon" onClick={() => setBox((box + count - 1) % count)}><Icon name="chevronLeft" /></button>
          <div className="box-name">
            <input value={save.boxNameLen && !plainName(current.name, box) ? current.name.trimEnd() : save.boxNameLen ? "" : t("Box {n}", { n: box + 1 })} placeholder={t("Box {n}", { n: box + 1 })} readOnly={!save.boxNameLen}
              maxLength={save.boxNameLen || undefined} spellCheck={false}
              onChange={(e) => { current.name = save.cleanText(e.target.value, save.boxNameLen); onChange(); }} />
          </div>
          <span className="box-count">{filled} / {current.slots.length}</span>
          <button className="btn ghost icon" onClick={() => setBox((box + 1) % count)}><Icon name="chevronRight" /></button>
        </div>

        <div className="wall" style={{ "--cols": cols } as React.CSSProperties}>
          <div className="grid" tabIndex={0} onKeyDown={arrows} style={{ outline: "none" }}>
            {current.slots.map((m, i) => {
              const loc = { box, index: i };
              const cls = "slot" + (m ? " filled" : "") + (same(sel, loc) ? " sel" : "") + (same(over, loc) ? " drop" : "")
                + (m && !matches(save, m, filter) ? " dim" : "");
              return (
                <button key={i} className={cls} {...slotProps(loc, m)}>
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
        </div>

        <div className="strip">
          {save.boxes.map((b, i) => {
            const n = b.slots.filter(Boolean).length;
            const hit = !!filter && b.slots.some((m) => m && matches(save, m, filter));
            return (
              <button key={i} className={"pip" + (i === box ? " on" : "") + (hit ? " hit" : "")} title={boxLabel(save, i)}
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
